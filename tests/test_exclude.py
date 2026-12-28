"""data/exclude.txt の比べ方: 名前でも QID でも外せる。QID で書けば、同じ名前の別人は外れない"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build  # noqa: E402


class Exclude(unittest.TestCase):
    def test_by_qid_or_name(self):
        ex = {build.norm("Q4109"), build.norm("Johnny Depp")}
        self.assertTrue(build.excluded({"en": "Chris Rock"}, "Q4109", ex))
        self.assertFalse(build.excluded({"en": "Chris Rock"}, "Q999", ex), "同じ名前の別人は外れない")
        self.assertTrue(build.excluded({"en": "Johnny Depp"}, "Q1", ex))

    def test_listed_people(self):
        ex = build.load_exclude()
        for q in ("Q43874", "Q4109", "Q40321", "Q294912", "Q460876", "Q35851", "Q73035"):
            self.assertIn(build.norm(q), ex)


if __name__ == "__main__":
    unittest.main()
