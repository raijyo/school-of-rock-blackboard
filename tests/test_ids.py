"""人の ID を変えない仕組みと、音楽室に名手を全員出す仕組みの確認（指示書 037）。

  python -m unittest tests/test_ids.py

ネットワークは使わない（Wikidata の答えは、試しのデータに差し替える）。
"""
import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build  # noqa: E402
import collect  # noqa: E402
import ids  # noqa: E402


def mb(n):
    return f"{n:08x}-0000-4000-8000-000000000000"


A, B, C = mb(0xA), mb(0xB), mb(0xC)  # A < B < C（文字の順）


# ---------------------------------------------------------------- 決め方の順番
class Chooser(unittest.TestCase):
    def test_smallest_when_nothing_known(self):
        self.assertEqual(ids.IdBook().choose("Q1", [C, A, B]), A)
        self.assertEqual(ids.IdBook().choose("Q1", f"{B} {C} {A}"), A, "GROUP_CONCAT の空白区切りも読む")
        self.assertIsNone(ids.IdBook().choose("Q1", []))

    def test_used_in_other_data(self):
        self.assertEqual(ids.IdBook(used={C}).choose("Q1", [A, C]), C)
        self.assertEqual(ids.IdBook(used={B, C}).choose("Q1", [A, B, C]), B, "2つ以上使っていれば、その中で小さいほう")

    def test_previous_beats_used(self):
        book = ids.IdBook(previous={"Q1": [C]}, used={B})
        self.assertEqual(book.choose("Q1", [A, B, C]), C)
        self.assertEqual(book.choose("Q2", [A, B, C]), B, "前の回は人（QID）ごと")

    def test_previous_not_in_wikidata_any_more(self):
        # 前の ID が Wikidata から消えたときは、今の ID から選び、前の ID は別名に残す
        book = ids.IdBook(previous={"Q1": [C]})
        self.assertEqual(book.choose("Q1", [A, B]), A)
        self.assertEqual(book.alt("Q1", [A, B], A), [B, C])

    def test_pin_beats_previous(self):
        # すでに変わってしまった人: 前の回は B だったが、いちばん前の回の A に戻す（A は前の別名）
        book = ids.IdBook(pins={"Q1": A}, previous={"Q1": [B]}, previous_alt={"Q1": {A}})
        self.assertEqual(book.choose("Q1", [B, C]), A)
        self.assertEqual(book.alt("Q1", [B, C], A), [B, C])

    def test_pin_unknown_id_is_ignored(self):
        # 書いた ID がその人の ID のどれでもないとき（打ち間違いなど）は使わない
        book = ids.IdBook(pins={"Q1": C}, previous={"Q1": [B]})
        self.assertEqual(book.choose("Q1", [A, B]), B)

    def test_order_does_not_matter(self):
        book = ids.IdBook(used={B})
        self.assertEqual(book.choose("Q1", [A, B, C]), book.choose("Q1", [C, B, A]))

    def test_load_book(self):
        with tempfile.TemporaryDirectory() as d:
            t = Path(d)
            (t / "docs" / "data" / "lessons").mkdir(parents=True)
            (t / "data" / "raw").mkdir(parents=True)
            (t / "docs" / "data" / "graph.json").write_text(json.dumps(
                {"nodes": [{"id": B, "qid": "Q1", "alt": [A]}, {"id": "Q9", "qid": "Q9"}]}), encoding="utf-8")
            (t / "data" / "raw" / "wikidata.json").write_text(json.dumps({"artists": {"Q2": {"mb": C}}}), encoding="utf-8")
            (t / "data" / "raw" / "mb_releases.json").write_text(json.dumps({"first": {mb(0xD): 1990}}), encoding="utf-8")
            (t / "docs" / "data" / "lessons" / "x.json").write_text(json.dumps({"id": mb(0xE)}), encoding="utf-8")
            (t / "data" / "id_pins.csv").write_text("# 説明の行\nqid,mbid,name\nQ1,%s,試し\n" % A, encoding="utf-8")
            book = ids.load_book(t)
        self.assertEqual(book.pins, {"Q1": A})
        self.assertEqual(book.previous, {"Q1": [B], "Q2": [C]}, "QID だけの人（MusicBrainz の ID がない）は入れない")
        self.assertEqual(book.previous_alt["Q1"], {A})
        self.assertEqual(book.used, {mb(0xD), mb(0xE)}, "graph.json と wikidata.json は「ほかのデータ」に数えない")

    def test_repo_pins_file(self):
        # data/id_pins.csv の7人（2026-12-24 に ID が変わっていた人）
        pins = ids.read_pins(Path(__file__).resolve().parent.parent / "data" / "id_pins.csv")
        self.assertEqual(len(pins), 7)
        self.assertEqual(pins["Q223161"], "e7d734a2-3909-4e1c-97a0-87ef04acd4c2")  # Aphex Twin
        for q, m in pins.items():
            self.assertRegex(q, r"^Q\d+$")
            self.assertRegex(m, ids.UUID.pattern)


