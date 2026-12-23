# Issue 86 への対応（87・88・89 をまとめて）

- 状態: 完了
- 作業ブランチ: duet/issue-86

## Duetからの報告

作業開始: 2026-12-23 18:05（日本時間）

### 変えた点

1. `data/first_release.csv` を新しく作った（列: `artist,mbid,year,work,source_url`）。4件の表の80組のうち黒板にいる79組と、完成の条件に出てくる Britney Spears（1998『...Baby One More Time』）・Eminem（1996『Infinite』）の計81行。年は出典のページを開いて読んだもので、`work` はその年に出た最初の作品
2. `scripts/build.py`
   - `load_first_release_csv()` を足し、CSV にある人の年は、MusicBrainz・Wikidata・生年+20 のどれよりも優先する（年の決め方の最後で上書き）
   - 5年・10年の決まりを見直した。前は「個人は活動開始から5年、バンドは10年まで、1950年以降」だったのを、「1960年以降に活動を始めた人は個人もバンドも10年まで、1950年代の人は5年まで、それより前は後ろへ動かさない」にした。LP の時代は MusicBrainz の登録がそろっていて、ソロの前のバンド時代の抜けよりも、確かな年を捨てるほうが多かったため
3. `scripts/collect.py`: まだ最初のリリース年を取っていない人を、有名な順（Wikidata の言語版の数 `sitelinks` の多い順）に取るようにした。前は「活動開始年が分からない人」を先に取っていた

`docs/data/graph.json` と `data/raw/` はコミットに含めていない。

### 確認した方法と結果

- 80組の年は、4つに分けて英語版 Wikipedia の作品のページ（作品のページがなければディスコグラフィーやバンドのページ）を開いて確かめた。80組とも Issue の表の「正しい年」と同じだった。表の根拠が一般的なページ（Punk rock など）や Wikipedia 以外だった行は、作品のページに差し替えた（例: Black Sabbath は Evil Woman のページ、R.E.M. は Radio Free Europe のページ）
- 同じ年のうちにアルバムより先にシングルが出ていた人は、`work` を先に出たほうにした（例: Queen は Keep Yourself Alive、The Doors は Break On Through）
- `python scripts/build.py` で作り直した `graph.json` で、CSV の81行全部の `since` が CSV の年と一致した
- Britney Spears 1992 → 1998、Eminem 1988 → 1996 になった
- Maurice Ravel 1895、Neil Young 1961、Ornette Coleman 1958 は変わらない
- クラシックの教室で年が変わったのは4組で、どれもクラシック専門ではなく、MusicBrainz の最初のリリース年に動いた: Billy Joel 1964 → 1971、Ritchie Blackmore 1960 → 1968、Alexander Gradsky 1964 → 1974、Stephen Warbeck 1991 → 1997。作曲家（1900年より前に生まれた人）は1人も動いていない
- `python scripts/build.py --check` は 0 件のエラー
- collect.py の取る順は、MusicBrainz の代わりに偽の返事を返して確かめた。最初が Michael Jackson、The Beatles、Shakira、Elvis Presley などの順になった

### 年が変わった人（前 → 後、main の graph.json と比べて）

出典で確かめた年（CSV）で変わった人（66組）: The Beatles 1960 → 1962、Madonna 1979 → 1982、Queen 1970 → 1973、The Doors 1965 → 1967、Eminem 1988 → 1996、Britney Spears 1992 → 1998、The Rolling Stones 1962 → 1963、Adele 2006 → 2007、Metallica 1981 → 1983、Pink Floyd 1965 → 1967、Led Zeppelin 1968 → 1969、Nirvana 1987 → 1988、U2 1976 → 1979、Iron Maiden 1975 → 1979、Coldplay 1997 → 1998、AC/DC 1973 → 1974、One Direction 2010 → 2011、Chuck Berry 1953 → 1955、Guns N' Roses 1987 → 1986、Black Sabbath 1968 → 1970、Duran Duran 1978 → 1981、Radiohead 1985 → 1992、Bon Jovi 1983 → 1984、Kiss 1973 → 1974、Sex Pistols 1975 → 1976、Muse 1994 → 1998、Judas Priest 1969 → 1974、Dire Straits 1977 → 1978、Depeche Mode 1980 → 1981、Eagles 1971 → 1972、Scorpions 1965 → 1972、Oasis 1991 → 1994、Måneskin 2016 → 2017、Buddy Holly 1952 → 1956、Ramones 1974 → 1976、Blink-182 1992 → 1995、Arctic Monkeys 2002 → 2005、Joy Division 1976 → 1978、Simon & Garfunkel 1956 → 1957、Foo Fighters 1994 → 1995、Yes 1968 → 1969、Blur 1989 → 1990、Blondie 1974 → 1976、Jefferson Airplane 1965 → 1966、Florence + the Machine 2007 → 2008、Gorillaz 1998 → 2000、Def Leppard 1977 → 1979、Jethro Tull 1967 → 1968、The Animals 1962 → 1964、Weezer 1992 → 1994、Pixies 1986 → 1987、New Order 1980 → 1981、The Stooges 1967 → 1969、Chicago 1967 → 1969、Electric Light Orchestra 1970 → 1971、The Yardbirds 1963 → 1964、Santana 1967 → 1969、The Byrds 1964 → 1965、Tame Impala 2007 → 2008、Roxy Music 1970 → 1972、Simple Minds 1977 → 1979、Echo & the Bunnymen 1978 → 1979、Babymetal 2010 → 2011、The Human League 1977 → 1978、The Cars 1976 → 1978、Greta Van Fleet 2012 → 2017

