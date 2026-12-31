# Genspark への調査依頼文

> **GenTeam の毎日の仕事（2026-12-30〜）**: 毎日 21:00 に、依頼文 1〜3 のうち行数がいちばん少ないテーマを1つ選び、
> [TARGETS.md](TARGETS.md) のそのテーマの一覧を上から順に調べて、CSV 1本（60行程度）を genspark/<日付> ブランチの PR にする。
> TARGETS.md はデータを作り直すたびに自動で更新され、調べ終わった人は消えるので、毎回同じ手順で続けられる。
> 取り込みは Claude が月曜朝にまとめて行う（GenTeam がマージする必要はない）。
> **2026-12-31 にリポジトリの履歴を作り直しました。`git pull` が「divergent branches」「unrelated histories」で止まったら、手元のコピーは古いので消し、新しく `git clone` してから始めてください。**

黒板アプリで線（つながり）が足りないところを、Genspark に調べてもらうための依頼文です。
下の「依頼文」の枠の中を、上から下まで丸ごとコピーして Genspark に貼り付けてください。
1回に1つずつ頼むと、取りこぼしが少なくなります。

## いま使う形（2026-12-20 更新）: Gmail の下書きで受け渡し

Genspark の無料プランでは GitHub への書き込み・定期実行の登録・ファイルのダウンロードができませんでした。
そのため、Genspark には **Gmail の下書き**（件名「黒板CSV <テーマ> <日付>」、本文に CSV）を作ってもらい、
毎週月曜 8:49 に動く Claude の定期タスクが下書きを読んで取り込みます（Claude 自身も毎週1テーマ調べます）。

Genspark の設定で Gmail コネクタをつないでから、新しい会話に下の枠を丸ごと貼ってください。
テーマを変えるときは「対象」を依頼文 2・3 の対象に、件名の japan を blues / recent に差し替えます。
クレジットが足りないときは「目標 100 行」を 50 行に減らします。

```
あなたは音楽評論のリサーチャーです。日本のロック・ポップのアーティスト同士の「誰が誰から影響を受けたか」「誰と似ていると言われるか」を、根拠のURL付きで集めてください。結果はファイルではなく、私の Gmail の下書きとして保存してください（送信はしない）。

■ 対象（この人たちを中心に。相手は日本・海外どちらでもOK）
はっぴいえんど, 大滝詠一, 細野晴臣, イエロー・マジック・オーケストラ, 山下達郎, 松任谷由実, 中島みゆき, キャロル, 矢沢永吉, RCサクセション, 忌野清志郎, 憂歌団, ARB, ザ・スターリン, サザンオールスターズ, BOØWY, 布袋寅泰, THE BLUE HEARTS, ユニコーン, X JAPAN, LUNA SEA, L'Arc〜en〜Ciel, GLAY, B'z, THE YELLOW MONKEY, スピッツ, Mr.Children, BLANKEY JET CITY, THEE MICHELLE GUN ELEPHANT, フィッシュマンズ, ゆらゆら帝国, NUMBER GIRL, くるり, SUPERCAR, Hi-STANDARD, ELLEGARDEN, the pillows, BUMP OF CHICKEN, ASIAN KUNG-FU GENERATION, 椎名林檎, 東京事変, 銀杏BOYZ, サンボマスター, RADWIMPS, サカナクション, ONE OK ROCK, 米津玄師, King Gnu, Official髭男dism, Vaundy, 羊文学, Kroi

■ ルール
- 根拠は本人のインタビュー、音楽誌・音楽サイトの記事、レビュー、Wikipedia など。Wikipedia 以外の出典もできるだけ使う
- 実際に開いて確認できたページのURLだけを source_url に書く。URLを推測で作らない。根拠が見つからない関係は書かない
- 1行に1つの関係。同じ組み合わせを重複させない。目標 100 行

■ CSVの形（この列名・この順番）
artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid
- artist / target: 日本のアーティストは日本語版Wikipediaの記事名どおり、海外は英語名
- relation: 影響を受けた / 影響を与えた / 似ている / メンバー / その他 のどれか1つだけ（「影響を受けた」は artist が target から影響を受けた、の意味）
- strength: 1〜5。本人が明言=5、本人の発言を記事が紹介=4、評論家の指摘=3、複数のファンやブログの声=2、1件だけの声=1
- note: 根拠の一言。カンマを含むときは " " で囲む
- artist_genre / target_genre: 例 ロック, J-pop, パンク, シティポップ, フォーク
- artist_mbid / target_mbid: 空欄でよい

■ 保存のしかた
Gmail コネクタで、私の Gmail に下書きを1通作る（送信はしない）。
件名: 黒板CSV japan <今日の日付 YYYY-MM-DD>
本文: 上のCSVを、ヘッダー行から最後の行まで省略せずにそのまま貼る（説明文は入れない）
行が多くて1通に入らないときは、件名の最後に (1) (2) と付けて分ける。
最後にこのチャットで「何行を何通の下書きにしたか」だけ報告してください。
```