# ---------------------------------------------------------------- 集めて作り直す流れ（collect.py → build.py）
class TempRepo(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        t = Path(self.tmp.name)
        for p in ("data/raw", "data/external", "docs/data"):
            (t / p).mkdir(parents=True)
        self.t = t
        self.patches = [mock.patch.object(collect, "RAW", t / "data" / "raw"), mock.patch.object(collect, "ROOT", t),
                        mock.patch.object(build, "RAW", t / "data" / "raw"), mock.patch.object(build, "ROOT", t),
                        mock.patch.object(build, "EXTERNAL", t / "data" / "external"),
                        mock.patch.object(build, "OUT", t / "docs" / "data" / "graph.json"),
                        mock.patch.object(collect, "log", lambda *a: None), mock.patch.object(build, "log", lambda *a: None),
                        mock.patch.object(collect.time, "sleep", lambda *a: None)]
        for p in self.patches:
            p.start()
        collect._BOOK.clear()

    def tearDown(self):
        for p in self.patches:
            p.stop()
        collect._BOOK.clear()
        self.tmp.cleanup()

    def write(self, rel, obj):
        p = self.t / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(obj if isinstance(obj, str) else json.dumps(obj), encoding="utf-8")

    def build(self):
        with mock.patch.object(sys, "argv", ["build.py"]), mock.patch("builtins.print"):
            build.main()
        return json.loads((self.t / "docs" / "data" / "graph.json").read_text(encoding="utf-8"))


def detail_rows(q, mbids, en):
    """wikidata_details の問い合わせの答え（MusicBrainz の ID の数だけ行がある）"""
    base = {"a": {"value": f"http://www.wikidata.org/entity/{q}"}, "en": {"value": en}, "sl": {"value": "30"},
            "genreLabel": {"value": "rock music"}, "start": {"value": "1990-01-01T00:00:00Z"}}
    return [dict(base, mb={"value": m}) for m in mbids]


class StableIds(TempRepo):
    """ID が2つある人（Q1）と、ID が1つの人（Q2）。Q2 が Q1 の影響を受けた"""

    def collect_once(self, order):
        """1回分の毎週の更新（Wikidata の詳細を集めて wikidata.json に保存）→ 黒板のデータを作る。
        Wikidata の答えの行の順番は order のとおり"""
        collect._BOOK.clear()  # 毎回、新しく動かしたのと同じ（前の回のファイルを読み直す）
        rows = detail_rows("Q1", order, "Two Ids") + detail_rows("Q2", [C], "One Id")
        with mock.patch.object(collect, "sparql", lambda q: rows):
            det = collect.wikidata_details(["Q1", "Q2"])
        for d in det.values():
            d["core"] = True
        collect.save("wikidata.json", {"artists": det, "influences": [{"from": "Q1", "to": "Q2"}]})
        g = self.build()
        return {n["qid"]: n for n in g["nodes"]}

    def test_swapped_order_keeps_id(self):
        first = self.collect_once([B, A])
        self.assertEqual(first["Q1"]["id"], A, "初めては、いちばん小さい ID")
        self.assertEqual(first["Q1"]["alt"], [B], "使わなかった ID は別名に残す")
        self.assertNotIn("alt", first["Q2"])
        second = self.collect_once([A, B])
        self.assertEqual(second["Q1"]["id"], first["Q1"]["id"], "返る順番を入れ替えても ID が変わらない")
        self.assertEqual(second["Q1"]["alt"], [B])

    def test_previous_id_kept_even_if_larger(self):
        # 前の回の graph.json で B を使っていたら、A より大きくても B のまま
        self.write("docs/data/graph.json", {"nodes": [{"id": B, "qid": "Q1"}]})
        for order in ([A, B], [B, A]):
            self.assertEqual(self.collect_once(order)["Q1"]["id"], B)

    def test_used_in_other_data(self):
        # 前の回がなくても、特別授業など、ほかのデータで使っている ID を選ぶ
        self.write("docs/data/lessons/x.json", {"id": B})
        self.assertEqual(self.collect_once([A, B])["Q1"]["id"], B)

    def test_pin_restores_old_id(self):
        # 前の回で B に変わってしまった人を、id_pins.csv で元の A に戻す。B は別名に残り、前の URL や ♥ が開く
        self.write("docs/data/graph.json", {"nodes": [{"id": B, "qid": "Q1", "alt": [A]}]})
        self.write("data/id_pins.csv", f"qid,mbid,name\nQ1,{A},Two Ids\n")
        got = self.collect_once([B, A])["Q1"]
        self.assertEqual(got["id"], A)
        self.assertEqual(got["alt"], [B])
        self.assertEqual(self.collect_once([A, B])["Q1"]["id"], A, "戻したあとも変わらない")

    def test_candidate_queries_use_chooser(self):
        # 候補の問い合わせ（前は SAMPLE）も、GROUP_CONCAT の全部から同じ決め方で選ぶ
        self.write("docs/data/graph.json", {"nodes": [{"id": C, "qid": "Q1"}]})
        row = {"a": {"value": "http://www.wikidata.org/entity/Q1"}, "mb": {"value": f"{A} {C} {B}"}, "links": {"value": "40"}}
        with mock.patch.object(collect, "sparql", lambda q: [row]):
            self.assertEqual(collect.wikidata_candidates(15, 10)["Q1"]["mbid"], C)
            self.assertEqual(collect.wikidata_mb_by_qids(["Q1"])["Q1"]["mbid"], C)
            self.assertEqual(collect.wikidata_by_qids(["Q1"])["Q1"], {"mbid": C, "sitelinks": 40, "request": True})

    def test_group_and_influence_ids_do_not_depend_on_order(self):
        rows = [{"a": {"value": "http://www.wikidata.org/entity/Q5"}, "g": {"value": "http://www.wikidata.org/entity/Q6"},
                 "gmb": {"value": m}} for m in (C, A)]
        with mock.patch.object(collect, "sparql", lambda q: rows):
            g1 = collect.wikidata_member_groups(["Q5"])[1]
        with mock.patch.object(collect, "sparql", lambda q: rows[::-1]):
            g2 = collect.wikidata_member_groups(["Q5"])[1]
        self.assertEqual(g1, {"Q6": A})
        self.assertEqual(g1, g2)


# ---------------------------------------------------------------- 音楽室の名手（線がなくても出す）
PLAYERS = "artist,instrument,qid,source_url,note\n" \
          "Lonely Player,bass,Q30,https://example.org/,線のない名手\n" \
          "Member Player,drums,Q40,https://example.org/,学校ではバンドのメンバーとしてだけ出る\n" \
          "Nobody Known,guitar,,https://example.org/,Wikidata で見つからない\n"


class Players(TempRepo):
    def setUp(self):
        super().setUp()
        art = lambda q, m, en, genres, start, **k: {"qid": q, "mb": m, "en": en, "genres": genres, "start": start,
                                                    "sl": 40, "sitelinks": 40, "core": True, **k}
        self.wd = {"artists": {
            # 学校の人（影響の線でつながる）
            "Q10": art("Q10", mb(0x10), "School Band", ["rock music"], 1965),
            "Q11": art("Q11", mb(0x11), "Other Band", ["rock music"], 1975),
            # 線のない名手（ジャンルも教室に当たらない）
            "Q30": art("Q30", mb(0x30), "Lonely Player", ["bossa nova"], None, human=True, birth=1937,
                       player=True, player_only=True, music_only=True),
            # 学校では2つのバンドのメンバーとしてだけ出る名手（Wikidata の情報は音楽室のためだけに集めた）
            "Q40": art("Q40", mb(0x40), "Member Player", ["rock music"], None, human=True, birth=1950,
                       player=True, player_only=True, music_only=True),
        }, "influences": [{"from": "Q10", "to": "Q11"}]}
        self.members = {"members": {mb(0x10): [{"mbid": mb(0x40), "name": "Member Player"}],
                                    mb(0x11): [{"mbid": mb(0x40), "name": "Member Player"}]}}

    def run_build(self, with_players=True):
        wd = json.loads(json.dumps(self.wd))
        if not with_players:
            for q in ("Q30", "Q40"):
                wd["artists"].pop(q)
        self.write("data/raw/wikidata.json", wd)
        self.write("data/raw/musicbrainz.json", self.members)
        self.write("data/canon_players.csv", PLAYERS)
        return self.build()

    def test_players_without_edges_only_in_music_room(self):
        base = self.run_build(with_players=False)
        g = self.run_build()
        nodes = {n.get("qid") or n["id"]: n for n in g["nodes"]}
        lonely = nodes["Q30"]
        self.assertEqual(lonely["inst"], ["bass"])
        self.assertEqual(lonely.get("music_only"), 1, "学校には出さない")
        self.assertEqual(lonely["since"], 1957, "線がなくても年の位置に置く（今の決め方: 生年+20）")
        school = [n for n in g["nodes"] if not n.get("music_only")]
        self.assertNotIn("Q30", {n.get("qid") for n in school})
        self.assertEqual(g["rooms"], base["rooms"], "学校の教室の人数は変わらない")
        ids_ = [n["id"] for n in g["nodes"]]
        school_edges = [r for r in g["edges"] if not (len(r) > 6 and r[6].get("music_only"))]
        base_ids = [n["id"] for n in base["nodes"]]
        self.assertEqual(sorted((ids_[r[0]], ids_[r[1]], r[2]) for r in school_edges),
                         sorted((base_ids[r[0]], base_ids[r[1]], r[2]) for r in base["edges"]), "学校のつながりは変わらない")

    def test_auto_guitarists(self):
        """Wikidata から自動で足したギタリスト: 学校の人には楽器だけ付き、新しい人は音楽室だけに出る"""
        arts = self.wd["artists"]
        arts["Q11"].update(player=True, auto_inst=["guitar"])
        arts["Q50"] = {**arts["Q30"], "qid": "Q50", "mb": mb(0x50), "en": "Auto Guitarist", "auto_inst": ["guitar"]}
        arts["Q40"]["auto_inst"] = ["guitar"]
        nodes = {n.get("qid") or n["id"]: n for n in self.run_build()["nodes"]}
        self.assertEqual((nodes["Q11"]["inst"], nodes["Q11"].get("inst_auto"), nodes["Q11"].get("music_only")), (["guitar"], 1, None))
        self.assertEqual((nodes["Q50"]["inst"], nodes["Q50"].get("inst_auto"), nodes["Q50"].get("music_only")), (["guitar"], 1, 1))
        member = nodes[mb(0x40)]
        self.assertEqual((member["inst"], member.get("inst_auto")), (["guitar", "drums"], None), "一覧にいる人には自動の印を付けない")
        self.write("data/guitar_skip.csv", "qid,name,reason\nQ11,Other Band,試し\n")
        nodes = {n.get("qid") or n["id"]: n for n in self.run_build()["nodes"]}
        self.assertNotIn("inst", nodes["Q11"], "外した人は学校に残り、ギタリストにはならない")

    def test_pick_guitarists(self):
        c = lambda n: {"mbid": "x", "sitelinks": n}
        cands = {"Q1": c(90), "Q2": c(80), "Q3": c(70), "Q4": c(60), "Q5": c(50), "Q6": c(40)}
        descs = {"Q1": {"en": "American singer-songwriter"}, "Q2": {"en": "English rock guitarist"}, "Q3": {"en": "American bass guitarist"},
                 "Q4": {"ja": "日本のギタリスト"}, "Q5": {"en": "Guitarist"}, "Q6": {"en": "jazz guitar player"}}
        self.assertEqual(list(collect.pick_guitarists(cands, descs, set(), 2)), ["Q2", "Q4"])
        self.assertEqual(list(collect.pick_guitarists(cands, descs, {"Q6", "Q1"}, 2)), ["Q2", "Q4", "Q6"], "前の回の人は残す")

    def test_member_player_gets_music_year(self):
        g = self.run_build()
        m = next(n for n in g["nodes"] if n["id"] == mb(0x40))
        self.assertFalse(m.get("music_only"), "学校にはバンドのメンバーとして前からいる")
        self.assertNotIn("since", m, "学校で使う欄は変えない")
        self.assertEqual(m["music"]["since"], 1970, "音楽室の年表に置く年は music に入れる")
        self.assertEqual(m["music"]["qid"], "Q40")
        self.assertEqual(m["inst"], ["drums"], "qid 欄で結び付ける")

    def test_players_check_reasons(self):
        self.run_build()
        text = (self.t / "data" / "players_check.md").read_text(encoding="utf-8")
        self.assertIn("音楽室の年表に出る名手: 2 / 3人", text)
        self.assertIn("- Nobody Known: Wikidata で、この名前", text)


# ---------------------------------------------------------------- リポジトリのデータ
class RepoData(unittest.TestCase):
    def test_canon_players_qid_column(self):
        p = Path(__file__).resolve().parent.parent / "data" / "canon_players.csv"
        with p.open(encoding="utf-8") as f:
            rows = list(csv.DictReader(f))
        self.assertIn("qid", rows[0])
        by_qid = {}
        for r in rows:
            if r["qid"]:
                self.assertRegex(r["qid"], r"^Q\d+$")
                by_qid.setdefault(r["qid"], set()).add(r["artist"])
        self.assertEqual([q for q, names in by_qid.items() if len(names) > 1], [], "別の名前の人に同じ QID を書かない")


if __name__ == "__main__":
    unittest.main()
