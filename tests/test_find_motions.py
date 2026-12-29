"""指示書 072: 見つけたときの動きが、どのアイテムにも割り当ててあるか（8種類以上）"""
import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"


def ids(name):
    d = json.loads((DATA / name).read_text(encoding="utf-8"))
    it = d["items"]
    return [x["id"] for x in it] if isinstance(it, list) else list(it)


class Motions(unittest.TestCase):
    def setUp(self):
        self.m = json.loads((DATA / "find_motions.json").read_text(encoding="utf-8"))["motions"]
        self.js = (ROOT / "docs" / "find.js").read_text(encoding="utf-8")

    def test_every_item_has_one_motion(self):
        seen = {}
        for mo, lst in self.m.items():
            for i in lst:
                self.assertNotIn(i, seen, f"{i} が2つの動きにある")
                seen[i] = mo
        for f in ["trivia.json", "mystery.json", "mystery2.json"]:
            for i in ids(f):
                self.assertIn(i, seen, f"{f} の {i} に動きがない")

    def test_eight_kinds_and_defined(self):
        self.assertGreaterEqual(len([k for k, v in self.m.items() if v]), 8)
        for k in self.m:
            self.assertRegex(self.js, rf"\n\s+{re.escape(k)}: \[", f"find.js に動き {k} の形がない")


if __name__ == "__main__":
    unittest.main()
