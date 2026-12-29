"""日本の学校の教室の名簿（data/jp_rooms.csv）。raijyo さん 2026-12-29「ソウルやファンクにももクロがいるのは絶対おかしい」"""
import csv
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build  # noqa: E402


class JpRooms(unittest.TestCase):
    def test_list_is_valid(self):
        lines = [ln for ln in (ROOT / "data" / "jp_rooms.csv").read_text(encoding="utf-8").splitlines()
                 if ln.strip() and not ln.startswith("#")]
        rows = list(csv.DictReader(lines))
        seen = {}
        for r in rows:
            rooms = r["rooms"].split(";")
            self.assertTrue(set(rooms) <= set(build.ROOM_ORDER), r)
            self.assertEqual(len(rooms), len(set(rooms)), r)
            self.assertFalse(r.get(None), r)
            for n in r["name"].split("|"):
                self.assertNotIn(build.norm(n), {k for k, v in seen.items() if v != r["name"]}, n)
                seen[build.norm(n)] = r["name"]
        # どの教室も、開くのに足りる人数（12人）がいる
        for room in build.ROOM_ORDER:
            self.assertGreaterEqual(sum(room in r["rooms"].split(";") for r in rows), 30, room)

    def test_rooms(self):
        t = build.jp_room_table()
        self.assertNotIn("soul", t[build.norm("ももいろクローバーZ")])
        nodes = [{"jp": 1, "name": "x", "rooms": ["pop", "rock", "soul", "electronic"]},
                 {"jp": 1, "name": "y", "rooms": ["jazz", "soul", "pop"]},
                 {"jp": 1, "name": "z", "rooms": ["pop"], "_jprooms": ["blues"], "guessRoom": 1},
                 {"name": "Prince", "rooms": ["pop", "soul", "rock"]}]
        build.set_jp_rooms(nodes, t)
        self.assertEqual([n["rooms"] for n in nodes],
                         [["pop", "rock"], ["jazz", "pop"], ["blues"], ["pop", "soul", "rock"]])
        self.assertNotIn("guessRoom", nodes[2])


if __name__ == "__main__":
    unittest.main()
