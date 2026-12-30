"""指示書 077: graph.json から最初の表示に使わない項目を graph_more.json に分けても、読む側（ids.read_graph）で元に戻ること"""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import ids  # noqa: E402

GRAPH = ROOT / "docs" / "data" / "graph.json"


def full_graph():
    """今の graph.json（分けてあれば足した形）"""
    return ids.read_graph(GRAPH)


class GraphMore(unittest.TestCase):
    def write(self, d, g, more):
        (d / "graph.json").write_text(json.dumps(g, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        (d / "graph_more.json").write_text(json.dumps(more, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def test_split_and_read_back(self):
        orig = full_graph()
        out = copy.deepcopy(orig)
        more = ids.split_more(out)
        # 分けた側には、アルバムの2枚目から・wiki・ジャンルが残っていない
        self.assertTrue(all("wiki" not in n and "genres" not in n for n in out["nodes"]))
        # アルバムは、題のある最初の1枚まで（黒板の名前の下に出す1枚）
        for a, b in zip(orig["nodes"], out["nodes"]):
            al = b.get("albums") or []
            self.assertTrue(len(al) <= 1 or not any(x.get("t") for x in al[:-1]))
            self.assertEqual(next((x for x in a.get("albums") or [] if x.get("t")), None), next((x for x in al if x.get("t")), None))
        self.assertEqual(out["more"]["v"], more["v"])
        small = len(json.dumps(out, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        big = len(json.dumps(orig, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
        self.assertGreater(big - small, 600_000, "最初に読む量が 0.6MB 以上減る")
        with tempfile.TemporaryDirectory() as t:
            self.write(Path(t), out, more)
            back = ids.read_graph(Path(t) / "graph.json")
        self.assertNotIn("more", back)
        self.assertEqual(back["nodes"], orig["nodes"])

    def test_other_version_is_not_mixed(self):
        out = copy.deepcopy(full_graph())
        more = ids.split_more(out)
        more["v"] = "0" * 12  # 別の回の graph_more.json
        with tempfile.TemporaryDirectory() as t:
            self.write(Path(t), out, more)
            back = ids.read_graph(Path(t) / "graph.json")
        self.assertTrue(all("wiki" not in n for n in back["nodes"]), "版がちがうときは足さない")

    def test_missing_more_file(self):
        out = copy.deepcopy(full_graph())
        ids.split_more(out)
        with tempfile.TemporaryDirectory() as t:
            (Path(t) / "graph.json").write_text(json.dumps(out, ensure_ascii=False), encoding="utf-8")
            back = ids.read_graph(Path(t) / "graph.json")
        self.assertEqual(len(back["nodes"]), len(out["nodes"]), "graph_more.json がなくても読める")


if __name__ == "__main__":
    unittest.main()
