"""特別授業のジャケット（指示書 059）の確認。ネットにはつながず、Wikidata・MusicBrainz・Spotify の返事を作り物で返す。
  python -m unittest tests/test_lessons_jackets.py"""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import lessons as L  # noqa: E402

T = "00000000-0000-4000-8000-000000000058"  # テスト用の先生（058 の作り物）
QID = "Q999999999"
SP = {k: (k * 22)[:22] for k in "ABCDEFGH"}  # 作り物の Spotify の番号（22文字）
SAMPLE = Path(__file__).resolve().parent / "data" / "lessons" / "parts" / "00000000-0000-4000-8000-000000000058"


class FakeNet:
    """URL で返事を決める。呼ばれた URL を残す"""
    def __init__(self, wd=(), rgs=(), releases=(), titles=None):
        self.wd, self.rgs, self.releases, self.titles, self.calls = list(wd), list(rgs), list(releases), titles or {}, []

    def __call__(self, url, data=None):
        self.calls.append(url)
        if url.startswith(L.WDQS):
            return {"results": {"bindings": [{"album": {"value": f"http://www.wikidata.org/entity/{x['item']}"}, "label": {"value": x["title"]},
                                              "sp": {"value": x["sp"]}, "y": {"value": str(x.get("y", ""))}, "kinds": {"value": " ".join(x.get("kinds", []))}} for x in self.wd]}}
        if "/release-group/?query=" in url:
            return {"release-groups": self.rgs}
        if "/release?release-group=" in url:
            return {"releases": self.releases}
        if url.startswith(L.OEMBED):
            sid = url.rsplit("%2F", 1)[-1]
            return {"title": self.titles.get(sid, "")} if sid in self.titles else None
        raise AssertionError(url)


def rg(title, rid="rg1", artist=T, year="1982", sec=()):
    return {"id": rid, "title": title, "first-release-date": f"{year}-11-30", "secondary-types": list(sec), "artist-credit": [{"artist": {"id": artist}}]}


def rel(title, sid, dis="", date="1982-11-30"):
    return {"title": title, "disambiguation": dis, "date": date, "relations": [{"url": {"resource": f"https://open.spotify.com/album/{sid}"}}]}


ALBUM = {"title": "Thriller", "release": "1982-11-29"}
nosleep = lambda s: None  # noqa: E731


class FindJacket(unittest.TestCase):
    def test_wikidata_first(self):
        net = FakeNet(wd=[{"item": "Q1", "title": "Thriller", "sp": SP["A"], "y": 1982}], titles={SP["A"]: "Thriller"})
        r = L.find_jacket(QID, T, ALBUM, net, nosleep)
        self.assertEqual((r["spotify"], r["found"]), (SP["A"], "Wikidata"))
        self.assertFalse(any("musicbrainz" in u for u in net.calls), "Wikidata で見つかれば MusicBrainz は読まない")

    def test_musicbrainz_prefers_normal_release_over_anniversary(self):
        net = FakeNet(rgs=[rg("Thriller")], releases=[rel("Thriller 25", SP["B"], "25th anniversary", "2008-02-08"), rel("Thriller", SP["C"])],
                      titles={SP["B"]: "Thriller 25 Super Deluxe Edition", SP["C"]: "Thriller"})
        r = L.find_jacket(QID, T, ALBUM, net, nosleep)
        self.assertEqual((r["spotify"], r["found"]), (SP["C"], "MusicBrainz"))

    def test_only_anniversary_version_of_same_work_is_ok(self):
        net = FakeNet(rgs=[rg("Thriller")], releases=[rel("Thriller", SP["D"], "40th anniversary")], titles={SP["D"]: "Thriller (40th Anniversary Edition)"})
        self.assertEqual(L.find_jacket(QID, T, ALBUM, net, nosleep)["spotify"], SP["D"])

    def test_different_title_is_not_used(self):
        net = FakeNet(wd=[{"item": "Q2", "title": "Thriller 25", "sp": SP["E"], "y": 2008}], rgs=[rg("Thriller 25", year="2008")], titles={SP["E"]: "Thriller 25"})
        self.assertEqual(L.find_jacket(QID, T, ALBUM, net, nosleep)["spotify"], "")

    def test_best_of_is_not_used(self):
        net = FakeNet(wd=[{"item": "Q3", "title": "Thriller", "sp": SP["F"], "y": 1982, "kinds": ["Q222910"]}],
                      rgs=[rg("Thriller", sec=["Compilation"])], releases=[rel("Thriller", SP["F"])], titles={SP["F"]: "Thriller"})
        r = L.find_jacket(QID, T, ALBUM, net, nosleep)
        self.assertEqual(r["spotify"], "", "ベスト盤（編集盤）は使わない")

    def test_same_title_by_another_artist_is_not_used(self):
        other = "11111111-1111-4111-8111-111111111111"
        net = FakeNet(rgs=[rg("Thriller", artist=other)], releases=[rel("Thriller", SP["G"])], titles={SP["G"]: "Thriller"})
        self.assertEqual(L.find_jacket(QID, T, ALBUM, net, nosleep)["spotify"], "")

    def test_oembed_title_must_match(self):
        net = FakeNet(wd=[{"item": "Q1", "title": "Thriller", "sp": SP["H"], "y": 1982}], titles={SP["H"]: "Bad"})
        r = L.find_jacket(QID, T, ALBUM, net, nosleep)
        self.assertEqual(r["spotify"], "")
        self.assertIn("合わない", r["reason"])

    def test_two_works_with_same_title_stay_empty(self):
        net = FakeNet(rgs=[rg("Thriller", "rg1"), rg("Thriller", "rg2")], releases=[rel("Thriller", SP["A"])], titles={SP["A"]: "Thriller"})
        r = L.find_jacket(None, T, ALBUM, net, nosleep)
        self.assertEqual(r["spotify"], "")
        self.assertIn("1つに決まらない", r["reason"])


