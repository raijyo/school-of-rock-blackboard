# 校内News（新聞）のデータ

黒板アプリの「校内News」（`#/news`）に出す、来日公演とニュースのデータです（指示書 009・016）。

- `visits.csv`: 来日公演。1行に1公演。これがもとのデータ
- `articles.csv`: 来日以外のニュース（新譜、受賞、インタビューなど）。1行に1本
- `big_acts.csv`: 黒板にいないが、1万人以上入る会場で公演する人（一面に出せる人）
- `photo_credits.csv`: 紙面に使う黒板の写真の、作者・ライセンス・本人かを確かめた記録（指示書 050）
- `auto.csv`: 公開のデータから自動で作った記事（指示書 057）。`scripts/news_auto.py` が毎日書く。人は変えない
- `auto_visits.csv`: 公式ページの機械向けの日程（schema.org の Event）から自動で作った来日公演（指示書 057）。人は変えない。`visits.csv` に同じ人の同じころの公演があれば、人が書いた方だけを出す
- `auto_sources.csv`: 自動の記事に使ってよい所の一覧。Muse が robots.txt と利用規約を確かめて書く（[SOURCES_README.md](SOURCES_README.md)）
- `auto_status.md`: 3日続けて取れなかった出どころ（`scripts/news_auto.py` が書く）
- `articles_checked.txt`: ニュースを最後に探した日（足すものがなかった日も書く）
- `inbox/日付.csv`: 新しく届いた調査結果（Claude が抜き取りで確かめて置いたもの）。`--add` で `visits.csv` に足す
- `docs/data/news.json`: ページが読むファイル。`scripts/news.py` が `visits.csv` から作る

## 列

`artist,artist_id,start_date,end_date,city,venue,title,official_url,source_url,checked_at,status,room,image,image_author,image_license`

| 列 | 書き方 |
|---|---|
| artist | アーティスト名（公式ページの書き方） |
| artist_id | `docs/data/graph.json` の人の `id`。黒板にいない人は空。自分の名前の付いたバンドが黒板にいる人（デイヴ・マシューズ → Dave Matthews Band）は、そのバンドの `id` でよい |
| start_date, end_date | `YYYY-MM-DD`。1日だけなら同じ日。同じ会場で何日か続けて出るときは1行にまとめ、最後の日を end_date に |
| city | 都市（東京、大阪、名古屋など） |
| venue | 会場（会場の公式の書き方） |
| title | フェスやツアーの名前。フェスは出演者ごとに1行にして、ここにフェスの名前を入れる |
| official_url | アーティスト、招聘元（主催）、会場、フェスの公式ページ。実際に開いて、日付と会場を確かめたページ |
| source_url | 公演に気づいた一覧のページ（招聘元や会場のスケジュールなど） |
| checked_at | 公式ページで確かめた日（`YYYY-MM-DD`） |
| status | 予定どおりなら空、日程や会場が変わったら `変更`、中止や延期（新しい日が未定）なら `中止` |
| room | 黒板にいない人の教室（rock, blues, jazz, soul, hiphop, pop, electronic, folk, reggae, classical）。公式ページの紹介を読んで決める。黒板にいる人は空でよい（graph.json の本業の教室を使う）。決められないときだけ空にし、「そのほか」の面に入る |
| image, image_author, image_license, image_note | 画像（指示書 050・055）。下の「画像を付ける」。黒板に写真がある人は空でよい |

届いたファイルには、`old_start_date,old_venue`（変更前の初日と会場）が付くことがあります。`status` と画像の列はなくても読めます。

## 画像を付ける（指示書 050）

記事と公演には、紙面で画像を1つ付ける。次の順で選ぶ（`articles.csv` も同じ列）。

1. **黒板にその人の写真があるとき**: 列は空のまま。`python scripts/news.py --thumbs` で、黒板と同じ写真（Wikimedia Commons）を1人1枚の小さな画像にして `docs/img/news/<id>.jpg` に置く（Pillow が要る）。その写真の Commons のページを開いて、本人か、作者、ライセンスを確かめ、`photo_credits.csv`（file, author, license, depicts, checked_at）に1行書く。書くまでは紙面に出さない（チラシ風の絵になる）。書いていない分は、毎日の Actions が Commons で確かめて足す（`--credits`）。紙面には作者・ライセンスと Commons のページへのリンクが出る
2. **黒板に写真がない人**: Wikimedia Commons で、その人本人の写真（演奏中、会場、楽器でもよい）を探す。ファイルのページを開いて、本人か、作者、ライセンスを確かめ、`image` にファイル名（`File:` は付けない）、`image_author` に作者、`image_license` にライセンス（例: `CC BY-SA 4.0`）を書く。同じ名前の別人に注意する
   - グループや「○○トリオ」で、名前の出ている中心の人だけが写っている写真を使うときは、`image_note` にその人の名前（例: `スティーヴ・ガッド`）を書く。写真の下に「写真: スティーヴ・ガッド・作者・ライセンス」と出る
   - 本人の写真がなく、Commons にある会場やその人の楽器の写真を使うときは、`image_note` に `会場の写真` か `楽器の写真` と書き、本人の写真と間違えないようにする
   - 探し方の例（指示書 055）: 英語版 Wikipedia のその人のページの写真（API の `prop=pageimages`）を見つけ、Commons の API（`prop=imageinfo|categories`、`iiprop=extmetadata`）で、作者・ライセンスと、分類か説明にその人の名前があるかを確かめる。分類が「削除の依頼」に入っているものは使わない
   - 確かめた写真は `photo_credits.csv` にも1行書いておく（file, author, license, depicts, checked_at）
