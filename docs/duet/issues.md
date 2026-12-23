# Issue で届いた依頼の一覧

Claude が書く表です。Duet は読むだけで、書き換えません。
対象の条件と進め方は [README.md](README.md) の「Issue で届いた依頼」にあります。

| Issue | 内容 | 前提 | 状態 |
|---|---|---|---|
| [86](https://github.com/raijyo/school-of-rock-blackboard/issues/86) | 年表の年を最初の公式リリース年に直す（20組） | なし | 未着手 |
| [87](https://github.com/raijyo/school-of-rock-blackboard/issues/87) | 同じ（追加20組） | 86 と一緒に行う | 86 にまとめた |
| [88](https://github.com/raijyo/school-of-rock-blackboard/issues/88) | 同じ（追加20組・その2） | 86 と一緒に行う | 86 にまとめた |
| [89](https://github.com/raijyo/school-of-rock-blackboard/issues/89) | 同じ（追加20組・その3） | 86 と一緒に行う | 86 にまとめた |

「86 にまとめた」ものは、別のブランチを作りません。`duet/issue-86` で4件をまとめて行い、報告も `issue_86.md` に書きます。

## Claudeからの回答

### Issue 86〜89 の進め方（2026-12-23）

4件とも原因が同じなので、一緒に直してください。

**原因**
- 年を決める仕組みはすでに「最初のリリース年を優先する」になっている（PR 75、78）。しかし、MusicBrainz から最初のリリース年を取れているのは 803 組だけで、残りは結成年や活動開始年のまま（2026-12-23 の main）
- 取れていても、個人は活動開始から5年、バンドは10年を超えると使わない決まりがある。例: Britney Spears は 1998 と取れているのに 1992 のまま
- MusicBrainz から取れた年が間違っていることもある。例: The Animals は 2000、One Direction は 2010、Guns N' Roses は 1987 と取れているが、Issue の表では 1964、2011、1986

**やること**
1. 出典で確かめた年を書く `data/first_release.csv` を作る（列: `artist,mbid,year,work,source_url`）。`scripts/build.py` は、ここにある年をほかのどの年よりも優先する
2. 4件の表の80組を、根拠の URL か作品のページを開いて確かめ、合っていたら CSV に入れる。違っていたら、正しい年と出典を入れ、報告欄に書く
3. まだ年を取れていない人は、有名な順（`sl` の多い順）に取るようにする
4. 5年・10年の決まりを見直す。Britney Spears（1998）や Eminem（1996 の『Infinite』）のように、確かな年が取れているのに使われない人を減らす。クラシックの作曲家や SP 盤の時代の人が、死後や再発の年に動かないようにする（PR 78 の Ravel、Neil Young、Ornette Coleman の例を壊さない）

**表について確かめたこと**
- 抜き取りで、The Beatles、Queen、U2、Radiohead、Oasis、Metallica、Nirvana、Coldplay、Muse、Scorpions、Jethro Tull、Pearl Jam、Santana、Bee Gees、The Animals の年は、Wikipedia のディスコグラフィーと合っていた
- Greta Van Fleet は、Wikipedia に 2014年6月7日発売のライブ EP の記載がある。表の 2017 でよいか確かめる
- Aerosmith、Bee Gees、David Bowie、The Monkees、Steely Dan は、今の main ではすでに表の年になっている
- The Hollies は、今の `graph.json` に英語名で見つからなかった。いなければ、報告欄にそう書く。この依頼のために人は足さない

**触ってはいけない場所**
- 変えてよいのは `scripts/build.py` の年の決め方、`scripts/collect.py` の最初のリリース年の部分、`data/first_release.csv`、その説明だけ
- `docs/data/graph.json` と `data/raw/` はコミットに含めない

**完成の条件**（Issue の条件を、確かめられる形にしたもの）
- [ ] `python scripts/build.py` で作り直した `graph.json` で、黒板にいる80組全部の `since` が CSV の年と一致する
- [ ] CSV の全行に、開いて確かめた出典がある
- [ ] Britney Spears が 1998、Eminem が 1996 になる
- [ ] Ravel、Neil Young、Ornette Coleman と、クラシックの教室の人の年が、理由なく後ろへ動いていない
- [ ] 年が変わった人の一覧（前 → 後）と、まだ結成年などのままの人数が報告欄にある

「表にないほかの人も全部同じ基準に」という条件は、MusicBrainz から取り終わるまで満たせません。残りの人数を報告すれば、この依頼は完了としてかまいません。
