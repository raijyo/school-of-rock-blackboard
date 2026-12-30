#!/usr/bin/env python3
"""教室のプレイリストを選び、動画を確認して配布データを作る。"""
import argparse
import csv
import html
import json
import math
import os
import re
import unicodedata
from datetime import date, timedelta
from collections import Counter, defaultdict
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / 'data/playlists'
FIELDS = ['artist_id', 'artist', 'title', 'year', 'why', 'video_id', 'video_title', 'video_channel', 'checked']
API = 'https://www.googleapis.com/youtube/v3/'
ROOMS = ['rock', 'blues', 'jazz', 'soul', 'hiphop', 'pop', 'electronic', 'folk', 'reggae', 'classical']


def read_csv(path):
    if not path.exists():
        return []
    with path.open(encoding='utf-8', newline='') as f:
        return list(csv.DictReader(f))


def write_csv(path, fields, rows):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('w', encoding='utf-8', newline='') as f:
        writer = csv.DictWriter(f, fieldnames=fields, extrasaction='ignore', lineterminator='\n')
        writer.writeheader()
        writer.writerows(rows)


def importance(graph):
    nodes = graph['nodes']
    influence, members = Counter(), defaultdict(list)
    for edge in graph['edges']:
        if isinstance(edge, list):
            s, t = nodes[edge[0]]['id'], nodes[edge[1]]['id']
            kind = graph['edge_types'][edge[2]]
        else:
            s, t, kind = edge['s'], edge['t'], edge['type']
        if kind == 'influence':
            influence[s] += 1
        if kind == 'member':
            members[s].append(t)
            members[t].append(s)
    by_id = {n['id']: n for n in nodes}
    base = {n['id']: (n.get('pop') or 5) * (1 + math.log2(1 + influence[n['id']])) * math.log2(2 + (n.get('deg') or 0)) for n in nodes}
    scores = {}
    for n in nodes:
        v = base[n['id']] * (1.5 if n.get('canon') else 1) * (2.5 if n.get('aa') else 1)
        if n.get('human') and any(not by_id[i].get('human') and base[i] >= v * .6 for i in members[n['id']] if i in by_id):
            v *= .3
        scores[n['id']] = v
    return scores