3. **どれもなければ**: 列は空のまま。画面が、教室の色と楽器のドット絵で「イラスト」と書いたチラシ風の絵を描く

ニュースサイトの写真、公演の公式チラシ、アーティストの SNS の画像は使わない。写真を使わない行は `image` に `-` と書く。`--check` は、`image` があるのに作者かライセンスが空の行を間違いにし、黒板に写真があるのに `docs/img/news/` のファイルがない人（`--thumbs` で作る）と、`photo_credits.csv` にまだない写真を知らせる。

## 毎週の更新のしかた

**この手順を行うのは、ほかの生成AI（Muse や GenTeam など）です。** Claude と Duet は 2026-12-26 で手での調べものをやめました。ふだんの更新は、自動で集める仕組み（指示書 057）が受け持ちます。

1. 招聘元と会場の公式のスケジュールを、**月ごとの一覧の最後の月まで**見て、今日より後の来日公演を探す。
   **トップページだけで済ませない**。トップの「発売中」には、売り切れた公演や先の公演が出ない（2026-12-26、これでデイヴ・マシューズ、Radiohead、Weezer など24組が漏れていた）。**売り切れの公演も載せる**

   | 主催・会場 | 見るページ |
   |---|---|
   | スマッシュ | `https://smash-jpn.com/calendar/?year=2027&month=1` を月を変えて、公演のない月まで |
   | クリエイティブマン | `creativeman.co.jp/event/`（月のカレンダー）、`/upcoming/`、トップの上の大きな絵（`/artist/年/…` の公演はここにしか出ないことがある）、`rockinonsonic.com` |
   | ウドー音楽事務所 | `udo.jp/shows/western-music` |
   | ライブ・ネイション・ジャパン | `livenationhip.co.jp`（トップの注目公演と `all-events`） |
   | ビルボード | `billboard-live.com`（東京・横浜・大阪の月ごと）と、ホール公演の `billboard-japan.com` |
   | ブルーノートなど | `bluenote.co.jp`、`cottonclubjapan.co.jp`、`bluenoteplace.jp` の月ごと |
   | クラシック | `japanarts.co.jp`、`kajimotomusic.com` |
   | そのほかの主催 | 東京音協（`t-onkyo.co.jp`）、BEATINK（`beatink.com`）、ホットスタッフ（`red-hot.ne.jp`）、AEGX（`aegx.jp/news/`）、ソリッドサウンドファーム（`solidsoundfirm.jp`）、キョードー東京（`kyodotokyo.com`） |
   | フェス | rockin'on sonic、GREENROOM、GMO SONIC、サマーソニック、フジロック（出演者が発表されたら1人1行） |

   **最後に漏れを確かめる（必ず）**: 来日公演の一覧サイトを2つ（例: `yougaku-live.com/calendar/2027`、`marutoamu.com/live/raigo`）読み、名前を1行に1人で書いたファイルを作って `python scripts/news.py --missing 名前.txt` を動かす。「黒板にいる」と出た人は全員、いない人も大きな会場の人は、公式ページを探して載せる。公式ページが見つからなかった人は、プルリクエストの本文に名前を書く（一覧サイトは気づく手がかりだけに使い、写さない）
2. 公演ごとに公式ページを開き、日付と会場を確かめてから1行書く。確かめられない公演は載せない。推測の日付や URL は書かない
3. 事実（だれが、いつ、どこで、公式のリンク）だけを書く。記事の文章や写真は写さない
4. チケット販売サイトやニュースサイトは、公演に気づく手がかりとしてだけ使う。一覧を丸ごと写したり、プログラムで自動取得したりしない
5. ここ（visits.csv）には来日公演だけを載せる。日本のアーティストの国内公演は載せない。新譜や訃報などのニュースは `articles.csv` に書く（下の「ニュース」）
6. 新しい行は `inbox/日付.csv` にまとめて書き、取り込む:

   ```
   python scripts/news.py --add data/news/inbox/2027-01-07.csv
   ```

   - 同じ公演（アーティスト・初日・会場が同じ）は、新しい確認日と内容に更新する。同じファイルを2回足しても増えない
   - `変更` の行は、アーティストと `old_start_date`・`old_venue` で元の公演を探して書き換える。見つからなければ新しい公演として足し、画面に知らせる
   - `中止` の行は、元の公演の `status` を `中止` にする。見つからなければ足さず、画面に知らせる
   - `artist_id` は `graph.json` と照らして直す（名前で1人に決まればその人、決まらなければ空）。直した行は画面に出る
