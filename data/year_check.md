# 年表の年の確認

- 作った日: 2026-12-31（データ 2026-12-31）
- 正解データ: `tests/data/first_release_truth.csv` の 117 組（黒板にいない 2 組を除いて比べる）
- 一致: 98 / 115（85.2%）
- 年の種類が「最初のリリース」の人だけ: 97 / 113（85.8%）

## 年の種類ごとの人数

| 年の種類 | 人数 |
|---|---:|
| 最初のリリース（`release`） | 3272 |
| 活動開始（`active`） | 492 |
| 結成（`formed`） | 9 |
| 生年+20 の目安（`guess`） | 229 |
| 年なし | 1437 |

## 正解データと違う人（17 組）

| 名前 | 黒板の年 | 年の種類 | 正しい年 | 作品 |
|---|---:|---|---:|---|
| Blink-182 | 1994 | release | 1995 | Cheshire Cat |
| David Bowie | 1965 | release | 1964 | Liza Jane |
| Def Leppard | 1978 | release | 1979 | The Def Leppard E.P. |
| Eddie Cochran | 1956 | release | 1955 | Two Blue Singin' Stars (The Cochran Brothers) |
| Eminem | 1988 | release | 1996 | Infinite |
| Greta Van Fleet | 2013 | release | 2017 | Highway Tune |
| Guns N' Roses | 1987 | release | 1986 | Live ?!*@ Like a Suicide |
| Jerry Lee Lewis | 1949 | active | 1956 | Crazy Arms |
| Judas Priest | 1971 | release | 1974 | Rocka Rolla |
| Lynyrd Skynyrd | 1973 | release | 1969 | Need All My Friends |
| MC5 | 1966 | release | 1967 | I Can Only Give You Everything |
| Neil Young | 1966 | release | 1963 | The Sultan (The Squires) |
| One Direction | 2010 | release | 2011 | What Makes You Beautiful |
| Simon & Garfunkel | 1964 | release | 1957 | Hey Schoolgirl |
| The Animals | 1962 | release | 1964 | Baby Let Me Take You Home |
| The Everly Brothers | 1957 | release | 1956 | Keep A-Lovin' Me |
| The Supremes | 1961 | release | 1960 | Tears of Sorrow (The Primettes) |

## 黒板にいない人（2 組）

The Fall、The B-52's

## 前回から年が変わった人（3 組）

| 名前 | 前 | 後 | 年の種類 |
|---|---:|---:|---|
| P-Square | 2007 | 2003 | release |
| Ricky Ford | 1978 | 1982 | release |
| レキシ | 2007 | 2000 | release |