def pick(room):
    graph = json.loads((ROOT / 'docs/data/graph.json').read_text(encoding='utf-8'))
    scores = importance(graph)
    nodes = {n['id']: n for n in graph['nodes'] if room in n.get('rooms', []) and n.get('since')}
    pins = [p for p in read_csv(DATA / 'pins.csv') if p['room'] == room]
    included = {p['artist_id'] for p in pins if p['action'] == 'include'}
    excluded = {p['artist_id'] for p in pins if p['action'] == 'exclude'}
    if included & excluded or not included <= nodes.keys() or len(included) > 30:
        raise ValueError('pins.csv の指定が矛盾しているか、教室にいない人がいます')
    if room == 'rock':
        ordered = sorted((n for n in nodes.values() if n['id'] not in excluded), key=lambda n: (n['rooms'][0] != room, -scores[n['id']], n['id']))
        caps = Counter({1960: 7, 1970: 7})
        caps.update({decade: 4 for decade in range(1900, 2030, 10) if decade not in (1960, 1970)})
    else:
        ordered = sorted((n for n in nodes.values() if n['rooms'][0] == room and n['id'] not in excluded), key=lambda n: (-scores[n['id']], n['id']))
        ordered = ordered[:60]
    # Pinned inclusions remain valid across secondary room memberships.
    chosen = [nodes[i] for i in sorted(included)]
    counts = Counter(n['since'] // 10 * 10 for n in chosen)
    cap_steps = range(27) if room == 'rock' else range(8, 61)
    for cap in cap_steps:
        for n in ordered:
            decade = n['since'] // 10 * 10
            if len(chosen) == 30:
                break
            limit = caps[decade] + cap if room == 'rock' else cap
            if n not in chosen and counts[decade] < limit:
                chosen.append(n)
                counts[decade] += 1
        if len(chosen) == 30:
            break
    if len(chosen) < 30:
        raise ValueError('選べる人が30組未満です')
    old = {r['artist_id']: r for r in read_csv(DATA / (room + '.csv'))}
    rows = []
    for n in sorted(chosen, key=lambda n: (n['since'], n['name'])):
        row = dict(old.get(n['id'], {}))
        row.update(artist_id=n['id'], artist=n['name'])
        rows.append(row)
    write_csv(DATA / (room + '.csv'), FIELDS, rows)
    for n in sorted(chosen, key=lambda n: (n['since'], n['name'])):
        print(f"{n['since']}: {n['name']}")
    print('年代別:', dict(sorted(counts.items())))


def api_get(resource, params, key):
    # URL や例外に鍵を含めてログに出さない。
    try:
        with urlopen(API + resource + '?' + urlencode({**params, 'key': key}), timeout=30) as response:
            return json.load(response)
    except Exception:
        raise RuntimeError(f'YouTube API {resource} の取得に失敗しました') from None


def candidate_score(item, artist, song=""):
    snippet = item.get('snippet', {})
    channel = snippet.get('channelTitle', '').casefold()
    title = snippet.get('title', '').casefold()
    name = fold_name(artist)
    channel_name = fold_name(snippet.get('channelTitle', ''))
    score = 0
    if channel_name == name + ' topic': score += 100
    elif channel_name in (name, name + ' official'): score += 90
    elif 'vevo' in channel_name and name.replace(' ', '') in channel_name.replace(' ', ''): score += 80
    song_words = set(re.findall(r'[a-z]+', song.casefold()))
    banned = ('cover', 'live', 'lyrics', 'reaction', 'karaoke', 'acoustic', 'behind the scenes', 'making of', 'tiny desk', 'カバー', 'ライブ', '歌詞')
    if any(word not in song_words and (word.isascii() or word not in song.casefold()) and re.search(r'(?<![a-z])' + re.escape(word) + r'(?![a-z])', title) for word in banned): score -= 100
    # 「Pt. II」のような続編は別の曲。題名が続編を指していないときは外す（ll は II の打ち間違い）
    sequel = r'\b(?:pt|part)\.?\s*(?:[2-9]|ii+|ll+|iv)\b'
    if re.search(sequel, title) and not re.search(r'\b(?:pt|part)\b', song.casefold()): score -= 100
    # 録り直しやリミックスは、元の録音がほかにないときだけ使う
    remake = r'\bno\.\s*[2-9]\b|\bremix|\bnevins\b|\bre-?recorded\b|\b20\d\d version\b'
    if re.search(remake, title) and not re.search(remake, song.casefold()): score -= 30
    return score


def is_classical_candidate(item, artist, work):
    snippet = item.get('snippet', {})
    channel = snippet.get('channelTitle', '')
    title = snippet.get('title', '')
    description = snippet.get('description', '')
    return (channel.endswith(' - Topic') and has_song_title(title, work) and
            normalize_title(artist) in normalize_title(title + ' ' + channel + ' ' + description))


def normalize_title(value):
    value = html.unescape(value)
    value = unicodedata.normalize('NFKD', value).casefold()
    # Part/Pt の番号は、かっこの中にあっても曲名の一部として残す。
    # それ以外の括弧書きでは、動画の装飾情報だけを取り除く。
    value = re.sub(r'\(([^)]*)\)|\[([^]]*)\]', lambda m: (' ' if re.search(r'\b(?:remaster(?:ed)?|official|video|audio|lyrics?|version|edit)\b', m.group(1) or m.group(2), re.I) else ' ' + (m.group(1) or m.group(2)) + ' '), value)
    value = re.sub(r'\b(?:part|pt)\.?\s*(\d+)\b', r'part\1', value, flags=re.I)
    return ''.join(c for c in value if c.isalnum())


def fold_name(value):
    value = unicodedata.normalize('NFKD', html.unescape(value)).casefold()
    folded = ''.join(c if c.isalnum() or c.isspace() else ' ' for c in value if not unicodedata.combining(c))
    return ' '.join(folded.split())


def has_song_title(video_title, song_title):
    wanted = normalize_title(song_title)
    return bool(wanted and wanted in normalize_title(video_title))


def resolve(room, key=None, request=api_get):
    key = key if key is not None else os.environ.get('YOUTUBE_API_KEY', '')
    if not key:
        print('鍵がないので何もしない')
        return
    rooms = ROOMS if room == 'all' else [room]
    searches = 0

    def attempt(resource, params):
        # 1日の上限などで断られたら、そこまでの結果を残して終わる（その行は次の日に探し直す）
        try:
            return request(resource, params, key)
        except RuntimeError as error:
            print(f'{error}。ここまでの結果を残して終わります')
            return None

    for current_room in rooms:
        path = DATA / (current_room + '.csv')
        rows = read_csv(path)
        # 前に HTML の記号（&#39; など）のまま保存した題名を、元の文字に戻す
        titles = [html.unescape(row.get('video_title') or '') for row in rows]
        if any(t != (row.get('video_title') or '') for t, row in zip(titles, rows)):
            for t, row in zip(titles, rows):
                row['video_title'] = t
            write_csv(path, FIELDS, rows)
        for row in rows:
            if row.get('video_id') or not row.get('title'):
                continue
            if row.get('checked'):
                try:
                    if date.fromisoformat(row['checked']) >= date.today() - timedelta(days=7):
                        continue
                except ValueError:
                    pass
            if searches >= 90:
                print('検索90回の上限に達しました')
                break
            searches += 1
            result = attempt('search', {'part': 'snippet', 'type': 'video', 'maxResults': 10, 'q': row['artist'] + ' ' + row['title']})
            if result is None:
                return
            row['checked'] = date.today().isoformat()
            items = sorted(result.get('items', []), key=lambda item: candidate_score(item, row['artist'], row['title']), reverse=True)
            def acceptable(item):
                if current_room == 'classical':
                    return is_classical_candidate(item, row['artist'], row['title'])
                return (candidate_score(item, row['artist'], row['title']) > 0 and
                        has_song_title(item.get('snippet', {}).get('title', ''), row['title']))
            ids = [i.get('id', {}).get('videoId') for i in items if acceptable(i) and i.get('id', {}).get('videoId')]
            if ids:
                details = attempt('videos', {'part': 'status,contentDetails', 'id': ','.join(ids)})
                if details is None:
                    return
                valid = {}
                for video in details.get('items', []):
                    status = video.get('status', {})
                    region = video.get('contentDetails', {}).get('regionRestriction', {})
                    if (status.get('privacyStatus') == 'public' and status.get('embeddable') is True and
                        ('allowed' not in region or 'JP' in region['allowed']) and 'JP' not in region.get('blocked', [])):
                        valid[video['id']] = True
                for item in items:
                    vid = item.get('id', {}).get('videoId')
                    if vid in valid and acceptable(item):
                        row.update(video_id=vid, video_title=html.unescape(item['snippet']['title']), video_channel=item['snippet']['channelTitle'], checked=date.today().isoformat())
                        break
            if not row.get('video_id'):
                print(f"{row['artist']}: 条件を満たす公式候補がありません")
            write_csv(path, FIELDS, rows)
        if searches >= 90:
            break


def build():
    result = {}
    for path in sorted(DATA.glob('*.csv')):
        if path.name == 'pins.csv': continue
        rows = [r for r in read_csv(path) if r.get('video_id')]
        for row in rows:
            row['video_title'] = html.unescape(row.get('video_title', ''))
        result[path.stem] = sorted(rows, key=lambda r: (int(r['year']) if r.get('year', '').isdigit() else 9999, r['artist']))
    output = ROOT / 'docs/data/playlists.json'
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    channels = DATA / 'channels.json'
    channel_output = ROOT / 'docs/data/playlist_channels.json'
    channel_output.write_text(json.dumps(json.loads(channels.read_text(encoding='utf-8')) if channels.exists() else {}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('command', choices=['pick', 'resolve', 'build'])
    parser.add_argument('room', nargs='?')
    args = parser.parse_args()
    if args.command != 'build' and (not args.room or (args.room != 'all' and not args.room.isalnum())):
        parser.error('教室の ID を指定してください')
    if args.command == 'pick': pick(args.room)
    elif args.command == 'resolve': resolve(args.room)
    else: build()


if __name__ == '__main__': main()
