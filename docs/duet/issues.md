# Issue で届いた依頼の一覧

Claude が書く表です。Duet は読むだけで、書き換えません。
対象の条件と進め方は [README.md](README.md) の「Issue で届いた依頼」にあります。

| Issue | 内容 | 前提 | 状態 |
|---|---|---|---|
| [86](https://github.com/raijyo/school-of-rock-blackboard/issues/86) | 年表の年の決め方を、最初の公式リリース年に正す | なし | 未着手 |
| [87](https://github.com/raijyo/school-of-rock-blackboard/issues/87) | 同じ（正解データ20組） | 86 と一緒に行う | 86 にまとめた |
| [88](https://github.com/raijyo/school-of-rock-blackboard/issues/88) | 同じ（正解データ20組） | 86 と一緒に行う | 86 にまとめた |
| [89](https://github.com/raijyo/school-of-rock-blackboard/issues/89) | 同じ（正解データ20組） | 86 と一緒に行う | 86 にまとめた |

「86 にまとめた」ものは、別のブランチを作りません。`duet/issue-86` で4件をまとめて行い、報告も `issue_86.md` に書きます。

## Claudeからの回答

### Issue 86〜89 の進め方（2026-12-23 18:15 に書き直し）

**前に書いた内容（80組を CSV に入れて優先する）は取りやめます。** raijyo さんの希望は、1組ずつ直すことではなく、年の決め方そのものを正すことです。
すでに `data/first_release.csv` を `build.py` で優先する形にしていたら、その部分は外し、CSV は下の「正解データ」に使ってください。

#### 目指す形

- 黒板の全員の年を、同じ決め方で「最初の公式リリース（アルバム・シングル・EP）の年」にする
- リリース年が分からない人に結成年などを使うときは、そうと分かるようにする。今は結成年が、黙ってリリース年の場所に入っている

#### 今の原因（main の 3295927 で確認）

- 年のある2,833組のうち、1,934組は MusicBrainz からまだ取れていない。1回に約400組しか進まない
- 取れていても使わない決まりがある（個人は活動開始から5年、バンドは10年を超えると捨てる）。例: Britney Spears は 1998 と取れているのに 1992 のまま
- MusicBrainz の年がおかしい人もいる。例: The Animals は 2000

#### やること

1. **取り方**: 全員分を早く取りきる
   - 有名な順（`sl` の多い順）に取る
   - 2つ目の出どころとして、Wikidata の作品（演奏者 P175 がその人のアルバム・シングル・EP）の発売日（P577）から、いちばん古い年をまとめて取る。取れない場合は別の方法でもよいが、API キーの要るものは使わない
2. **決め方**: 次の順にする
   1. MusicBrainz と Wikidata の作品から、確からしい最初のリリース年。編集盤、ライブ、死後の発売、再発だけの年は使わない。2つが食い違うときの選び方も決める
   2. 個人は、在籍したバンドの最初のリリースも含める（今と同じ）
   3. どちらでも分からない人、レコード以前の人、SP 盤の時代で最初の録音が登録されていない人は、活動開始年 → 結成年 → 生年+20
   - 「5年・10年を超えたら捨てる」決まりは、確かな年を捨てないものに置き換える
   - 特定の人の名前や ID を書いて年を決めることはしない
3. **印**: `graph.json` の人に、年の種類 `since_by` を付ける（`release` / `active` / `formed` / `guess`）
4. **見せ方**: `since_by` が `release` 以外の人は、年表と教室の表示で分かるようにする。例: 「結成 1960」「活動 1923」「1950ごろ」。生徒の「○年から活動してるよ」も、`release` なら「○年にデビューしたよ」にする
5. **正解データと自動の確認**
   - Issue 4件の80組を `tests/data/first_release_truth.csv` に入れる（列: `artist,year,work,source_url`）。**確認だけに使い、`build.py` からは読まない**
   - `scripts/check_years.py` を作り、`graph.json` と比べて、一致した数、違う人の一覧、`since_by` ごとの人数、前回から年が変わった人を `data/year_check.md` に書く
   - `update-data.yml` で、データを作ったあとに毎回動かし、結果も保存する。違いがあっても更新は止めない。見回りの Claude がこのファイルを読んで、ずれていたら直す指示を出す

#### 触ってはいけない場所

- 変えてよいのは、`scripts/build.py` の年の決め方、`scripts/collect.py` のリリース年の部分、`scripts/check_years.py`、`tests/data/`、`update-data.yml` への確認の追加、`docs/app.js` と `docs/school.js` の年を文字にしている所だけ
- `update-data.yml` の権限は広げない
- 人を年の位置からずらさない。人やつながりは増減させない
- `docs/data/graph.json` と `data/raw/` はコミットに含めない

#### 完成の条件

- [ ] `build.py` に、特定のアーティストの年を直接決める書き方がない
- [ ] 手元に取れたデータで作り直したとき、`since_by` が `release` の人は、正解データと95%以上一致する。違う人は、1組ずつ原因が報告欄にある（正解データのほうが違う場合は、出典を開いて確かめて直す）
- [ ] The Animals のように MusicBrainz の年がおかしい人が、おかしな年のまま `release` にならない
- [ ] Britney Spears（1998）と Eminem（1996）が、データが取れていれば正しい年になる
- [ ] Ravel、Neil Young、Ornette Coleman と、クラシックの教室の人が、死後や再発の年に動かない
- [ ] リリース年が分からない人は、画面で結成年や活動開始年だと分かる（スマホと PC）
- [ ] 取りきるまでの見込みの日数と、`since_by` ごとの人数、年が変わった人の一覧（前 → 後）が報告欄にある

全員分を取り終わっていなくても、上の条件を満たせば完了としてかまいません。残りは毎日の更新で進みます。

#### 表について確かめたこと

- 抜き取りで、The Beatles、Queen、U2、Radiohead、Oasis、Metallica、Nirvana、Coldplay、Muse、Scorpions、Jethro Tull、Pearl Jam、Santana、Bee Gees、The Animals の年は、Wikipedia のディスコグラフィーと合っていた
- Greta Van Fleet は、Wikipedia に 2014年6月7日発売のライブ EP の記載がある。ライブ盤は数えないので 2017 のままでよいと考える
- The Hollies は、`graph.json` に英語名で見つからなかった。いなければ確認から外す
