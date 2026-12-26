"""壊れた名前を防ぐ仕組みと、教室分けの残りの確認（指示書 026）。

  python -m unittest tests/test_names.py

ネットワークは使わない（MusicBrainz の答えは、試しのデータに差し替える）。
"""
import csv
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build  # noqa: E402
import collect  # noqa: E402

TELEMANN_BROKEN = "Georiiijiivynr7hcg Philipp Teleiinn"  # 指示書 001 の作業中に、実際に出ていた名前
TELEMANN = "Georg Philipp Telemann"


def others(enwiki=None, musicbrainz=None, previous=None):
    return {"enwiki": enwiki, "musicbrainz": musicbrainz, "previous": previous}


# ---------------------------------------------------------------- 名前の比べ方
class CheckName(unittest.TestCase):
    def test_broken_name_is_restored(self):
        name, rec = build.check_name(TELEMANN_BROKEN, others(TELEMANN, TELEMANN, TELEMANN))
        self.assertEqual(name, TELEMANN)
        self.assertTrue(rec["replaced"])
        self.assertEqual(rec["by"], ["enwiki", "previous", "musicbrainz"])

    def test_broken_name_restored_even_if_previous_was_broken(self):
        # 前の回にも壊れた名前が出ていたとき: 前の回は Wikidata の味方に数えない。記事名と MusicBrainz で戻す
        name, rec = build.check_name(TELEMANN_BROKEN, others(TELEMANN, TELEMANN, TELEMANN_BROKEN))
        self.assertEqual(name, TELEMANN)
        self.assertEqual(rec["by"], ["enwiki", "musicbrainz"])

    def test_names_without_broken_form_are_kept(self):
        # 別の名前2つがそろって違っても、Wikidata の名前に壊れた形がなければ置き換えない（数字と単語、略し方、名字の有無）
        for wd, other in [("30 Seconds to Mars", "Thirty Seconds to Mars"), ("Machine Gun Kelly", "MGK"), ("Andrea Koevska", "Andrea")]:
            name, rec = build.check_name(wd, {"enwiki": other, "musicbrainz": other})
            self.assertEqual(name, wd)
            self.assertFalse(rec["replaced"])

    def test_two_sources_are_needed(self):
        # 記事名だけが違うときは、Wikidata のまま（記録もしない）
        self.assertEqual(build.check_name(TELEMANN_BROKEN, others(TELEMANN)), (TELEMANN_BROKEN, None))
        self.assertEqual(build.check_name(TELEMANN_BROKEN, others(TELEMANN, None, TELEMANN_BROKEN)),
                         (TELEMANN_BROKEN, None))

    def test_rename_in_musicbrainz_is_not_reverted(self):
        # 正しい改名（Kanye West → Ye）: MusicBrainz が Wikidata と同じなら、記事名と前の回がそろっていても戻さない
        name, rec = build.check_name("Ye", others("Kanye West", "Ye", "Kanye West"))
        self.assertEqual(name, "Ye")
        self.assertFalse(rec["replaced"])
        self.assertIn("MusicBrainz が Wikidata と同じ", rec["why"])

    def test_rename_with_moved_article_is_not_reverted(self):
        # 正しい改名（Snoop Dogg → Snoop Lion）で、記事も移ったとき: MusicBrainz と前の回が古い名前でも戻さない
        name, rec = build.check_name("Snoop Lion", others("Snoop Lion", "Snoop Dogg", "Snoop Dogg"))
        self.assertEqual(name, "Snoop Lion")
        self.assertFalse(rec["replaced"])
        self.assertIn("英語版ウィキペディアの記事名 が Wikidata と同じ", rec["why"])

    def test_split_sources_keep_wikidata(self):
        self.assertEqual(build.check_name("Alpha", others("Beta Band", "Gamma Group", "Delta Crew")), ("Alpha", None))

    def test_tie_keeps_wikidata(self):
        # 別の名前が2つと2つに割れることはないが（3つしかない）、同じ数に割れたら Wikidata のまま
        with mock.patch.object(build, "NAME_PREFER", ["enwiki", "previous", "musicbrainz", "x"]), \
                mock.patch.dict(build.NAME_SOURCES, {"x": "試し"}):
            name, rec = build.check_name("Alpha", {"enwiki": "Beta Band", "previous": "Beta Band",
                                                   "musicbrainz": "Gamma Group", "x": "Gamma Group"})
        self.assertEqual(name, "Alpha")
        self.assertEqual(rec["why"], "別の名前どうしが割れている")

    def test_notation_differences_do_not_count(self):
        # 大文字小文字・記号・先頭の The・アクセント・& と and の違いは「大きく違う」に数えない
        for wd, a, b in [("The Beatles", "Beatles", "BEATLES"), ("Björk", "Bjork", "BJÖRK"),
                         ("Sly and the Family Stone", "Sly & the Family Stone", "Sly & The Family Stone"),
                         ("AC/DC", "AC-DC", "acdc"), ("Guns N' Roses", "Guns N’ Roses", "Guns n Roses")]:
            self.assertEqual(build.check_name(wd, others(a, b, a)), (wd, None), wd)

    def test_other_scripts_are_not_compared(self):
        # ラテン文字でない名前は比べない（MusicBrainz の宇多田ヒカルは、Hikaru Utada と違う名前に数えない）
        self.assertEqual(build.check_name("Hikaru Utada", others("Utada", "宇多田ヒカル", "Hikaru Utada")),
                         ("Hikaru Utada", None))
        self.assertEqual(build.check_name("Pyotr Ilyich Tchaikovsky", others("Pyotr Ilyich Tchaikovsky",
                                                                            "Пётр Ильич Чайковский", None)),
                         ("Pyotr Ilyich Tchaikovsky", None))
        self.assertEqual(build.check_name("宇多田ヒカル", others("Hikaru Utada", "Hikaru Utada")), ("宇多田ヒカル", None))

    def test_wiki_title(self):
        self.assertEqual(build.wiki_title("https://en.wikipedia.org/wiki/Muse_(band)"), "Muse")
        self.assertEqual(build.wiki_title("https://en.wikipedia.org/wiki/Herbert_von_Karajan_(conductor)"),
                         "Herbert von Karajan")
        self.assertEqual(build.wiki_title("https://en.wikipedia.org/wiki/Bj%C3%B6rk"), "Björk")
        self.assertIsNone(build.wiki_title(None))


