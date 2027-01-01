#!/usr/bin/env python3
"""校長室でかける曲（principal_stories.json の song）の YouTube の動画を探す（指示書 094）。

  入力: docs/data/principal_stories.json の talks[].albums[]（artist・ja・title・song）
  出力: docs/data/principal_songs.json。キーは画面のアルバムのキーと同じ「artist_id（なければ artist）::題」
        {song, video_id, video_title, video_channel, seconds, checked}。見つからなければ video_id は空

選ぶのは、公開されていて、ほかのサイトに埋め込めて、日本で見られる、公式の動画だけ。同じアルバムの録音を先に選ぶ。
鍵（YOUTUBE_API_KEY）がなければ何もしない。見つからなかった曲は7日たったら探し直す。曲が変わったら探し直す。
"""
import html
import json
import os
import re
from datetime import date, timedelta

from playlists import ROOT, api_get, candidate_score, has_song_title, normalize_title

STORIES = ROOT / 'docs/data/principal_stories.json'
OUT = ROOT / 'docs/data/principal_songs.json'
NOTE = '校長室でかける曲の動画（指示書 094）。scripts/principal_songs.py が探して書く。手で直さない'
LIMIT = 85  # 1日に使える検索は約100回


# 同じ人の録音が、別の名義のチャンネルにあるもの
# チャンネル名のつづりが本来の名前と違うもの（stevierayvaughnVEVO など）も、ここに書く
ALIASES = {
    'Stevie Ray Vaughan': ['Stevie Ray Vaughan & Double Trouble', 'stevierayvaughn'],
    'Sly and the Family Stone': ['SlyATFamilyStone'],
    'A Tribe Called Quest': ['TribeCalledQuest'],
    'Yukadan': ['憂歌団', 'Ukadan'],
    'John Mayall & the Bluesbreakers': ['John Mayall', "John Mayall & The Blues Breakers", 'Bluesbreakers'],
    'Bob Marley & The Wailers': ['Bob Marley', 'The Wailers'],
    'Eiichi Ohtaki': ['大滝詠一', '大瀧詠一'],
    'Yumi Matsutoya': ['荒井由実', '松任谷由実'],
    'Haruomi Hosono': ['細野晴臣'],
    'Happy End': ['はっぴいえんど'],
}
# 昔の録音を出しているレコード会社の公式チャンネル。題に本人の名前が入っている動画だけを使う
LABELS = {'sony music (japan)'}
# 話に出てくる録音と違うもの（一部だけ・試し録り・聴き比べ）
OTHER_TAKE = re.compile(r'\b(?:solo|demo|alternate|unreleased|versus|vs|rehearsal|teaser|trailer|excerpt|outtake)\b', re.I)


def key_of(a):
    return f"{a.get('artist_id') or a['artist']}::{a['title']}"


def is_live(a):
    return bool(re.search(r'\blive\b|fillmore|regal|carnegie', a['title'], re.I))


def names(a):
    """チャンネル名と比べる名前。「and」と「&」、頭の「The」の違いは同じ人とみる"""
    out = {a['artist'], a.get('ja') or a['artist'], *ALIASES.get(a['artist'], [])}
    out |= {re.sub(r'\band\b', '&', n) for n in out} | {n.replace('&', 'and') for n in out}
    return out | {re.sub(r'^the\s+', '', n, flags=re.I) for n in out} | {'The ' + n for n in out if n.isascii()}


def score(item, a):
    """公式の動画だけが 0 より大きくなる。同じアルバムの録音なら足す"""
    snippet = item.get('snippet', {})
    if not has_song_title(snippet.get('title', ''), a['song']):
        return 0
    if OTHER_TAKE.search(snippet.get('title', '')) and not OTHER_TAKE.search(a['song']):
        return 0
    # ライブ盤の曲は「live」と書いてあってよい
    song = a['song'] + (' live' if is_live(a) else '')
    # 日付の入った題は、公式のチャンネルでも、その日の演奏会の録画
    if not is_live(a) and re.search(r'\b\d{1,4}[/.-]\d{1,2}[/.-]\d{1,4}\b', snippet.get('title', '')):
        return 0
    best = max(candidate_score(item, n, song) for n in names(a))
    if snippet.get('channelTitle', '').casefold() in LABELS and any(normalize_title(n) in normalize_title(snippet.get('title', '')) for n in {a['artist'], a.get('ja') or a['artist'], *ALIASES.get(a['artist'], [])}):
        best += 60
    if best <= 0:
        return 0
    album = normalize_title(a['title'])
    said = normalize_title(snippet.get('title', '') + ' ' + snippet.get('description', ''))
    same = bool(album) and album != normalize_title(a['song']) and album in said
    return best + (30 if same else 0)


