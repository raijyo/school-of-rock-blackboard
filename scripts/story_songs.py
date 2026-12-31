#!/usr/bin/env python3
"""図書室で、本を読みながら聴く1曲（指示書 099）を、深い解説のある人ごとに1つ決める。

  1. 教室のプレイリスト（docs/data/playlists.json）と、校長室の曲（docs/data/principal_songs.json）に、その人の動画があれば使う
  2. なければ、深い解説の `song:`（なければ data/stories/songs.json）の曲を YouTube で探す。
     探し方と選び方は校長室と同じ（principal_songs.py。公開・埋め込み可・日本で見られる・公式だけ）
  出力: docs/data/story_songs.json。{"songs": {"人の id": {song, video_id, video_title, video_channel, seconds?, checked?}}}

鍵（YOUTUBE_API_KEY）がなければ 1 だけをする。
"""
import json
import os
import re

import principal_songs as ps
from playlists import ROOT

STORY_DIR = ROOT / 'docs/data/stories'
PICKS = ROOT / 'data/stories/songs.json'
OUT = ROOT / 'docs/data/story_songs.json'
NOTE = '図書室で本を読みながら聴く1曲（指示書 099）。scripts/story_songs.py が書く。手で直さない'
KEEP = ('song', 'video_id', 'video_title', 'video_channel', 'seconds', 'checked')


def load(path, empty):
    return json.loads(path.read_text(encoding='utf-8')) if path.exists() else empty


def head(text):
    """解説の先頭の --- から --- までの「名前: 値」"""
    part = text.split('---', 2)[1] if text.startswith('---') else ''
    return dict(re.findall(r'^(\w+):[ \t]*(\S.*?)[ \t]*$', part, re.M))


def ready(playlists, principal):
    """もう動画が決まっている曲。人の id ごとに最初の1つ"""
    out = {}
    for songs in playlists.values():
        for s in songs if isinstance(songs, list) else []:
            if s.get('artist_id') and s.get('video_id'):
                out.setdefault(s['artist_id'], {'song': s['title'], **{k: s[k] for k in KEEP if s.get(k)}})
    for key, s in principal.items():
        if s.get('video_id'):
            out.setdefault(key.split('::')[0], {k: s[k] for k in KEEP if s.get(k)})
    return out


def build(heads, picks, playlists, principal, old, key='', request=ps.api_get, today=None):
    have = ready(playlists, principal)
    out, albums = {}, []
    for sid, h in heads.items():
        pick = picks.get(sid, {})
        song = h.get('song') or pick.get('song')
        if sid in have and not h.get('song'):
            out[sid] = have[sid]
        elif song:
            albums.append({'artist_id': sid, 'artist': h['name'], 'ja': pick.get('ja', ''), 'title': '', 'song': song})
    kept = {f"{a['artist_id']}::": old[a['artist_id']] for a in albums if old.get(a['artist_id'], {}).get('song') == a['song']}
    found = ps.resolve({'talks': [{'albums': albums}]}, kept, key, request, today) if key else kept
    out.update({k.split('::')[0]: v for k, v in found.items()})
    return dict(sorted(out.items()))


def main():
    heads = {p.stem: head(p.read_text(encoding='utf-8')) for p in sorted(STORY_DIR.glob('*.md'))}
    songs = build(heads, load(PICKS, {}), load(ROOT / 'docs/data/playlists.json', {}), load(ps.OUT, {}).get('songs', {}),
                  load(OUT, {}).get('songs', {}), os.environ.get('YOUTUBE_API_KEY', ''))
    OUT.write_text(json.dumps({'_': NOTE, 'songs': songs}, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
    print(f"図書室の曲 {sum(1 for v in songs.values() if v.get('video_id'))} / {len(heads)}人")


if __name__ == '__main__':
    main()
