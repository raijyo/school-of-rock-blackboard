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
