# Issue 105 への対応

- 状態: 取り込み済み
- 作業ブランチ: duet/issue-105

## Duetからの報告

作業開始: 2026-12-24 01:05（日本時間）

### 質問と回答

質問1: Issue 86〜94 と同じく、年の決め方（指示書 011）で扱い、今回は「出典で確かめた19組を正解データ（`tests/data/first_release_truth.csv`）に足す」だけで main に入れてよいですか。
Issue の完成の条件は「20組すべての表示年が正しい年と一致」ですが、1組ずつ年を書き込むと、011 の「特定の人の名前や ID を書いて年を決めることはしない」に反します。

→ issues.md の回答1（2026-12-24 01:20）のとおり、正解データに足すだけで main に入れる。「20組すべてが一致」は、この Issue の完成の条件にしない。

### ここまでにしたこと（このブランチ）

- 表の20組を Wikipedia の作品・ディスコグラフィーのページで確かめ、合った19組を `tests/data/first_release_truth.csv` に足した（計117組）。`build.py` は変えていない
- 足さなかった1組: Grateful Dead。表は 1967（アルバム『The Grateful Dead』）だが、Wikipedia の Grateful_Dead_discography では 1966 にシングル「Don't Ease Me In」/「Stealin'」がある
- 足したが注意のあるもの:
  - Sonic Youth（1982）、Pulp（1983）: その前の年に、いろいろな人の編集盤に1曲入っている（Sonic Youth は 1981 の Noise Fest、Pulp は 1982 の Your Secret's Safe with Us）。本人の作品ではないので数えなかった
  - Jane's Addiction（1987）: 最初の作品はライブ盤。年の決め方ではライブ盤を除いているので、黒板の年とは合わない
  - Lynyrd Skynyrd（1969）: 小さなレーベルのシングル。MusicBrainz にも Wikidata にも 1973 より前の作品がない

### 今の黒板（2026-12-24 01:10 のデータ）と比べた結果

19組のうち、すでに合っているのは9組（Patti Smith、Motörhead、Hüsker Dü、Sonic Youth、Pulp、The Stone Roses、My Bloody Valentine、Dinosaur Jr.、Jane's Addiction）。Issue の「表示の年」は前の決め方のときのもの。

違う10組（黒板 → 正しい年）:

| 名前 | 黒板 | 正しい年 | MusicBrainz の年 |
|---|---:|---:|---|
| Jerry Lee Lewis | 1949 | 1956 | まだ取っていない |
| Eddie Cochran | 1957 | 1955 | まだ取っていない |
| The Everly Brothers | 1957 | 1956 | まだ取っていない |
| Jimi Hendrix | 1965 | 1966 | まだ取っていない |
| Neil Young | 1966 | 1963 | まだ取っていない |
| MC5 | 1969 | 1967 | まだ取っていない |
| T. Rex | 1970 | 1968 | まだ取っていない |
| Thin Lizzy | 1971 | 1970 | まだ取っていない |
| Megadeth | 1984 | 1985 | まだ取っていない（Wikidata の 1984 はデモ） |
| Lynyrd Skynyrd | 1973 | 1969 | 1973（Wikidata も 1973） |

10組のうち9組は、MusicBrainz の最初のリリース年をまだ取っていない人で、毎日5時の更新で取れると、多くは MusicBrainz の年になる見込み。正解データ全体では、一致 83/115（72.2%）、年の種類が「最初のリリース」の人 82/108（75.9%）。

### 確認した方法と結果（main に入れる前）

- 最新の main を取り込み、`python scripts/check_years.py` で正解データ117組と今の黒板を比べられることを確かめた
- `build.py` は変えていないので、黒板の年は変わらない

### 見てほしいところ

画面の変化なし（正解データを足しただけ）。
