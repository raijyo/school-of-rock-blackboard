# 音楽室の名手の点検（scripts/build.py が作る）

data/canon_players.csv の名手のうち、音楽室に出ない人（理由つき）、年が分からず年表に置けない人、Wikidata の楽器（P1303）と食い違う人。

- 音楽室の年表に出る名手: 333 / 341人
- Wikidata から自動で足した名手（説明がギタリストの人）: 385人。data/exclude.txt に書いた人は出ない（世界と日本の学校からも外れる）
- 楽器ごとの人数: guitar 484、bass 49、drums 47、keys 50、vocal 50、wind 49

## 音楽室に出ない人（7人）

- Agustín Barrios: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Cindy Blackman Santana: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Franco Luambo: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Jabo Starks: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Maurice André: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Robbie Shakespeare: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す
- Zigaboo Modeliste: Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す

## 音楽室にいるが、年が分からず年表に置けない人（1人）

- Moe Tucker: Wikidata で見つからず、MusicBrainz のバンドのメンバーとしてだけ出ているので、年が分からない。qid 欄に QID を書くと、その番号で探す

## Wikidata の楽器と食い違う人（8人）

- Keisuke Kuwata: 名手の一覧では vocal、Wikidata の楽器は guitar
- Paul McCartney: 名手の一覧では vocal、Wikidata の楽器は bass guitar、cello、double bass、guitar、keyboard instrument、mandolin、melodica、percussion instrument、piano、recorder、sitar、trumpet、ukulele、violin
- Frank Sinatra: 名手の一覧では vocal、Wikidata の楽器は castanets、friction drum、triangle、ukulele
- Angus Young: 名手の一覧では guitar、Wikidata の楽器は Gibson SG
- Hirokazu Ogura: 名手の一覧では guitar、Wikidata の楽器は string instrument
- Sebastian Rejman: 名手の一覧では guitar、Wikidata の楽器は voice
- Nancy Wilson: 名手の一覧では guitar、Wikidata の楽器は voice
- Geoff Nicholls: 名手の一覧では guitar、Wikidata の楽器は electronic keyboard
