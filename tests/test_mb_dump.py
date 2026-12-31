"""配布データから最初のリリース年を計算する（指示書 067）の試験。作り物の小さな表を使う"""
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import mb_dump  # noqa: E402

N = "\\N"


def pad(c, n):
    return c + [N] * (n - len(c))


class Dump(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.base = Path(self.tmp.name)
        (self.base / "mbdump").mkdir()
        (self.base / "SCHEMA_SEQUENCE").write_text("31\n")
        (self.base / "TIMESTAMP").write_text("2026-12-26 00:00:00+00\n")
        self.t = {k: [] for k in mb_dump.COLUMNS}
        self.t["release_status"] = [["1", "Official"], ["2", "Promotion"], ["3", "Bootleg"]]
        self.t["release_group_primary_type"] = [["1", "Album"], ["2", "Single"], ["3", "EP"], ["11", "Other"]]
        self.t["release_group_secondary_type"] = [["1", "Compilation"], ["6", "Live"], ["13", "Demo"], ["2", "Soundtrack"]]
        self.rel = 0

    def tearDown(self):
        self.tmp.cleanup()

    def artist(self, i, mb):
        self.t["artist"].append([str(i), mb, f"A{i}"])
        self.t["artist_credit_name"].append([str(100 + i), "0", str(i), f"A{i}", ""])
        return str(100 + i)

    def release(self, credit, title, date, status="1", ptype="1", secondary=(), country=True):
        self.rel += 1
        r = str(self.rel)
        self.t["release_group"].append([r, f"rg{r}", title, credit, ptype])
        for s in secondary:
            self.t["release_group_secondary_type_join"].append([r, s, "2020-01-01"])
        self.t["release"].append([r, f"r{r}", title, credit, r, status])
        if date is not None:
            y, m, d = (date.split("-") + [N, N])[:3]
            if country:
                self.t["release_country"].append([r, "222", y, m, d])
            else:
                self.t["release_unknown_country"].append([r, y, m, d])
        return r

    def run_(self, mbids):
        for k, rs in self.t.items():
            (self.base / "mbdump" / k).write_text("".join("\t".join(pad(c, mb_dump.COLUMNS[k])) + "\n" for c in rs))
        return mb_dump.compute(self.base, set(mbids))

    def test_official_types_and_dates(self):
        a = self.artist(1, "aaa")
        self.release(a, "Bootleg", "1960-01-01", status="3")  # 公式でない盤は数えない
        self.release(a, "Live", "1961", secondary=["6"])  # ライブは除く
        self.release(a, "Demo", "1962", secondary=["13"])  # デモも除く
        self.release(a, "Other", "1963", ptype="11")  # アルバム・シングル・EP でない
        self.release(a, "No date", None)  # 日付なしは数えない
        self.release(a, "Year only", "1968", country=False)  # 年だけの日付は、その年
        self.release(a, "Later", "1970-05-01")
        self.release(a, "Soundtrack", "1969", secondary=["2"])  # サウンドトラックは除かない（066 と同じ）
        out = self.run_(["aaa"])
        self.assertEqual(out["years"]["aaa"], {"y": 1968, "title": "Year only"})

    def test_no_official_release_is_listed_not_given_a_year(self):
        a = self.artist(1, "aaa")
        self.release(a, "Bootleg", "1960", status="3")
        out = self.run_(["aaa"])
        self.assertNotIn("aaa", out["years"])
        self.assertEqual(out["none"], ["aaa"])

    def test_joint_credit_counts_for_each(self):
        a, b = self.artist(1, "aaa"), self.artist(2, "bbb")
        self.t["artist_credit_name"].append(["300", "0", "1", "A1", " & "])
        self.t["artist_credit_name"].append(["300", "1", "2", "A2", ""])
        self.release("300", "Together", "1975")
        self.release(b, "Solo", "1980")
        out = self.run_(["aaa", "bbb"])
        self.assertEqual(out["years"]["aaa"]["y"], 1975)
        self.assertEqual(out["years"]["bbb"]["y"], 1975)
        del a

    def test_merged_id(self):
        # 黒板の MBID が統合されて古くなっていても、今の人の盤から引ける
        a = self.artist(1, "new-id")
        self.t["artist_gid_redirect"].append(["old-id", "1", "2020-01-01"])
        self.release(a, "First", "1977")
        out = self.run_(["old-id"])
        self.assertEqual(out["years"]["old-id"]["y"], 1977)

    def test_wrong_columns_fail(self):
        self.artist(1, "aaa")
        self.run_(["aaa"])
        (self.base / "mbdump" / "release").write_text("1\tr1\tT\t101\n")  # 列が足りない
        with self.assertRaises(mb_dump.SchemaError):
            mb_dump.compute(self.base, {"aaa"})

    def test_unknown_schema_fails(self):
        self.artist(1, "aaa")
        self.run_(["aaa"])
        (self.base / "SCHEMA_SEQUENCE").write_text("32\n")
        with self.assertRaises(mb_dump.SchemaError):
            mb_dump.compute(self.base, {"aaa"})

    def test_too_old_date_is_ignored(self):
        a = self.artist(1, "aaa")
        self.release(a, "Typo", "1066")
        self.release(a, "Real", "1990")
        self.assertEqual(self.run_(["aaa"])["years"]["aaa"]["y"], 1990)


    def test_new_releases(self):
        a, b = self.artist(1, "aaa"), self.artist(2, "bbb")
        self.t["artist_credit_name"].append(["300", "0", "2", "B", " feat. "])  # 名義の最初は bbb
        self.t["artist_credit_name"].append(["300", "1", "1", "A", ""])
        self.release(a, "New", "2026-12-20")
        self.release(a, "Coming", "2027-02-01", ptype="3")  # 発売日が先の EP も入れておく
        self.release(a, "Single", "2026-12-21", ptype="2")  # シングルは新譜にしない
        self.release(a, "Month only", "2026-12")  # 日まで分からない
        self.release(a, "Old", "2025-01-01")  # 配布の日の60日より前
        r = self.release(a, "Reissue", "2026-12-22")
        self.t["release"].append(["99", "r99", "Reissue", a, r, "1"])  # 同じまとまりの、ずっと前の盤
        self.t["release_unknown_country"].append(["99", "1999", N, N])
        self.release("300", "Guest", "2026-12-23")  # aaa は名義の最初ではない
        self.release(b, "Promo", "2026-12-24", status="2")
        self.run_(["aaa", "bbb"])
        out = mb_dump.new_releases(self.base, {"aaa", "bbb"})
        got = [(g["title"], g["date"], g["artist"], g["type"]) for g in out["groups"]]
        self.assertEqual(got, [("New", "2026-12-20", "aaa", "Album"), ("Guest", "2026-12-23", "bbb", "Album"),
                               ("Coming", "2027-02-01", "aaa", "EP")])


    def test_dead_classical_composer_is_not_new_release(self):
        a = self.artist(1, "brit")  # 亡くなったクラシックの作曲家
        self.t["artist"][-1] = ["1", "brit", "Britten", "Britten", N, N, N, "1976", N, N, N, N, N, "", "0", N, "t", N, N]
        b = self.artist(2, "dead-pop")  # 亡くなったほかの教室の人（未発表作は出す）
        self.t["artist"][-1] = ["2", "dead-pop", "Pop", "Pop", N, N, N, "2018", N, N, N, N, N, "", "0", N, "t", N, N]
        c = self.artist(3, "live-cl")  # 生きているクラシックの人
        self.release(a, "Recording", "2026-12-11")
        self.release(b, "Unreleased", "2026-12-02", ptype="3")
        self.release(c, "New", "2026-12-20")
        self.run_(["brit", "dead-pop", "live-cl"])
        out = mb_dump.new_releases(self.base, {"brit", "dead-pop", "live-cl"}, classical={"brit", "live-cl"})
        self.assertEqual([g["title"] for g in out["groups"]], ["Unreleased", "New"])

    def test_names(self):
        self.artist(1, "aaa")
        self.artist(2, "new-id")
        self.t["artist_gid_redirect"].append(["old-id", "2", "2020-01-01"])
        self.run_(["aaa"])
        got = mb_dump.names(self.base, {"aaa", "old-id", "gone"}, {"gone": "Kept", "aaa": "Old name"})
        self.assertEqual(got, {"aaa": "A1", "old-id": "A2", "gone": "Kept"})


if __name__ == "__main__":
    unittest.main()


class Jackets(Dump):
    """ジャケット（指示書 090）: 配布データの盤と URL の結び付きから、Spotify のアルバムの番号を取る"""

    def link(self, rel, sid):
        u = str(len(self.urls) + 1)
        self.urls.append([u, f"u{u}", f"https://open.spotify.com/album/{sid}"])
        self.links.append([str(len(self.links) + 1), "85", rel, u])

    def setUp(self):
        super().setUp()
        self.urls, self.links = [], []

    def go(self, wants):
        for k, rs in self.t.items():
            (self.base / "mbdump" / k).write_text("".join("\t".join(pad(c, mb_dump.COLUMNS[k])) + "\n" for c in rs))
        (self.base / "mbdump" / "l_release_url").write_text("".join("\t".join(pad(c, 9)) + "\n" for c in self.links))
        (self.base / "mbdump" / "url").write_text("".join("\t".join(pad(c, 5)) + "\n" for c in self.urls))
        return mb_dump.jackets(self.base, wants)["albums"]

    def test_edition_title_and_all_official_releases(self):
        a = self.artist(1, "sw")
        r1 = self.release(a, "Talking Book", "1972-10-27")
        # 同じ作品の2枚目の盤（再発）。1枚目にはリンクがなく、2枚目にある
        self.t["release"].append(["99", "r99", "Talking Book (Reissue)", a, r1, "1"])
        self.t["release_country"].append(["99", "222", "2000", N, N])
        self.link("99", "B" * 22)
        got = self.go([{"key": "k", "mbid": "sw", "name": "", "title": "Talking Book", "year": 1972}])
        self.assertEqual(got["k"]["spotify"], ["B" * 22])

    def test_live_and_tribute_are_other_works(self):
        a = self.artist(1, "sw")
        live = self.release(a, "Talking Book (Live)", "1990-01-01", secondary=("6",))
        trib = self.release(a, "A Tribute to Talking Book", "1990-01-01")
        self.link(live, "L" * 22)
        self.link(trib, "T" * 22)
        got = self.go([{"key": "k", "mbid": "sw", "name": "", "title": "Talking Book", "year": None}])
        self.assertEqual(got["k"]["spotify"], [])

    def test_live_album_is_kept_when_studio_twin_exists(self):
        a = self.artist(1, "sw")
        st = self.release(a, "Songs", "1970-01-01")
        lv = self.release(a, "Songs", "1971-01-01", secondary=("6",))  # 同じ題のライブ盤
        self.link(st, "S" * 22)
        self.link(lv, "L" * 22)
        got = self.go([{"key": "k", "mbid": "sw", "name": "", "title": "Songs", "year": None}])
        self.assertEqual(got["k"]["spotify"], ["S" * 22])

    def test_same_title_by_another_artist_is_not_used(self):
        self.artist(1, "sw")
        b = self.artist(2, "other")
        r = self.release(b, "Talking Book", "1972-01-01")
        self.link(r, "X" * 22)
        got = self.go([{"key": "k", "mbid": "sw", "name": "", "title": "Talking Book", "year": None}])
        self.assertEqual(got["k"]["spotify"], [])

    def test_artist_not_on_board_by_name(self):
        a = self.artist(1, "lf")
        self.t["artist"][-1][2] = "Little Feat"
        r = self.release(a, "Dixie Chicken", "1973-01-01")
        self.link(r, "D" * 22)
        got = self.go([{"key": "k", "mbid": "", "name": "Little Feat", "title": "Dixie Chicken", "year": 1973}])
        self.assertEqual(got["k"]["spotify"], ["D" * 22])

    def test_two_people_with_the_same_name_stay_empty(self):
        for i in (1, 2):
            a = self.artist(i, f"p{i}")
            self.t["artist"][-1][2] = "Same Name"
            self.link(self.release(a, "Album", "1980-01-01"), (str(i) * 22))
        got = self.go([{"key": "k", "mbid": "", "name": "Same Name", "title": "Album", "year": None}])
        self.assertEqual(got["k"]["spotify"], [])
        self.assertIn("同じ名前の人が 2 人", got["k"]["reason"])
