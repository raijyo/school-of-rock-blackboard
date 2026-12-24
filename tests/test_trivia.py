"""scripts/trivia.py の確かめる仕組みの確認（指示書 041）。  python -m unittest tests/test_trivia.py"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import trivia  # noqa: E402


class TriviaCheck(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(trivia.TRIVIA.read_text(encoding="utf-8"))
        self.nodes = json.loads(trivia.GRAPH.read_text(encoding="utf-8"))["nodes"]
        self.src = trivia.SCHOOL.read_text(encoding="utf-8")

    def errs(self, d):
        return trivia.check(d, self.nodes, self.src)

    def test_current_data_passes(self):
        self.assertEqual(self.errs(self.d), [])

    def test_empty_field_and_body_length(self):
        d = copy.deepcopy(self.d)
        d["trivia"][0]["url"] = ""
        d["trivia"][1]["body"] = "短い"
        e = self.errs(d)
        self.assertTrue(any("「url」が空" in x for x in e))
        self.assertTrue(any("本文が 2 字" in x for x in e))

    def test_unknown_person_and_spot(self):
        d = copy.deepcopy(self.d)
        d["trivia"][0]["id"] = "no-such-id"
        d["items"][0]["spot"] = "no-such-spot"
        e = self.errs(d)
        self.assertTrue(any("graph.json にいません" in x for x in e))
        self.assertTrue(any("no-such-spot がありません" in x for x in e))

    def test_four_per_person(self):
        d = copy.deepcopy(self.d)
        base = d["trivia"][0]
        d["trivia"] += [dict(base, tid=f"x{i}", body=base["body"] + "。" * (i + 1)) for i in range(3)]
        self.assertTrue(any("同じ人は 3 つまで" in x for x in self.errs(d)))

    def test_target_needs_three(self):
        d = copy.deepcopy(self.d)
        tg = d["targets"][0]["id"]
        d["trivia"] = [t for t in d["trivia"] if t["target"] != tg]
        self.assertTrue(any("3 個以上" in x for x in self.errs(d)))


if __name__ == "__main__":
    unittest.main()
