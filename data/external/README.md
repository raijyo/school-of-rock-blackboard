# 外部調査データの置き場所

Genspark などで調べた「誰が誰に影響を受けたか」「誰と誰が似ているか」を CSV でここに置くと、
次のデータ更新で黒板に取り込まれます（このフォルダに push すると自動で取り込みが走ります）。

- ファイル名は自由です（例: `genspark_2026-12_japanese-rock.csv`）。文字コードは UTF-8
- `_` で始まるファイル（`_template.csv`）は見本なので読み込まれません
- 書き方が間違っていると、GitHub Actions のログに「何行目の何が違うか」が出ます。
  手元で確認するなら `python scripts/build.py --check`

## 列

| 列 | 必須 | 内容 |
|---|---|---|
| `artist` | ○ | アーティスト名（英語表記がおすすめ。日本語名でも可） |
| `target` | ○ | 相手のアーティスト名 |
| `relation` | ○ | 下の表のどれか |
| `source_url` | 推奨 | 根拠になるページの URL。黒板の「出典」に出ます |
| `strength` | | 関係の強さ 1〜5（省略すると 3）。線の太さになります |
| `note` | | 根拠の一言メモ（例: 「インタビューで最大の影響と発言」） |
| `artist_genre` / `target_genre` | | ジャンル（例: `rock`, `blues`, `J-pop`, `ロック`）。どの教室に入るかを決めます。`;` 区切りで複数可 |
| `artist_mbid` / `target_mbid` | | MusicBrainz の ID。同名の別人と取り違えないように、分かれば入れてください |

### relation に書ける言葉

| 書く言葉 | 意味 |
|---|---|
| `影響を受けた`（または `influenced_by`） | artist は target から影響を受けた |
| `影響を与えた`（または `influenced`） | artist は target に影響を与えた |
| `似ている`（または `similar`） | 音楽性が似ている |
| `メンバー`（または `member`） | artist は target（バンド）のメンバー |
| `その他`（または `共演`, `other`） | 上のどれでもない関係（共演、プロデュースなど） |

同じ関係が Wikidata などにすでにあれば、線が少し太くなり、出典が追加されます。

## Genspark への頼み方

そのまま貼れる依頼文と、PC なしで毎週自動で頼む方法は [GENSPARK.md](GENSPARK.md) にあります。
写真の補い（Wikimedia Commons のファイル名）は `photos/` フォルダに `artist,commons_file,note` の CSV で置きます。

### 短い例

> 日本のロックバンドについて、アーティスト同士の「影響を受けた」「似ている」関係を調べてください。
> 本人のインタビュー、音楽メディアのレビュー、Wikipedia の記述など、根拠の URL があるものだけを対象にします。
> 結果は次の列の CSV で出してください:
> `artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid`
> relation は「影響を受けた」「影響を与えた」「似ている」「メンバー」「その他」のどれか。
> strength は 1〜5（本人が明言＝5、評論家の指摘＝3、ファンの声＝1〜2）。
> アーティスト名は英語表記があれば英語で。MusicBrainz の ID が分かれば mbid 列に入れてください。

## 今入っているファイル

- `seed_classics.csv` … 画面の試作用に手で入れた、ロックの古典の有名な影響関係。
  Wikidata から自動収集したデータと名前で突き合わせて統合されます
