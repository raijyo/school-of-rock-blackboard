#!/usr/bin/env python3
"""教室のプレイリストを選び、動画を確認して配布データを作る。"""
import argparse
import csv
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
    name = artist.casefold()
    score = 0
    if channel == name + ' - topic': score += 100
    elif channel == name: score += 90
    elif 'vevo' in channel and name.replace(' ', '') in channel.replace(' ', ''): score += 80
    song_words = set(re.findall(r'[a-z]+', song.casefold()))
    banned = ('cover', 'live', 'lyrics', 'reaction', 'カバー', 'ライブ', '歌詞')
    if any(word not in song_words and (word.isascii() or word not in song.casefold()) and re.search(r'(?<![a-z])' + re.escape(word) + r'(?![a-z])', title) for word in banned): score -= 100
    return score


def is_classical_candidate(item, artist, work):
    snippet = item.get('snippet', {})
    channel = snippet.get('channelTitle', '')
    title = snippet.get('title', '')
    description = snippet.get('description', '')
    return (channel.endswith(' - Topic') and has_song_title(title, work) and
            normalize_title(artist) in normalize_title(title + ' ' + channel + ' ' + description))


def normalize_title(value):
    value = unicodedata.normalize('NFKD', value).casefold()
    value = re.sub(r'\([^)]*\)|\[[^]]*\]', ' ', value)
    return ''.join(c for c in value if c.isalnum())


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
    for current_room in rooms:
        path = DATA / (current_room + '.csv')
        rows = read_csv(path)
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
            row['checked'] = date.today().isoformat()
            write_csv(path, FIELDS, rows)
            result = request('search', {'part': 'snippet', 'type': 'video', 'maxResults': 10, 'q': row['artist'] + ' ' + row['title']}, key)
            items = sorted(result.get('items', []), key=lambda item: candidate_score(item, row['artist'], row['title']), reverse=True)
            def acceptable(item):
                if current_room == 'classical':
                    return is_classical_candidate(item, row['artist'], row['title'])
                return (candidate_score(item, row['artist'], row['title']) > 0 and
                        has_song_title(item.get('snippet', {}).get('title', ''), row['title']))
            ids = [i.get('id', {}).get('videoId') for i in items if acceptable(i) and i.get('id', {}).get('videoId')]
            if ids:
                details = request('videos', {'part': 'status,contentDetails', 'id': ','.join(ids)}, key)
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
                        row.update(video_id=vid, video_title=item['snippet']['title'], video_channel=item['snippet']['channelTitle'], checked=date.today().isoformat())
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
        result[path.stem] = sorted(rows, key=lambda r: (int(r['year']) if r.get('year', '').isdigit() else 9999, r['artist']))
    output = ROOT / 'docs/data/playlists.json'
    output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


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