7. 画像を付ける（上の「画像を付ける」）。黒板にいる人を足したら `python scripts/news.py --thumbs`
8. `python scripts/news.py` で確かめて `docs/data/news.json` を作り直し、`visits.csv` と一緒に入れる
   - `--check` は確かめるだけ。日付の間違い、空の URL、同じ公演の重なり、graph.json にない ID があると失敗する
   - GitHub Actions の「校内Newsのデータ確認」が、CSV が変わるたびに同じことを確かめ、news.json が作り直してあるかも見る

終わった公演は消さなくてよい。ページを開いた日の日本時間で、終わりの日が過ぎた公演は自動で隠れる。中止の公演も、元の日が過ぎるまでは「中止」の印を付けて出る。

## ニュース（articles.csv。指示書 016）

列: `id,date,kind,artist,artist_id,room,headline,summary,source_name,source_url,source_url2,checked_at,lang`

| 列 | 書き方 |
|---|---|
| id | `日付-名前`（例: `2026-12-18-faith-no-more`）。重ならないように |
| date | 出来事の日（発表の日、発売日、亡くなった日など）。分からなければ記事が出た日 |
| kind | 新譜／再結成・解散／受賞／ツアー／インタビュー／ゴシップ／訃報／そのほか |
| artist, artist_id | 名前と、黒板にいる人なら graph.json の id。バンドの一員のニュースは、その人が黒板にいなければバンドの id でよい |
| room | 黒板にいない人の教室（来日公演と同じ） |
| headline | 見出し。30字まで。自分で書く |
| summary | 本文。60〜150字。事実だけを短く、自分で書く |
| source_name, source_url | 出典の名前と URL（記事を開いて、日付と事実を確かめたページ） |
| source_url2 | 2つ目の出典（訃報と解散は、公式の発表でなければ必ず） |
| checked_at | 出典を確かめた日 |
| lang | 日本語で読める記事なら `ja`（インタビューに「日本語」の印が付く） |

- **探し方**: 本人・レーベル・主催者の公式の発表と、名の知れた音楽メディアや通信社（Rolling Stone、Billboard、NME、Pitchfork、Stereogum、DownBeat、JazzTimes、NPR、AP、Reuters、ナタリー、Real Sound、Billboard JAPAN、Mikiki など）の記事を見る。日本のアーティストのニュースも載せる。ニュースサイトの一覧をプログラムで自動取得しない
- **書き方**: 元の記事の文章・見出し・写真は写さない。自分の文で、だれが・いつ・何をしたかを書く。元の記事へのリンクを必ず付ける
- **見てよい出典**: 上の公式の発表と、名の知れたメディア。出どころの分からないうわさ、うわさのまとめサイト、ほかの媒体のうわさをまとめ直しただけの記事は使わない
- **インタビュー**: どこに、だれのインタビューが載ったかのお知らせ。媒体名、何についての話か、元の記事へのリンクを書く。本人の発言は長く写さず、要点を自分の文で書く
- **ゴシップ**: 交友、恋愛や結婚、バンド内のもめごと、SNS での言い合い、意外な趣味などの軽い話題。本人が公にしたことか、名の知れた媒体が記者の名前や取材先を示して報じたことだけ。「○○（媒体名）が〜と報じた」「本人が SNS で〜と書いた」のように、だれの話かを本文に必ず書く（`--check` が、本文に source_name の媒体名があるかを見る）。本人が否定していれば、それも書く。病気、依存、性的なこと、裁判で決まっていない犯罪の疑い、未成年の家族、住んでいる所は、報じられていても載せない。人をばかにする書き方をしない。誤報や訂正が出たら直すか外す
- **訃報と解散**: 公式の発表（source_name に「公式」と書く）か、別々の出典2つで確かめる。訃報は死因の推測を書かない
- 記事は出来事の日から30日で紙面から外れる（CSV には残し、`#/news/archive` で読める）
- 画像を付ける（上の「画像を付ける」。黒板にいる人を足したら `python scripts/news.py --thumbs`）
- 書いたら `python scripts/news.py` で確かめて `docs/data/news.json` を作り直す。`--check` は日付、URL、字数（見出し30字まで、本文60〜150字）、kind、教室、ID、重なり、訃報と解散の出典、ゴシップの媒体名を見る

## 一面の選び方（画面が自動で選ぶ。指示書 016）

- 黒板にいる人: 年表で引いて見たときに残す順（`docs/app.js` の重要度）で、全体の上位300人に入る人
- 黒板にいない人: `big_acts.csv` に、1万人以上入る会場と、収容人数を確かめた公式のページを書いた人
- 来日は日付が近く重要度の高い順、ニュースは新しく重要度の高い順。同じ人は一面に1本まで。ゴシップは1本まで、訃報とゴシップはいちばん大きい記事にしない