## （うまくいかなかった方法）Genspark だけで定期実行する

Genspark には「スケジュール（定期実行）」と「GitHub コネクタ」があります（2026-12 時点、ヘルプセンターで確認）。
組み合わせると、スマホで一度設定するだけで、毎週 Genspark が調べてリポジトリに CSV を届けてくれます。

1. Genspark の設定 →「コネクタ」で **GitHub** をつなぎ、`raijyo/school-of-rock-blackboard` を選ぶ
2. Super Agent（ https://www.genspark.ai/agents?type=super_agent ）に、下の「定期実行の依頼文」を貼る
3. 届いたプルリクエストは、自動の書き方チェックが通ったら Claude がマージする
   （GitHub に書き込めなかった回は、結果の CSV が Genspark のチャットに出るので、それを Claude のチャットに添付）

毎回クレジットを使うので、頻度は週1回にしています。

```
これから毎週月曜の朝9時（日本時間）に、次の調査を自動で実行してください。初回は今すぐ1回実行してください。

【毎回やること】
1. GitHub のリポジトリ raijyo/school-of-rock-blackboard を開き、data/external/GENSPARK.md を読む。そこにある「依頼文 1」「依頼文 2」「依頼文 3」が調査テーマです
2. 今週のテーマを1つ選ぶ。1→2→3→1… の順に回す（前回どれをやったかは data/external/ にある genspark_ で始まるファイル名で判断）
3. data/external/ にある既存の CSV をすべて読み、すでにある組み合わせ（artist と target と relation が同じもの）は書かない。前回までに調べていない人・関係を優先する
4. 選んだ依頼文のルールどおりに調べて、CSV を作る（列: artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid）
5. リポジトリに新しいブランチ genspark/<日付> を作り、data/external/genspark_<日付>_<テーマ>.csv（例: genspark_2027-01-04_japan.csv、テーマは japan / blues / recent）としてコミットし、main へのプルリクエストを作る。main には直接書き込まない
6. このチャットに、テーマ・行数・プルリクエストのURLを短く報告する

【守ること】
- source_url は実際に開いて確認できたページだけ。推測でURLを作らない。根拠がない関係は書かない
- relation は「影響を受けた / 影響を与えた / 似ている / メンバー / その他」のどれかだけ。strength は 1〜5 の数字だけ
- data/external/ 以外のファイルは変更しない
- GitHub に書き込めなかったときは、CSV をこのチャットにダウンロードできるファイルとして出す
```

## 結果の受け取り方（手で頼んだとき）

1. Genspark が CSV ファイルを作ったら、ダウンロードして Claude のチャットに添付する
   （ファイルにならず画面に表で出た場合は、その表か文字をそのままコピーしてチャットに貼れば大丈夫）
