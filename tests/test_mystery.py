"""scripts/mystery.py の確かめる仕組みの確認（指示書 042）。  python -m unittest tests/test_mystery.py"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import mystery  # noqa: E402


class MysteryCheck(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(mystery.MYSTERY.read_text(encoding="utf-8"))
        self.g = json.loads(mystery.GRAPH.read_text(encoding="utf-8"))

    def test_current_data_passes(self):
        self.assertEqual(mystery.check(self.d, self.g), [])

    def test_wrong_year(self):
        d = copy.deepcopy(self.d)
        d["puzzles"]["lock"]["answer"] = "1899"
        self.assertTrue(any("引き出し" in e for e in mystery.check(d, self.g)))

    def test_frames_two_orders(self):
        # 線を1本足して、並べ方が2通りになったら止まる
        g = copy.deepcopy(self.g)
        ids = [n["id"] for n in g["nodes"]]
        o = self.d["puzzles"]["frames"]["order"]
        k = g["edge_types"].index("influence")
        for a, b in [(o[1], o[0]), (o[0], o[2]), (o[2], o[1])]:
            g["edges"].append([ids.index(a), ids.index(b), k, 0.5, [], 0])
        self.assertTrue(any("通りあります" in e for e in mystery.check(self.d, g)))

    def test_two_common_influencers(self):
        g = copy.deepcopy(self.g)
        ids = [n["id"] for n in g["nodes"]]
        k = g["edge_types"].index("influence")
        other = self.d["puzzles"]["lock"]["person"]
        for t in self.d["puzzles"]["name"]["three"]:
            g["edges"].append([ids.index(other), ids.index(t), k, 0.5, [], 0])
        self.assertTrue(any("共通する人" in e for e in mystery.check(self.d, g)))

    def test_long_doc(self):
        d = copy.deepcopy(self.d)
        d["docs"]["diary1"]["text"] = "あ" * 101
        self.assertTrue(any("101 字" in e for e in mystery.check(d, self.g)))


if __name__ == "__main__":
    unittest.main()
