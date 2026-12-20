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
GitHub Pages
  docs/               … 黒板の画面（HTML・CSS・JS だけ。サーバー不要）
```

- 外部調査（Genspark など）の結果は `data/external/` に CSV で置きます。書き方は
  [data/external/README.md](data/external/README.md)
- 手元で試す: `python scripts/build.py && python -m http.server -d docs 8000` → http://localhost:8000
- 集める人数を変える: `python scripts/collect.py --limit 1000`（既定は知名度順に 500 組）

## GitHub Pages の有効化

1. リポジトリの **Settings → Pages** を開く
2. **Build and deployment** の Source を「Deploy from a branch」にする
3. Branch を `main`、フォルダを `/docs` にして **Save**
4. 数分後、`https://raijyo.github.io/school-of-rock-blackboard/` で見られます

※ 無料プランで GitHub Pages を使うには、リポジトリを公開（Public）にする必要があります。

## データのライセンス

Wikidata・MusicBrainz のデータは CC0、ListenBrainz のデータは CC0 です。
Last.fm と Spotify のデータは使っていません（Last.fm は保存・再配布に制限があり、Spotify の関連アーティスト API は新規利用が停止されているため）。
