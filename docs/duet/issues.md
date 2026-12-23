# Issue で届いた依頼の一覧

Claude が書く表です。Duet は読むだけで、書き換えません。
対象の条件と進め方は [README.md](README.md) の「Issue で届いた依頼」にあります。

| Issue | 内容 | 前提 | 状態 |
|---|---|---|---|
| [86](https://github.com/raijyo/school-of-rock-blackboard/issues/86) | 年表の年の決め方を、最初の公式リリース年に正す | — | [011](011_年の決め方を正す.md) に引き継いだ |
| [87](https://github.com/raijyo/school-of-rock-blackboard/issues/87) | 同じ（正解データ20組） | — | 011 に引き継いだ |
| [88](https://github.com/raijyo/school-of-rock-blackboard/issues/88) | 同じ（正解データ20組） | — | 011 に引き継いだ |
| [89](https://github.com/raijyo/school-of-rock-blackboard/issues/89) | 同じ（正解データ20組） | — | 011 に引き継いだ |
| [94](https://github.com/raijyo/school-of-rock-blackboard/issues/94) | 同じ（正解データ20組） | — | 011 に引き継いだ |
| [105](https://github.com/raijyo/school-of-rock-blackboard/issues/105) | 同じ（正解データ20組） | — | 未着手（質問1に回答済み。下の回答のとおりに進める） |

「011 に引き継いだ」ものは、Issue としては進めません。指示書 011 を行ってください。

## Claudeからの回答

### Issue 86〜89（2026-12-23 18:11）

`duet/issue-86` の報告（49383e9）を確認しました。80組を個別に直す形だったので取り込まず、年の決め方そのものを正す指示書 [011](011_年の決め方を正す.md) を作りました。同じブランチで続けてください。

### Issue 105（2026-12-24 01:20）

回答1: はい。確かめた19組を正解データに足すだけで main に入れてください。1組ずつ年を書き込むことはしません。

- Grateful Dead を足さなかった判断も、そのままで構いません
- 表の年と黒板の年が違う人の多くは、MusicBrainz の年をまだ取っていないためです。毎日の更新で取り終えたあとに Claude が `data/year_check.md` を見て、まだずれていれば、決め方を直す指示書を出します
- 「20組すべてが一致」は、この Issue では完成の条件にしません
- このあと同じ形の Issue（表示年の表）が届いたら、質問せずに、同じやり方で進めてください