def seconds(iso):
    m = re.fullmatch(r'P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?', iso or '')
    if not m:
        return 0
    d, h, mi, s = (int(x or 0) for x in m.groups())
    return ((d * 24 + h) * 60 + mi) * 60 + s


def playable(video):
    status, content = video.get('status', {}), video.get('contentDetails', {})
    region = content.get('regionRestriction', {})
    return (status.get('privacyStatus') == 'public' and status.get('embeddable') is True
            and ('allowed' not in region or 'JP' in region['allowed']) and 'JP' not in region.get('blocked', []))


def stale(old, song, today):
    if not old or old.get('song') != song:
        return True
    if old.get('video_id'):
        return False
    try:
        return date.fromisoformat(old.get('checked', '')) < today - timedelta(days=7)
    except ValueError:
        return True


def resolve(stories, songs, key, request=api_get, today=None):
    today = today or date.today()
    albums = {key_of(a): a for t in stories['talks'] for a in t.get('albums', []) if a.get('song')}
    out = {k: v for k, v in songs.items() if k in albums}
    searches = 0
    for k, a in albums.items():
        if not stale(out.get(k), a['song'], today):
            continue
        if searches >= LIMIT:
            print(f'検索{LIMIT}回の上限に達しました')
            break
        searches += 1
        who = a['artist'] if a['song'].isascii() else (ALIASES.get(a['artist']) or [a.get('ja') or a['artist']])[0]
        words = [who, a['song']] + ([a['title']] if is_live(a) else [])
        try:
            found = request('search', {'part': 'snippet', 'type': 'video', 'maxResults': 15, 'q': ' '.join(words)}, key)
            items = sorted((i for i in found.get('items', []) if i.get('id', {}).get('videoId') and score(i, a) > 0), key=lambda i: -score(i, a))
            info = {}
            if items:
                more = request('videos', {'part': 'status,contentDetails', 'id': ','.join(i['id']['videoId'] for i in items)}, key)
                info = {v['id']: v for v in more.get('items', []) if playable(v)}
        except RuntimeError as error:
            # 1日の上限などで断られたら、そこまでの結果を残して終わる（残りは次の日）
            print(f'{error}。ここまでの結果を残して終わります')
            break
        row = {'song': a['song'], 'video_id': '', 'checked': today.isoformat()}
        for i in items:
            v = info.get(i['id']['videoId'])
            if v:
                row.update(video_id=v['id'], video_title=html.unescape(i['snippet']['title']), video_channel=html.unescape(i['snippet']['channelTitle']),
                           seconds=seconds(v['contentDetails'].get('duration')))
                break
        if not row['video_id']:
            print(f"{a['artist']} / {a['song']}: 条件に合う公式の動画がありません")
            for i in found.get('items', [])[:5]:  # なぜ外れたかを後から見られるように
                mark = '埋め込めない・日本で見られない' if i.get('id', {}).get('videoId') in {x['id']['videoId'] for x in items} else '公式でない・題が違う'
                print(f"    {mark}: {html.unescape(i['snippet']['title'])} @ {html.unescape(i['snippet']['channelTitle'])}")
        out[k] = row
    return out


def main():
    key = os.environ.get('YOUTUBE_API_KEY', '')
    if not key:
        print('鍵がないので何もしない')
        return
    stories = json.loads(STORIES.read_text(encoding='utf-8'))
    old = json.loads(OUT.read_text(encoding='utf-8')).get('songs', {}) if OUT.exists() else {}
    songs = resolve(stories, old, key)
    OUT.write_text(json.dumps({'_': NOTE, 'songs': songs}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"動画あり {sum(1 for v in songs.values() if v.get('video_id'))} / {len(songs)}")


if __name__ == '__main__':
    main()