# ---------------------------------------------------------------- データを作るところまで通して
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

    def tearDown(self):
        for p in self.patches:
            p.stop()
        self.tmp.cleanup()

    def write(self, rel, obj):
        p = self.t / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(obj if isinstance(obj, str) else json.dumps(obj), encoding="utf-8")

    def build(self):
        with mock.patch.object(sys, "argv", ["build.py"]), mock.patch("builtins.print"):
            build.main()
        return json.loads((self.t / "docs" / "data" / "graph.json").read_text(encoding="utf-8"))


def mb(n):
    return f"{n:08x}-0000-4000-8000-000000000000"


def art(q, n, en, genres, enwiki=None, **k):
    return {"qid": q, "mb": mb(n), "en": en, "genres": genres, "start": 1960, "sl": 40, "sitelinks": 40,
            "core": True, "enwiki": f"https://en.wikipedia.org/wiki/{enwiki}" if enwiki else None, **k}


class Pipeline(TempRepo):
    def setUp(self):
        super().setUp()
        self.wd = {"artists": {
            "Q75854": art("Q75854", 1, TELEMANN_BROKEN, ["Baroque music"], "Georg_Philipp_Telemann", human=True, birth=1681),
            "Q4235": art("Q4235", 2, "Miley", ["pop music", "country pop"], "Miley_Cyrus", human=True, birth=1992),
            "Q15935": art("Q15935", 3, "Ye", ["hip-hop"], "Kanye_West", human=True, birth=1977),
            "Q146256": art("Q146256", 4, "Miriam Makeba", ["jazz", "rock music", "world music", "African popular music",
                                                          "marabi", "township music"], "Miriam_Makeba", human=True, birth=1932),
            "Q3116385": art("Q3116385", 5, "Gregory Porter", ["blues", "soul", "vocal jazz"], "Gregory_Porter",
                            human=True, birth=1971),
            "Q1": art("Q1", 6, "Jazz Friend", ["jazz"]),
            "Q2": art("Q2", 7, "Baroque Friend", ["Baroque music"]),
        }, "influences": [{"from": "Q1", "to": "Q146256"}, {"from": "Q1", "to": "Q3116385"},
                          {"from": "Q2", "to": "Q75854"}, {"from": "Q1", "to": "Q4235"}, {"from": "Q1", "to": "Q15935"}]}
        self.write("data/raw/wikidata.json", self.wd)
        # MusicBrainz の名前（mb_names.json）。Miley Cyrus は MusicBrainz でも「MILEY」
        self.write("data/raw/mb_names.json", {"names": {mb(1): TELEMANN, mb(2): "MILEY", mb(3): "Ye"}})
        self.write("data/name_fix.csv", "# 説明\nqid,name,note\nQ4235,Miley Cyrus,試し\n")
        # 日本語ラベルが別の人の名前（指示書 056）
        self.wd["artists"]["Q2"]["ja"] = "別の人"
        self.wd["artists"]["Q1"]["ja"] = "ジャズの友だち"
        self.write("data/raw/wikidata.json", self.wd)
        self.write("data/ja_fix.csv", "# 説明\nqid,ja,note\nQ2,バロックの友だち,試し\n")
        # 前の回: テレマンも Ye も、前の名前が出ていた
        self.write("docs/data/graph.json", {"nodes": [{"id": mb(1), "qid": "Q75854", "name": TELEMANN},
                                                      {"id": mb(3), "qid": "Q15935", "name": "Kanye West"}]})

    def nodes(self, g):
        return {n.get("qid") or n["id"]: n for n in g["nodes"]}

    def test_names(self):
        n = self.nodes(self.build())
        self.assertEqual(n["Q75854"]["name"], TELEMANN, "壊れた名前は戻る")
        self.assertEqual(n["Q15935"]["name"], "Ye", "正しい改名は戻さない")
        self.assertEqual(n["Q4235"]["name"], "Miley Cyrus", "data/name_fix.csv の名前")

    def test_ja_fix(self):
        n = self.nodes(self.build())
        self.assertEqual(n["Q2"]["ja"], "バロックの友だち", "data/ja_fix.csv の日本語名")
        self.assertEqual(n["Q1"]["ja"], "ジャズの友だち", "表にない人は Wikidata の日本語ラベルのまま")
        text = (self.t / "data" / "name_check.md").read_text(encoding="utf-8")
        self.assertIn("## data/ja_fix.csv で決めた日本語名（1人）\n\n- バロックの友だち（Q2）: Wikidata の日本語ラベル「別の人」", text)

    def test_name_check_file(self):
        self.build()
        text = (self.t / "data" / "name_check.md").read_text(encoding="utf-8")
        self.assertIn(f"## 置き換えた名前（1人）\n\n- {TELEMANN}（Q75854）: Wikidata「{TELEMANN_BROKEN}」", text)
        self.assertIn("## 迷って置き換えなかった名前（1人）\n\n- Ye（Q15935）: Wikidata「Ye」", text)
        self.assertIn("- Miley Cyrus（Q4235）: Wikidata「Miley」", text)

    def test_name_fix_no_longer_needed(self):
        self.wd["artists"]["Q4235"]["en"] = "Miley Cyrus"
        self.write("data/raw/wikidata.json", self.wd)
        self.build()
        text = (self.t / "data" / "name_check.md").read_text(encoding="utf-8")
        self.assertIn("- Miley Cyrus（Q4235）: Wikidata「Miley Cyrus」（Wikidata が同じになったので、表から消してよい）", text)

    def test_old_name_still_finds_the_person(self):
        # 外部調査 CSV に Wikidata の（壊れた）名前で書いてあっても、同じ人に結び付く（別の人が増えない）
        self.write("data/external/test.csv", f"artist,target,relation\n{TELEMANN_BROKEN},Baroque Friend,similar\n")
        g = self.build()
        self.assertEqual([x["name"] for x in g["nodes"] if "Telemann" in x["name"] or "Teleiinn" in x["name"]],
                         [TELEMANN])

    def test_rebuild_is_stable(self):
        # 作り直しても（前の回 = 置き換えた名前）、同じ名前のまま
        self.build()
        n = self.nodes(self.build())
        self.assertEqual(n["Q75854"]["name"], TELEMANN)
        self.assertEqual(n["Q15935"]["name"], "Ye")

    def test_rooms(self):
        n = self.nodes(self.build())
        self.assertEqual(n["Q146256"]["rooms"][0], "folk", "ミリアム・マケバはフォーク・カントリー")
        self.assertEqual(n["Q3116385"]["rooms"][0], "jazz", "グレゴリー・ポーターはジャズ")


