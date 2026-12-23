# 特別授業の書き方

職員室の先生の「特別授業」（先生の全アルバム解説）のデータです（指示書 014）。
1人の先生につき1つの JSON を、`docs/data/lessons/アーティストのID.json` に置きます。ID は `docs/data/graph.json` の人の `id` です。

書いたら次の2つをします。

1. `index.json` の `ids` に、その先生の ID を足す（職員室に「特別授業」のボタンが出る）
2. `python scripts/lessons.py --check` で確かめる

## JSON の形

```json
{
 "id": "graph.json の id（ファイル名と同じ）",
 "name": "英語の名前",
 "ja": "日本語の名前",
 "room": "教室の id（rock など）",
 "scope": "どのアルバムを扱うか（例: イギリスで出たオリジナル・アルバム12枚と…）",
 "note": "出典をもとに書いた解説です。本人の言葉ではありません。",
 "checked_at": "出典を確かめた日（YYYY-MM-DD）",
 "albums": [ { …1枚ごと… } ],
 "summary": { "title": "まとめの題", "text": "全体のまとめ", "sources": ["https://…"] },
 "others": [ { "title": "編集盤やライブ盤の題名", "year": 1973, "kind": "編集盤" } ],
 "others_sources": ["https://…"]
}
```

1枚ごと（`albums` の中。発売順に並べる）:

| 欄 | 書くこと |
|---|---|
| title | 原題 |
| title_ja | 日本語の題（日本で別の題だったものは release_note に書く） |
| release | 発売日 `YYYY-MM-DD`（その国で最初に出た日。どの国かは scope に書く） |
| release_note | 出典どうしで日付が違うときなどの注意（なくてもよい）。食い違う点は断定しない |
| label | レーベル |
| chalk | チョークの絵の種類（mic、face、film、road、sitar、tape、band、bus、white、sub、crossing、roof） |
| period | そのころ、何があったか |
| change | 前の作品から変わったこと |
| about | この1枚の話 |
| comment | 解説者の感想（なくてもよい）。画面に「解説者のひとこと（感想）」と出し、事実と分ける |
| picks | 聴きどころの曲 2〜3曲。`{ "title": 曲名, "note": ひとこと }` |
| influenced_by / influenced | 影響を受けた人・与えた人。`{ "name": 表示する名前, "id": graph.json の id（黒板にいる人だけ。押すとその人の黒板へ） }` |
| sources | 出典の URL を2つ以上 |

字数: period・change・about・comment を合わせて、1枚300〜500字。

## 解説の決まり

- 事実は出典で確かめ、文章はすべて自分で書く。ほかのサイトや本の文を写したり、言い回しを少し変えただけにしたりしない
- 1枚につき2つ以上の出典を開いて確かめる（これまでは英語版と日本語版のウィキペディア、The Beatles Bible を使った）
- 歌詞は引用しない。ジャケットの画像は使わない（絵はチョークの線の絵だけ）
- 本人のせりふのようには書かない。ナレーターの語りにする
- 感想や評価は事実と分ける。評論家の評価は「〇〇は〜と見ている」のように、だれの評価かを書く
- 音楽に詳しくない人にも分かる言葉で書く

## `scripts/lessons.py --check` が確かめること

- ファイル名と id が同じで、graph.json にいる
- 名前・範囲・注意書き・確認日が空でない
- 1枚ごとに、題名・日本語の題・発売日・レーベル・3つの本文が空でない
- 発売日が正しい日付で、発売順に並んでいる
- 本文が300〜500字
- 聴きどころが2〜3曲
- 出典が https の URL で2つ以上
- 影響の人の id が graph.json にいる
- まとめと、ほかのアルバムの一覧（題名と年）、その出典がある
- `index.json` の ids と、このフォルダの JSON が合っている
- `docs/data/teachers.json` の先生が graph.json にいる（いないときは注意として出る）