CSV に入れたが、もともと同じ年だった人（15組）: Aerosmith、Bee Gees、David Bowie、Franz Ferdinand、Genesis、Pearl Jam、R.E.M.、Rush、Steely Dan、Talking Heads、The Kinks、The Monkees、The Smiths、Tool、Van Halen

5年・10年の決まりの見直しで変わった人（37組）: Kylie Minogue 1979 → 1987、Yoko Ono 1961 → 1968、Dove Cameron 2007 → 2014、Ruslana Lyzhychko 1993 → 1998、Cyndi Lauper 1977 → 1983、Lenny Kravitz 1981 → 1989、Billy Joel 1964 → 1971、Doda 1998 → 2007、Pharrell Williams 1992 → 2002、Sheryl Crow 1986 → 1993、Adam Lambert 2001 → 2009、Meat Loaf 1968 → 1977、Donald Glover 2005 → 2011、Missy Elliott 1988 → 1997、Ritchie Blackmore 1960 → 1968、Rufus Wainwright 1988 → 1998、Hillel Slovak 1976 → 1984、Zakk Wylde 1987 → 1995、Sam Ryder 2009 → 2019、Yui Aragaki 2001 → 2007、Gary Clark Jr. 1996 → 2002、Yoko Shimomura 1988 → 1994、Alexander Gradsky 1964 → 1974、Tony Allen 1968 → 1975、Kamasi Washington 2000 → 2007、Gen Hoshino 2000 → 2010、Hitomi Nabatame 1998 → 2004、Stephen Warbeck 1991 → 1997、Zhiar Ali 2017 → 2024、Tak Matsumoto 1981 → 1988、The Spinners 1961 → 1954、Kōji Tamaki 1973 → 1983、Raul Midón 1993 → 1999、Jerry Adriani 1964 → 1973、Tamio Okuda 1987 → 1994、Cassiano 1964 → 1971、Hiro 2007 → 2017

### まだ結成年などのままの人数

年が出ている2833組のうち、
- 出典で確かめた年（CSV）か、MusicBrainz の最初のリリース年が取れているのは約880組（取れていても、条件に合わず使っていない人を含む）
- MusicBrainz の年をまだ取っていないため、結成年・活動開始年・生年+20 のままなのは約1800組（毎日の更新で有名な順に取る）
- MusicBrainz に公式のリリースが見つからなかったのは63組
- 1900年より前に生まれたレコード以前の人は95組（従来どおり）

ほかに年が出ていない人が約1370組いる。

### 確認できていない点

- 開いたページのいくつかは、WebFetch の保存済みのコピー（2026年9〜12月に取得）だった
- 公開ページの見た目は確かめていない（年の数字だけの変更のため）

### 迷って決めた点

- The Byrds: Wikipedia によると、1964年10月に The Beefeaters 名義で「Please Let Me Love You」が出ている。Issue の表どおり、Byrds 名義の最初の「Mr. Tambourine Man」の1965年にした。ただし Simon & Garfunkel（Tom & Jerry 名義の1957年）や David Bowie（Davie Jones 名義の1964年）は別名義の年を使っているので、基準をそろえるなら The Byrds は1964年になる
- The Beatles: 1961年に Tony Sheridan の伴奏として「My Bonnie」に参加しているが、名義が違うので表どおり1962年にした
- Greta Van Fleet: 2014年6月7日のライブ EP の記載があるが、レーベルや形がなく、記事は2017年の「Highway Tune」を最初の公式シングルと呼んでいるので、表どおり2017年にした
- Guns N' Roses は MusicBrainz では1987年だったが、表と Wikipedia のとおり1986年（CSV で前へ動く）
- The Hollies は黒板にいなかった。指示どおり人は足していない
- 見直しで後ろへ動いた人の中には、ソロより前にバンドで出している人もいる（例: 奥田民生 1987 → 1994、Cyndi Lauper 1977 → 1983）。MusicBrainz でバンドとのつながりが取れていない人は防げない。気になる人は CSV に足せば直せる

### 提案

- `data/first_release.csv` が変わったときにも黒板を作り直すよう、`.github/workflows/update-data.yml` の push の `paths` に足すとよい（今回は指示にないので触っていない）