class Rooms(unittest.TestCase):
    def test_genre_words(self):
        for g in ("world music", "African popular music", "marabi", "township music"):
            self.assertEqual(build.room_of_genre(g), "folk", g)

    def test_makeba_genres(self):
        genres = ["jazz", "rock music", "world music", "African popular music", "marabi", "township music"]
        self.assertEqual(build.rooms_for(genres)[0], "folk")


# ---------------------------------------------------------------- リポジトリのデータ
class RepoData(unittest.TestCase):
    def test_miley_cyrus(self):
        # 今の data/raw/wikidata.json の Miley Cyrus（Q4235）が、data/name_fix.csv で「Miley Cyrus」になる
        wd = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8"))["artists"]
        with mock.patch.object(build, "ROOT", ROOT), mock.patch.object(build, "RAW", ROOT / "data" / "raw"), \
                mock.patch.object(build, "log", lambda *a: None):
            guard = build.NameGuard.load()
        self.assertEqual(build.display_name(guard.name("Q4235", dict(wd["Q4235"])), wd["Q4235"].get("enwiki")),
                         "Miley Cyrus")

    def test_ja_fix_file(self):
        lines = [ln for ln in (ROOT / "data" / "ja_fix.csv").read_text(encoding="utf-8").splitlines()
                 if ln.strip() and not ln.startswith("#")]
        rows = list(csv.DictReader(io.StringIO("\n".join(lines))))
        self.assertTrue(rows)
        for r in rows:
            self.assertRegex(r["qid"], r"^Q\d+$")
            self.assertTrue(r["ja"].strip())

    def test_ja_fix_repo(self):
        # 今の data/raw/wikidata.json の Smokie（Q815849）の日本語名が、data/ja_fix.csv で「スモーキー」になる
        wd = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8"))["artists"]
        with mock.patch.object(build, "ROOT", ROOT), mock.patch.object(build, "RAW", ROOT / "data" / "raw"), \
                mock.patch.object(build, "log", lambda *a: None):
            guard = build.NameGuard.load()
        self.assertEqual(guard.ja("Q815849", dict(wd["Q815849"])), "スモーキー")

    def test_name_fix_file(self):
        lines = [ln for ln in (ROOT / "data" / "name_fix.csv").read_text(encoding="utf-8").splitlines()
                 if ln.strip() and not ln.startswith("#")]
        rows = list(csv.DictReader(io.StringIO("\n".join(lines))))
        self.assertTrue(rows)
        for r in rows:
            self.assertRegex(r["qid"], r"^Q\d+$")
            self.assertTrue(r["name"].strip())


