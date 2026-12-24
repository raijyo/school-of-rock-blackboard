"""scripts/quotes.py の確かめる仕組みの確認（指示書 039）。  python -m unittest tests/test_quotes.py"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import quotes  # noqa: E402


class QuotesCheck(unittest.TestCase):
    def setUp(self):
        self.q = json.loads(quotes.QUOTES.read_text(encoding="utf-8"))
        self.nodes = quotes.load_nodes()

    def test_current_data_passes(self):
        errs, _ = quotes.check(self.q, self.nodes)
        self.assertEqual(errs, [])

    def test_empty_field(self):
        q = [dict(x) for x in self.q]
        q[0]["where"] = ""
        self.assertTrue(any("where" in e for e in quotes.check(q, self.nodes)[0]))

    def test_too_long_and_duplicate(self):
        q = [dict(x) for x in self.q]
        q[1]["text"] = "a" * 201
        q[2]["text"] = q[3]["text"]
        errs = quotes.check(q, self.nodes)[0]
        self.assertTrue(any("201 字" in e for e in errs))
        self.assertTrue(any("同じ言葉" in e for e in errs))

    def test_four_per_person_and_url(self):
        q = [dict(x) for x in self.q]
        base = q[0]
        extra = [dict(base, text=f"extra {i}", ja=f"追加 {i}") for i in range(3)]
        errs = quotes.check(q + extra, self.nodes)[0]
        self.assertTrue(any("1人 3 つまで" in e for e in errs))
        self.assertTrue(any("2 つまで" in e for e in errs))

    def test_unknown_id(self):
        q = [dict(x) for x in self.q]
        q[0]["id"] = "no-such-id"
        self.assertTrue(any("graph.json にいません" in e for e in quotes.check(q, self.nodes)[0]))


if __name__ == "__main__":
    unittest.main()
