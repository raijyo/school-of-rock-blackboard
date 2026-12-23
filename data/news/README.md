# 校内News（来日公演のお知らせ）のデータ

黒板アプリの「校内News」（`#/news`）に出す来日公演のデータです（指示書 009）。

- `visits.csv`: 1行に1公演。これがもとのデータ
- `inbox/日付.csv`: 新しく届いた調査結果（Claude が抜き取りで確かめて置いたもの）。`--add` で `visits.csv` に足す
- `docs/data/news.json`: ページが読むファイル。`scripts/news.py` が `visits.csv` から作る

## 列

`artist,artist_id,start_date,end_date,city,venue,title,official_url,source_url,checked_at,status`

| 列 | 書き方 |
|---|---|
| artist | アーティスト名（公式ページの書き方） |
| artist_id | `docs/data/graph.json` の人の `id`。黒板にいない人は空 |
| start_date, end_date | `YYYY-MM-DD`。1日だけなら同じ日。同じ会場で何日か続けて出るときは1行にまとめ、最後の日を end_date に |
| city | 都市（東京、大阪、名古屋など） |
| venue | 会場（会場の公式の書き方） |
| title | フェスやツアーの名前。フェスは出演者ごとに1行にして、ここにフェスの名前を入れる |
| official_url | アーティスト、招聘元（主催）、会場、フェスの公式ページ。実際に開いて、日付と会場を確かめたページ |
| source_url | 公演に気づいた一覧のページ（招聘元や会場のスケジュールなど） |
| checked_at | 公式ページで確かめた日（`YYYY-MM-DD`） |
| status | 予定どおりなら空、日程や会場が変わったら `変更`、中止や延期（新しい日が未定）なら `中止` |

届いたファイルには、`old_start_date,old_venue`（変更前の初日と会場）が付くことがあります。`status` の列はなくても読めます。

## 毎週の更新のしかた

1. 招聘元と会場の公式のスケジュールを見て、今日より後の来日公演を探す。これまでに見たところ:
   - ロック・ポップ: ウドー音楽事務所（udo.jp）、クリエイティブマン（creativeman.co.jp）、スマッシュ（smash-jpn.com）、ライブ・ネイション・ジャパン（livenationhip.co.jp）
   - ジャズなど: ブルーノート東京（bluenote.co.jp）、コットンクラブ（cottonclubjapan.co.jp）、ブルーノート・プレイス（bluenoteplace.jp）、ビルボードライブ東京・横浜・大阪（billboard-live.com）
   - クラシック: ジャパン・アーツ（japanarts.co.jp）、KAJIMOTO（kajimotomusic.com）
   - フェス: サマーソニック、フジロックなど（出演者が発表されたら）
2. 公演ごとに公式ページを開き、日付と会場を確かめてから1行書く。確かめられない公演は載せない。推測の日付や URL は書かない
3. 事実（だれが、いつ、どこで、公式のリンク）だけを書く。記事の文章や写真は写さない
4. チケット販売サイトやニュースサイトは、公演に気づく手がかりとしてだけ使う。一覧を丸ごと写したり、プログラムで自動取得したりしない
5. 来日公演だけを載せる。新譜や訃報などのニュースと、日本のアーティストの国内公演は載せない
6. 新しい行は `inbox/日付.csv` にまとめて書き、取り込む:

   ```
   python scripts/news.py --add data/news/inbox/2027-01-07.csv
   ```

   - 同じ公演（アーティスト・初日・会場が同じ）は、新しい確認日と内容に更新する。同じファイルを2回足しても増えない
   - `変更` の行は、アーティストと `old_start_date`・`old_venue` で元の公演を探して書き換える。見つからなければ新しい公演として足し、画面に知らせる
   - `中止` の行は、元の公演の `status` を `中止` にする。見つからなければ足さず、画面に知らせる
   - `artist_id` は `graph.json` と照らして直す（名前で1人に決まればその人、決まらなければ空）。直した行は画面に出る
7. `python scripts/news.py` で確かめて `docs/data/news.json` を作り直し、`visits.csv` と一緒に入れる
   - `--check` は確かめるだけ。日付の間違い、空の URL、同じ公演の重なり、graph.json にない ID があると失敗する
   - GitHub Actions の「校内Newsのデータ確認」が、CSV が変わるたびに同じことを確かめ、news.json が作り直してあるかも見る

終わった公演は消さなくてよい。ページを開いた日の日本時間で、終わりの日が過ぎた公演は自動で隠れる。中止の公演も、元の日が過ぎるまでは「中止」の印を付けて出る。