# ---------------------------------------------------------------- MusicBrainz の名前を集める
class CollectNames(TempRepo):
    def test_collect_mb_names(self):
        self.write("data/raw/mb_names.json", {"names": {mb(9): "Old Name", mb(1): "Kept"}})
        asked = []

        def fake(url, params=None, **k):
            asked.append(params["query"])
            ids = params["query"][len("arid:("):-1].split(" OR ")
            # 聞いていない ID や名前のない答えは使わない
            return {"artists": [{"id": i, "name": f"Name {i[:8]}"} for i in ids if i != mb(1)] +
                               [{"id": mb(99), "name": "Not Asked"}, {"id": mb(2)}]}

        with mock.patch.object(collect, "http_json", fake):
            collect.collect_mb_names([mb(1), mb(2), mb(3), None, mb(3)], per_request=2)
        self.assertEqual(asked, [f"arid:({mb(1)} OR {mb(2)})", f"arid:({mb(3)})"])
        names = json.loads((self.t / "data" / "raw" / "mb_names.json").read_text(encoding="utf-8"))["names"]
        self.assertEqual(names[mb(1)], "Kept", "答えになかった人は前の名前のまま")
        self.assertEqual(names[mb(2)], f"Name {mb(2)[:8]}")
        self.assertEqual(names[mb(9)], "Old Name")
        self.assertNotIn(mb(99), names)

    def test_collect_mb_names_failure_keeps_file(self):
        self.write("data/raw/mb_names.json", {"names": {mb(1): "Kept"}})

        def fail(*a, **k):
            raise RuntimeError("503")

        with mock.patch.object(collect, "http_json", fail):
            collect.collect_mb_names([mb(i) for i in range(1, 20)], per_request=2)
        names = json.loads((self.t / "data" / "raw" / "mb_names.json").read_text(encoding="utf-8"))["names"]
        self.assertEqual(names, {mb(1): "Kept"})


if __name__ == "__main__":
    unittest.main()