2. Claude が書き方を確認して直し、`data/external/genspark_<日付>_<テーマ>.csv` としてリポジトリに入れる
3. 入れると自動で黒板のデータが作り直され、数分で画面に線が増える

写真（依頼文 4）の結果は `data/external/photos/` に入れます。Wikimedia Commons の写真だけ使います
（ほかのサイトの写真は、使ってよいか確かめられないため）。

## 今どこが手薄か（2026-12-20 時点）

- 日本のアーティスト同士の「影響」の線が 6 本しかない（日本の定番として挙げた人のほとんどが、影響の線ゼロ）
- ブルースの教室の人の多くに影響の線がない（ロバート・ジョンソン周りは多いが、その前後が薄い）
- 2010 年以降に出てきた人の 4 分の 3 に影響の線がない
- 写真がない人が約半分（特に日本のアーティスト）

---

## 依頼文 1: 日本のロック・ポップの影響関係

```
あなたは音楽評論のリサーチャーです。日本のロック・ポップのアーティスト同士の「誰が誰から影響を受けたか」を、根拠のURL付きで集めてCSVにしてください。

■ 今回調べる人: まず data/external/TARGETS.md の「japan」の一覧を上から順に（すでに調べた人は自動で外してある）。一覧が尽きたら下の対象から

■ 対象（この人たちを中心に。ここにない日本のアーティストが相手でもOK）
はっぴいえんど, 大滝詠一, 細野晴臣, 松本隆, 鈴木茂, ティン・パン・アレー, イエロー・マジック・オーケストラ, 坂本龍一, 山下達郎, 竹内まりや, 松任谷由実, 中島みゆき, キャロル, 矢沢永吉, RCサクセション, 忌野清志郎, 憂歌団, ARB, ザ・スターリン, フラワー・トラベリン・バンド, サザンオールスターズ, BOØWY, 布袋寅泰, THE BLUE HEARTS, ザ・ハイロウズ, ユニコーン, 奥田民生, X JAPAN, LUNA SEA, L'Arc〜en〜Ciel, GLAY, B'z, THE YELLOW MONKEY, スピッツ, Mr.Children, BLANKEY JET CITY, THEE MICHELLE GUN ELEPHANT, フィッシュマンズ, ゆらゆら帝国, NUMBER GIRL, 向井秀徳, くるり, SUPERCAR, Hi-STANDARD, ELLEGARDEN, the pillows, BUMP OF CHICKEN, ASIAN KUNG-FU GENERATION, 椎名林檎, 東京事変, 銀杏BOYZ, サンボマスター, RADWIMPS, サカナクション, ONE OK ROCK, 米津玄師, King Gnu, Official髭男dism, Vaundy, 羊文学, Kroi

■ 集める関係
- 影響を受けた / 影響を与えた（本人のインタビュー・発言、ライナーノーツ、音楽誌や音楽サイトの記事、Wikipedia の記述など）
- 似ている（評論家やレビューで「〇〇っぽい」「〇〇の系譜」と比べられているもの）
- 海外アーティストからの影響（例: はっぴいえんど ← Buffalo Springfield）も歓迎します

■ ルール
- 実際に開いて確認できたページのURLだけを source_url に書く。URLを推測で作らない。根拠が見つからない関係は書かない
- 1行に1つの関係。同じ組み合わせを重複させない
- 目標 100〜200 行

■ 出力（この列名・この順番のCSV。UTF-8。できればCSVファイルとしてダウンロードできる形で）
artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid

- artist / target: 日本のアーティストは日本語版Wikipediaの記事名どおり（例: RCサクセション、THE BLUE HEARTS）。海外のアーティストは英語名
- relation: 次のどれか1つだけ → 影響を受けた / 影響を与えた / 似ている / メンバー / その他
  （「影響を受けた」は artist が target から影響を受けた、の意味）
- strength: 1〜5 の数字。本人が明言=5、本人の発言を記事が紹介=4、評論家の指摘=3、複数のファンやブログの声=2、1件だけの声=1
- note: 根拠の一言（例:「忌野清志郎がインタビューでオーティス・レディングを最大の影響と発言」）。カンマを含むときは " " で囲む
- artist_genre / target_genre: 例 ロック, J-pop, パンク, シティポップ, ブルース, フォーク
- artist_mbid / target_mbid: MusicBrainz の ID が分かれば。分からなければ空欄
```

