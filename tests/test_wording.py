"""言い回しの注意（指示書 097、scripts/wording.py）の確認。決まりごとに、引っかかる文と引っかからない文を並べる"""
import json
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import wording as W  # noqa: E402


def rules(notes):
    return [r for r, _, _ in notes]


class RepeatTest(unittest.TestCase):
    def test_3回で注意(self):
        ss = ["技を見せるためではなく、歌うために弾く。", "速さではなく、置き方を選ぶ。", "音の量ではなく、間で聴かせる。"]
        self.assertEqual(rules(W.repeat_notes(ss)), ["repeat"] * 3)

    def test_2回は注意しない(self):
        self.assertEqual(W.repeat_notes(["技ではなく歌。", "速さではなく置き方。", "1965年に録音した。"]), [])

    def test_1文に2回も数える(self):
        ss = ["AではなくB、CではなくD。", "EではなくF。"]
        self.assertEqual(len(W.repeat_notes(ss)), 2)

    def test_だからで始まる文(self):
        ss = ["だから声が残る。", "だから二人は組んだ。", "だから今も聴かれる。"]
        self.assertEqual(rules(W.repeat_notes(ss)), ["repeat"] * 3)
        self.assertEqual(W.repeat_notes(["だから声が残る。", "それだから組んだ。", "彼はだから強い。"]), [])

    def test_のだで終わる文(self):
        ss = ["それが新しかったのだ。", "形が残るのである。", "声が先に届いたのだ。"]
        self.assertEqual(len(W.repeat_notes(ss)), 3)
        self.assertEqual(W.repeat_notes(["それが新しかったのだ。", "形が残るのだと思う。", "のだ、と言った。"]), [])

    def test_とはである(self):
        ss = ["ソウルとは、置き場所のことである。", "ブルースとは、暮らしの歌だ。", "ジャズとは、会話である。"]
        self.assertEqual(len(W.repeat_notes(ss)), 3)
        self.assertEqual(W.repeat_notes(["ソウルとは何かを語った。", "彼とは長い付き合いだ。", "ジャズとは、会話である。"]), [])


class PersonTest(unittest.TestCase):
    hit = ["叫びが、曲の先頭を走る。", "聴く側の肩が、勝手に動き始める。", "低音が語る。", "旋律は泣いている。", "ピアノが歌い始める。",
           "体が先に反応する。", "声は眠らない。", "トランペットは、競争の場でも笑いを忘れない。"]
    miss = ["歌い出しの前に、伴奏なしの叫びが入る。", "彼は1965年に録音を始めた。", "声が高い。", "旋律が歌いやすいのは、その下地があるから。",
            "左手が低音と和音の間を跳ぶ。", "母音が伸びる。", "低音がうなる。", "彼の声は歌うというより噴き出す。", "団体が動き出した。",
            "聞き手は語り手を他人事にできない。"]

    def test_引っかかる文(self):
        for s in self.hit:
            with self.subTest(s=s):
                self.assertEqual(rules(W.person_notes([s])), ["person"])

    def test_引っかからない文(self):
        for s in self.miss:
            with self.subTest(s=s):
                self.assertEqual(W.person_notes([s]), [])


class TitleTest(unittest.TestCase):
    names = {"ハービー・ハンコック", "Herbie Hancock", "マイルス・デイヴィス"}

    def test_引っかかる題(self):
        for t in ["浮かぶ和音、踊る低音", "和音は景色になる", "景色になる", "最初に聴く一枚", "受け継がれたもの", "名前より、音"]:
            with self.subTest(t=t):
                self.assertEqual(rules(W.title_notes([("見出し", t)], self.names)), ["title"])

    def test_引っかからない題(self):
        for t in ["『Chameleon』の低音と、電気鍵盤の役目", "1959年の録音", "マイルス・デイヴィスとの5年", "ギターの音の作り方", "Head Hunters の作り方",
                  "夜想曲とマズルカ", "「So What」の入り"]:
            with self.subTest(t=t):
                self.assertEqual(W.title_notes([("見出し", t)], self.names), [])


class SharedTest(unittest.TestCase):
    def test_4人以上に出る並び(self):
        tmpl = "最初に聴く一枚として、私は"
        people = {f"p{i}": [f"{tmpl}『作品{i}』を置く。", f"彼は{i}つめの道を選んだ。"] for i in range(4)}
        grams = {k: W.ngrams("".join(v)) for k, v in people.items()}
        c = Counter()
        for g in grams.values():
            c.update(g)
        n = W.shared_notes(people["p0"], c, grams["p0"])
        self.assertEqual(rules(n), ["shared"])
        self.assertIn(tmpl, n[0][2])

    def test_3人までは注意しない(self):
        people = {f"p{i}": ["最初に聴く一枚として、私はこれを置く。"] for i in range(3)}
        c = Counter()
        for v in people.values():
            c.update(W.ngrams("".join(v)))
        self.assertEqual(W.shared_notes(people["p0"], c, W.ngrams("".join(people["p0"]))), [])

    def test_名前の並びは数えない(self):
        s = ["ローリング・ストーンズのキース・リチャーズ。"]
        c = Counter()
        for _ in range(5):
            c.update(W.ngrams("".join(s)))
        self.assertEqual(W.shared_notes(s, c, W.ngrams("".join(s))), [])


class ReportTest(unittest.TestCase):
    def test_行の番号と理由(self):
        lines = ["---", "title: x", "---", "", "聴く側の肩が、勝手に動き始める。"]
        out = W.report("a.md", W.person_notes(W.split_sentences(lines[4])), lines)
        self.assertEqual(len(out), 1)
        self.assertIn("a.md:5", out[0])
        self.assertIn("人のような動作", out[0])

    def test_特別授業の1枚分(self):
        d = {"comment": "低音が語る。速さではなく、置き方。", "tracks": [{"note": "AではなくB。CではなくD。"}], "title": "x"}
        with tempfile.TemporaryDirectory() as t:
            p = Path(t) / "01.json"
            p.write_text(json.dumps(d, ensure_ascii=False, indent=2), encoding="utf-8")
            out = W.lesson_notes(p, lambda f: json.loads(Path(f).read_text(encoding="utf-8")))
        self.assertEqual(sum("人のような動作" in x for x in out), 1)
        self.assertEqual(sum("繰り返し" in x for x in out), 3)


class StoriesTableTest(unittest.TestCase):
    def test_作り直しても同じ(self):
        import stories
        a = stories.wording_notes()
        b = stories.wording_notes()
        self.assertEqual({k: v[1] for k, v in a.items()}, {k: v[1] for k, v in b.items()})
        self.assertEqual(len(a), len(stories.story_files()))


if __name__ == "__main__":
    unittest.main()
