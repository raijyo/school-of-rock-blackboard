# 音楽の学校 — 黒板の樹形図

映画「スクール・オブ・ロック」で黒板に描かれていたロックの系譜図のように、
アーティスト同士のつながりを黒板にチョークで描いて見せるサイトです。スマホでも PC でも見られます。

- **廊下**に「ロック」「ブルース」「ジャズ」…の教室が並んでいて、入るとその教室の黒板が見られます
- 真ん中のアーティストから **2段** 先までを描きます。名前をタップすると詳細が開き、
  「この人を黒板の真ん中にする」「ここから先を描き足す」で広げていけます
- 別のジャンルの人は **橙色のドア** で表示され、タップでその教室へ移れます
- 「▶ YouTube Music」「YouTube で探す」ボタンで、すぐ聴けます
- 詳細には「なぜつながっているか」（影響・類似・在籍）と **出典** が出ます

## 線の種類

| 線 | 意味 | データ |
|---|---|---|
| 白の実線（矢印） | A → B は A が B に影響を与えた | [Wikidata](https://www.wikidata.org/) の「影響を受けた」(P737) |
| 黄色の破線 | 似ている（同じ人によく聴かれている） | [ListenBrainz](https://listenbrainz.org/) の類似アーティスト |
| 桃色の点線 | バンドのメンバー・在籍 | [MusicBrainz](https://musicbrainz.org/) |
| 水色の線 | その他（共演など） | 外部調査 CSV |

線の太さは関係の強さです。複数の出典で確認できた関係は太くなります。
アーティストは MusicBrainz ID で突き合わせるので、同名の別人を取り違えにくくしています。

## 仕組み

```
GitHub Actions（毎週月曜 3:00）
  scripts/collect.py  … Wikidata・ListenBrainz・MusicBrainz から集めて data/raw/ に保存
  scripts/build.py    … data/raw/ と data/external/*.csv をまとめて docs/data/graph.json を作る
                        （アルバムの2枚目から・wiki・ジャンルは docs/data/graph_more.json に分ける。読むときは scripts/ids.py の read_graph）
GitHub Pages
  docs/               … 黒板の画面（HTML・CSS・JS だけ。サーバー不要）
```

- 外部調査（Genspark など）の結果は `data/external/` に CSV で置きます。書き方は
  [data/external/README.md](data/external/README.md)
- Wikidata の英語名が壊れていないか、`scripts/build.py` が英語版ウィキペディアの記事名・MusicBrainz の名前・前の回の名前と比べて確かめます。結果は `data/name_check.md`、それでも直らない人は `data/name_fix.csv` に QID で書きます（指示書 026）
- 手元で試す: `python scripts/build.py && python -m http.server -d docs 8000` → http://localhost:8000
- 集める人数を変える: `python scripts/collect.py --limit 1000`（既定は知名度順に 500 組）

## 進路相談室の点の付け方

進路相談室（`#/career`、指示書 024）は、`docs/career.js` の `SCORE` だけで点を決めます。黒板にいる人の相談では、外へは何も送りません。

- 黒板にいない人: 名前を Wikidata と Wikipedia で調べ、その相談のあいだだけ、つながりのある人として足す。使うのは、Wikidata の影響・メンバー、記事の内容が近い人、Wikipedia の記事に名前が出てくる人。記事に名前が出てくるだけの人（記事の下の一覧にある同じレーベルの人や賞の受賞者など）は、内容が近い人やジャンルの近い人より軽く見て、名前だけの人が多い記事ほど1人あたりを軽くする。ジャンルも遠ければさらに半分にする。足りなければ、ジャンルの重なり・年の近さ・国で補う（有名な順にはしない）。線を2本たどって入る遠い有名な人は外す: 教室もジャンルもちがい、強いつながりもない人は候補に入れず、残りも近さ（つながり・ジャンル・教室・年・国）の順に40人まで。教室は、ジャンル全部・Wikidata の説明（英語の説明も見る）・つながった人の教室を足して、いちばん多いところにする。問い合わせは、軽いもの（ジャンル・国・記事の題）を先に、重いもの（つながり）と記事の近い人をそのあと同時にし、時間切れでも届いた分は使う。人や教室を選び直させず、すぐ質問に入る
- 候補: 好きな人から、影響・似ている・メンバーの線を1〜2本たどった人のアルバム（`graph.json` の `albums`）。1人から1枚、好きな人本人のアルバムは「もっと近いのがいい」のときだけ1枚まで
- 線の強さ: 線の重み（`w`）× 線の種類（影響 1.0、メンバー 0.9、似ている 0.75）。2本たどった人は、2本の掛け算のさらに半分
- 点: 線の強さ × 2 ＋ 重要度（候補の中で 0〜1 にならしたもの）× 0.35 ＋ 好きな人と同じ教室なら 0.4。最初の活動から35年より後のアルバムしかない人は −0.8、直接のつながりがなく同じ教室の年の近い人で補った人は −3
- 質問: 答えのどれを選んでも候補が残り（12人以上いるときは3人以上）、答えで残る人が変わる質問だけを出す。その中で、分け方がいちばん平らなものを選ぶ（話として面白い種類を少し先に）
- 前に薦めた1枚と「もう持っている」は、端末の `localStorage`（`career.seen`、`career.owned`）にだけ覚えて、次から出さない
- プレーヤー: `docs/data/album_embeds.json` に番号がある1枚だけ Spotify の公式プレーヤーを出す（1枚ずつページを開いて、題名とアーティストを確かめたもの）

## GitHub Pages の有効化

1. リポジトリの **Settings → Pages** を開く
2. **Build and deployment** の Source を「Deploy from a branch」にする
3. Branch を `main`、フォルダを `/docs` にして **Save**
4. 数分後、`https://raijyo.github.io/school-of-rock-blackboard/` で見られます

※ 無料プランで GitHub Pages を使うには、リポジトリを公開（Public）にする必要があります。

## データのライセンス

Wikidata・MusicBrainz のデータは CC0、ListenBrainz のデータは CC0 です。
Last.fm と Spotify のデータは使っていません（Last.fm は保存・再配布に制限があり、Spotify の関連アーティスト API は新規利用が停止されているため）。