## 依頼文 2: ブルースの影響関係

```
あなたは音楽史のリサーチャーです。ブルースのミュージシャン同士、またブルースからロックへの「誰が誰から影響を受けたか」を、根拠のURL付きで集めてCSVにしてください。

■ 今回調べる人: まず data/external/TARGETS.md の「blues」の一覧を上から順に（すでに調べた人は自動で外してある）。一覧が尽きたら下の対象から

■ 対象（この人たちを中心に。相手は誰でもOK）
Charley Patton, Son House, Robert Johnson, Blind Lemon Jefferson, Blind Willie Johnson, Lead Belly, Ma Rainey, Bessie Smith, Memphis Minnie, Mississippi John Hurt, Skip James, Big Bill Broonzy, T-Bone Walker, Lightnin' Hopkins, Muddy Waters, Howlin' Wolf, Willie Dixon, Little Walter, Sonny Boy Williamson II, Elmore James, Jimmy Reed, John Lee Hooker, B.B. King, Albert King, Freddie King, Otis Rush, Buddy Guy, Junior Wells, Koko Taylor, Big Mama Thornton, R. L. Burnside, Taj Mahal, Stevie Ray Vaughan, Robert Cray, Gary Clark Jr., 憂歌団

■ 集める関係
- 影響を受けた / 影響を与えた（伝記、インタビュー、博物館や殿堂のページ、音楽史の記事、Wikipedia など）
- 師弟・バンドのメンバー関係（例: Little Walter は Muddy Waters のバンドのメンバー）は「メンバー」か「その他」
- ブルースからロックへの影響（例: Eric Clapton ← Robert Johnson）も歓迎します

■ ルール
- 実際に開いて確認できたページのURLだけを source_url に書く。URLを推測で作らない。根拠が見つからない関係は書かない
- 1行に1つの関係。同じ組み合わせを重複させない
- 目標 100〜150 行

■ 出力（この列名・この順番のCSV。UTF-8。できればCSVファイルとしてダウンロードできる形で）
artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid

- artist / target: 英語版Wikipediaの記事名どおりの英語名（日本のアーティストは日本語名）
- relation: 次のどれか1つだけ → 影響を受けた / 影響を与えた / 似ている / メンバー / その他
  （「影響を受けた」は artist が target から影響を受けた、の意味）
- strength: 1〜5 の数字。本人が明言=5、本人の発言を記事が紹介=4、評論家・研究者の指摘=3、複数のファンやブログの声=2、1件だけの声=1
- note: 根拠の一言。カンマを含むときは " " で囲む
- artist_genre / target_genre: 例 blues, delta blues, Chicago blues, electric blues, rock
- artist_mbid / target_mbid: MusicBrainz の ID が分かれば。分からなければ空欄
```

## 依頼文 3: 2010〜2020年代のアーティスト

