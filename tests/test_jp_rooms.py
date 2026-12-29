"""日本の学校の教室の名簿（data/jp_rooms.csv）。raijyo さん 2026-12-29「ソウルやファンクにももクロがいるのは絶対おかしい」"""
import csv
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build  # noqa: E402
import collect  # noqa: E402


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

    def test_wikidata_lookup(self):
        """名前で探し、日本の音楽の人だけを残す。同じ名前の医師や海外の人は拾わない"""
        def hit(a, name, sl):
            return {"a": {"value": f"http://x/{a}"}, "name": {"value": name}, "links": {"value": str(sl)}, "mb": {"value": f"mb-{a}"}}

        def fake(q, retries=4):
            if "rdfs:label" in q:
                return [hit("Q1", "永井隆", 30), hit("Q2", "永井隆", 3), hit("Q3", "ICE", 50)]
            if "altLabel" in q:
                return [hit("Q4", "ICE", 2), hit("Q9", "永井隆", 90)]
            ids = {"wd:Q17 .": ["Q1", "Q2", "Q4", "Q9"], "P136": ["Q2", "Q3", "Q4", "Q9"]}
            return [{"a": {"value": f"http://x/{a}"}} for k, v in ids.items() if k in q for a in v]
        rows = [{"names": ["永井隆"], "rooms": ["blues"], "qid": ""}, {"names": ["ICE"], "rooms": ["soul"], "qid": ""},
                {"names": ["だれか"], "rooms": ["soul"], "qid": ""}]
        with tempfile.TemporaryDirectory() as d, mock.patch.object(collect, "sparql", fake), \
                mock.patch.object(collect.time, "sleep"), mock.patch.object(collect, "pick_mb", lambda q, v: v), \
                mock.patch.object(collect, "ROOT", Path(d)):
            (Path(d) / "data").mkdir()
            got = collect.wikidata_jp_list(rows)
            miss = (Path(d) / "data" / "jp_rooms_check.md").read_text(encoding="utf-8")
        self.assertEqual({q: c["jp_row"] for q, c in got.items()}, {"Q2": "永井隆", "Q4": "ICE"})
        self.assertIn("- だれか", miss)
        self.assertNotIn("- ICE", miss)

    def test_country_not_written(self):
        """国の欄が空のバンドと、海外の国籍の日本の人は、日本語の記事があるときだけ選ぶ。海外のバンドは拾わない"""
        def hit(a, name):
            return {"a": {"value": f"http://x/{a}"}, "name": {"value": name}, "links": {"value": "5"}, "mb": {"value": f"mb-{a}"}}

        def fake(q, retries=4):
            if "rdfs:label" in q:
                return [hit("Q1", "KEMURI"), hit("Q2", "フジコ・ヘミング"), hit("Q3", "PRISM"), hit("Q4", "雷")]
            if "altLabel" in q:
                return []
            ids = {"wd:Q17 .": [], "P136": ["Q1", "Q2", "Q3", "Q4"], "P740 ?x": ["Q2", "Q3"], "ja.wikipedia": ["Q1", "Q2", "Q3"]}
            return [{"a": {"value": f"http://x/{a}"}} for k, v in ids.items() if k in q for a in v]
        rows = [{"names": [n], "rooms": ["rock"], "qid": ""} for n in ("KEMURI", "フジコ・ヘミング", "PRISM", "雷")]
        with tempfile.TemporaryDirectory() as d, mock.patch.object(collect, "sparql", fake), \
                mock.patch.object(collect.time, "sleep"), mock.patch.object(collect, "pick_mb", lambda q, v: v), \
                mock.patch.object(collect, "ROOT", Path(d)):
            (Path(d) / "data").mkdir()
            got = collect.wikidata_jp_list(rows)
            check = (Path(d) / "data" / "jp_rooms_check.md").read_text(encoding="utf-8")
        self.assertEqual(set(got), {"Q1", "Q2"})
        self.assertIn("* KEMURI Q1（国の欄が空）", check)

    def test_names_split_by_url_length(self):
        # 日本語の名前を60ずつ聞くと、URL が長すぎて断られた（414）。長さでも分け、全員を1回ずつ聞く
        import urllib.parse
        names = sorted({n for r in collect.jp_room_rows() for n in r["names"]})
        parts = list(collect.name_chunks(names))
        self.assertEqual([n for p in parts for n in p], names)
        for p in parts:
            self.assertLessEqual(len(p), 60)
            self.assertLessEqual(len(urllib.parse.quote(" ".join(map(collect.name_lits, p)))), 5000)


if __name__ == "__main__":
    unittest.main()