class JacketsFile(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.parts = self.tmp / "parts"
        shutil.copytree(SAMPLE, self.parts / T)
        self.path = self.tmp / "jackets.json"
        self.out = self.tmp / "out"
        self.out.mkdir()

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_writes_found_and_skips_checked_and_assemble_fills_empty_only(self):
        src = {p.name: p.read_text(encoding="utf-8") for p in (self.parts / T).glob("*.json")}
        first = json.loads((self.parts / T / "01.json").read_text(encoding="utf-8"))
        net = FakeNet(wd=[{"item": "Q1", "title": first["title"], "sp": SP["A"], "y": int(first["release"][:4])}], titles={SP["A"]: first["title"]})
        L.jackets({T: {"qid": QID}}, parts=self.parts, path=self.path, get=net, sleep=nosleep, today="2026-12-27")
        j = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(j[T]["01"]["spotify"], SP["A"])
        self.assertEqual(j[T]["01"]["found"], "Wikidata")
        self.assertEqual(j[T]["01"]["checked_at"], "2026-12-27")
        # 一度確かめたものは取り直さない（見つからなかったものも7日は探さない）
        net2 = FakeNet()
        L.jackets({T: {"qid": QID}}, parts=self.parts, path=self.path, get=net2, sleep=nosleep, today="2026-12-28")
        self.assertEqual(net2.calls, [])
        # 組み上げると、空の欄にだけ入る。届いたファイルは変えない
        L.assemble({}, parts=self.parts, out=self.out, jackets=L.read_jackets(self.path))
        made = json.loads((self.out / f"{T}.json").read_text(encoding="utf-8"))
        by = {a["title"]: a for a in made["albums"]}
        self.assertEqual(by[first["title"]]["spotify"], SP["A"])
        self.assertEqual({p.name: p.read_text(encoding="utf-8") for p in (self.parts / T).glob("*.json")}, src, "届いたファイルは変えない")


class PrincipalJackets(unittest.TestCase):
    """校長室のおすすめアルバムのジャケット（指示書 074）"""
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.stories = self.tmp / "stories.json"
        self.path = self.tmp / "principal_jackets.json"
        albums = [{"artist_id": T, "artist": "X", "title": "Thriller", "year": 1982}, {"artist_id": T, "artist": "X", "title": "Bad", "year": 1987},
                  {"artist_id": "", "artist": "Nobody", "title": "Lost", "year": 1999}]
        self.stories.write_text(json.dumps({"talks": [{"id": "a", "albums": albums}]}), encoding="utf-8")

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def test_finds_keeps_and_limits(self):
        net = FakeNet(wd=[{"item": "Q1", "title": "Thriller", "sp": SP["A"], "y": 1982}], titles={SP["A"]: "Thriller"})
        L.principal_jackets({T: {"qid": QID}}, stories=self.stories, path=self.path, get=net, sleep=nosleep, today="2026-12-30", limit=1)
        j = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(j[f"{T}::Thriller"]["spotify"], SP["A"])
        self.assertNotIn(f"{T}::Bad", j, "1日の上限を超えた分は、次の日に探す")
        self.assertEqual(j["Nobody::Lost"]["spotify"], "")
        # 確かめたものは取り直さない。次の日は残りの1枚だけ
        net2 = FakeNet()
        L.principal_jackets({T: {"qid": QID}}, stories=self.stories, path=self.path, get=net2, sleep=nosleep, today="2026-12-31", limit=1)
        self.assertTrue(all("Thriller" not in c for c in net2.calls))
        j = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(j[f"{T}::Bad"]["spotify"], "")
        self.assertEqual(j[f"{T}::Thriller"]["spotify"], SP["A"])


if __name__ == "__main__":
    unittest.main()


class Titles(unittest.TestCase):
    """題の比べ方（指示書 090）"""

    def test_same(self):
        for cand, title in [("Talking Book (Reissue)", "Talking Book"), ("Pronounced Leh-Nerd Skin-Nerd", "(Pronounced 'Lĕh-'nérd 'Skin-'nérd)"),
                            ("The Folk Singer", "Folk Singer"), ("Live at the Regal (Expanded Edition)", "Live at the Regal"),
                            ("Electric Ladyland (50th Anniversary Deluxe Edition)", "Electric Ladyland")]:
            self.assertTrue(L.same_work(cand, title), (cand, title))

    def test_other_works(self):
        for cand in ["Talking Book (Live)", "Talking Book (Live 2005 Remaster)", "Talking Book - Karaoke Version", "A Tribute to Talking Book",
                     "Talking Book (Instrumental)", "Talking Book Two"]:
            self.assertFalse(L.same_work(cand, "Talking Book"), cand)

    def test_dump_first_without_musicbrainz(self):
        net = FakeNet(titles={SP["A"]: "Thriller (Reissue)"})
        r = L.find_jacket(None, T, ALBUM, net, nosleep, dump={"spotify": [SP["A"]]})
        self.assertEqual(r["spotify"], SP["A"])
        self.assertFalse([u for u in net.calls if "musicbrainz" in u])

    def test_retry_rules(self):
        old = {"checked_at": "2026-12-30", "v": L.METHOD, "spotify": ""}
        self.assertFalse(L.retry_now(old, "2027-01-10", None))
        self.assertTrue(L.retry_now(old, "2027-01-29", None))
        self.assertTrue(L.retry_now({"checked_at": "2026-12-30", "spotify": ""}, "2026-12-31", None))  # 前の探し方
        self.assertTrue(L.retry_now(old, "2027-01-02", {"spotify": [SP["B"]]}))  # 配布データに新しい候補