```
あなたは音楽ライターのリサーチャーです。2010年代〜2020年代に出てきたアーティストが「誰から影響を受けたか」「誰と似ていると言われるか」を、根拠のURL付きで集めてCSVにしてください。

■ 今回調べる人: まず data/external/TARGETS.md の「recent」の一覧を上から順に（すでに調べた人は自動で外してある）。一覧が尽きたら下の対象から

■ 対象（この人たちを中心に）
海外: Måneskin, Greta Van Fleet, Twenty One Pilots, Ghost, Mitski, Yungblud, The Warning, Beabadoobee, Glass Animals, Foster the People, The Neighbourhood, Lewis Capaldi, Benson Boone, Dominic Fike, Molchat Doma, The Hu, Wet Leg, Fontaines D.C., Black Country, New Road, Idles, Boygenius, Phoebe Bridgers, Billie Eilish, Olivia Rodrigo, Tame Impala, Arctic Monkeys
日本: King Gnu, 米津玄師, Vaundy, Official髭男dism, Mrs. GREEN APPLE, YOASOBI, Ado, 羊文学, Kroi, 緑黄色社会, Saucy Dog, Novelbright, BABYMETAL, BAND-MAID, ずっと真夜中でいいのに。, ヨルシカ, 藤井風, あいみょん

■ 集める関係
- 影響を受けた / 影響を与えた（本人のインタビュー、音楽メディアの記事、レビュー、Wikipedia など）
- 似ている（レビューで比べられているもの。サブスクの「似ているアーティスト」より、文章で比べている記事を優先）
- 相手は昔のアーティストでもOK（例: Greta Van Fleet ← Led Zeppelin）

■ ルール
- 実際に開いて確認できたページのURLだけを source_url に書く。URLを推測で作らない。根拠が見つからない関係は書かない
- 1行に1つの関係。同じ組み合わせを重複させない
- 目標 100〜200 行

■ 出力（この列名・この順番のCSV。UTF-8。できればCSVファイルとしてダウンロードできる形で）
artist,target,relation,source_url,strength,note,artist_genre,target_genre,artist_mbid,target_mbid

- artist / target: 海外のアーティストは英語版Wikipediaの記事名どおりの英語名、日本のアーティストは日本語版Wikipediaの記事名どおり
- relation: 次のどれか1つだけ → 影響を受けた / 影響を与えた / 似ている / メンバー / その他
  （「影響を受けた」は artist が target から影響を受けた、の意味）
- strength: 1〜5 の数字。本人が明言=5、本人の発言を記事が紹介=4、評論家の指摘=3、複数のファンやブログの声=2、1件だけの声=1
- note: 根拠の一言。カンマを含むときは " " で囲む
- artist_genre / target_genre: 例 rock, indie rock, alternative, J-pop, ロック
- artist_mbid / target_mbid: MusicBrainz の ID が分かれば。分からなければ空欄
```

## 依頼文 4: 写真（Wikimedia Commons のみ）

```
次のアーティストの写真を Wikimedia Commons（commons.wikimedia.org）で探して、ファイル名をCSVにしてください。

■ 対象
キャンディーズ, 松田聖子, 中森明菜, 山口百恵, 松任谷由実, 中島みゆき, はっぴいえんど, RCサクセション, 忌野清志郎, 憂歌団, ARB, ザ・スターリン, サザンオールスターズ, 桑田佳祐, THE BLUE HEARTS, 甲本ヒロト, THE YELLOW MONKEY, BLANKEY JET CITY, THEE MICHELLE GUN ELEPHANT, SUPERCAR, Hi-STANDARD, ELLEGARDEN, 東京事変, 銀杏BOYZ, サンボマスター, 米津玄師, Ado, King Gnu, Official髭男dism, Vaundy, 羊文学, きのこ帝国, 緑黄色社会, Saucy Dog, Novelbright, Kroi

■ ルール
- Wikimedia Commons にあるファイルだけ。ほかのサイト（公式サイト、ニュース、SNS、画像検索）の写真は使わない
- 本人（バンドならメンバー全員かボーカル）がはっきり写っているもの。ロゴ・ジャケット・会場写真は不可
- 見つからない人は行を書かない（無理に埋めない）

■ 出力（この列名のCSV。UTF-8）
artist,commons_file,note
- artist: 上の対象の名前のまま
- commons_file: ファイルのページのURL（例: https://commons.wikimedia.org/wiki/File:XXXX.jpg）
- note: 写っている人・撮影年など一言
```
