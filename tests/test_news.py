"""scripts/news.py の確認（指示書 009）。python -m unittest tests/test_news.py で動かす"""
import csv
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SCRIPT = ROOT / "scripts" / "news.py"
COLS = ["artist", "artist_id", "start_date", "end_date", "city", "venue", "title",
        "official_url", "source_url", "checked_at", "status"]


def row(**kw):
    r = {c: "" for c in COLS}
    r.update(artist="Test Band", start_date="2027-03-01", end_date="2027-03-01", city="東京", venue="テスト会館",
             official_url="https://example.com/a", source_url="https://example.com/list", checked_at="2026-12-24")
    r.update(kw)
    return r


def save(path, rows, extra=()):
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS + list(extra), lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def load(path):
    with open(path, encoding="utf-8") as f:
        return list(csv.DictReader(f))


def run(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *args], capture_output=True, text=True, cwd=ROOT)


class NewsCheck(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.visits = Path(self.dir.name) / "visits.csv"

    def tearDown(self):
        self.dir.cleanup()

    def check(self, rows):
        save(self.visits, rows)
        return run("--check", "--file", str(self.visits))

    def test_main_data_passes(self):
        self.assertEqual(run("--check").returncode, 0)
        self.assertEqual(run("--json-is-current").returncode, 0, "docs/data/news.json を作り直していない")

    def test_good_rows_pass(self):
        self.assertEqual(self.check([row(), row(start_date="2027-03-02", end_date="2027-03-02")]).returncode, 0)

    def test_bad_date_fails(self):
        for bad in ("2027-02-30", "2027/03/01", ""):
            self.assertNotEqual(self.check([row(start_date=bad)]).returncode, 0, bad)
        self.assertNotEqual(self.check([row(end_date="2027-02-01")]).returncode, 0, "終わりが始まりより前")

    def test_empty_url_fails(self):
        self.assertNotEqual(self.check([row(official_url="")]).returncode, 0)
        self.assertNotEqual(self.check([row(source_url="not a url")]).returncode, 0)

    def test_duplicate_fails(self):
        self.assertNotEqual(self.check([row(), row(artist=" test band ", title="別の名前")]).returncode, 0)

    def test_unknown_id_fails(self):
        self.assertNotEqual(self.check([row(artist_id="no-such-id")]).returncode, 0)

    def add(self, rows, extra=()):
        inbox = Path(self.dir.name) / "inbox.csv"
        save(inbox, rows, extra)
        p = run("--add", str(inbox), "--file", str(self.visits), "--check")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        return p.stdout

    def test_add_twice_no_duplicates(self):
        save(self.visits, [row()])
        new = [row(artist="Other", start_date="2027-04-01", end_date="2027-04-01"), row(checked_at="2026-12-30")]
        self.add(new)
        self.add(new)
        got = load(self.visits)
        self.assertEqual(len(got), 2)
        self.assertEqual([r["checked_at"] for r in got if r["artist"] == "Test Band"], ["2026-12-30"], "同じ公演は新しい確認日に")

    def test_change_rewrites_original(self):
        save(self.visits, [row()])
        ch = [dict(row(start_date="2027-05-10", end_date="2027-05-10", venue="新しい会館", status="変更"),
                   old_start_date="2027-03-01", old_venue="テスト会館")]
        self.add(ch, ["old_start_date", "old_venue"])
        self.add(ch, ["old_start_date", "old_venue"])
        got = load(self.visits)
        self.assertEqual(len(got), 1, "増やさずに書き換える")
        self.assertEqual((got[0]["start_date"], got[0]["venue"], got[0]["status"]), ("2027-05-10", "新しい会館", "変更"))

    def test_change_without_original_is_added(self):
        save(self.visits, [row()])
        out = self.add([dict(row(artist="Nobody", status="変更"), old_start_date="2027-01-01", old_venue="どこか")], ["old_start_date", "old_venue"])
        self.assertEqual(len(load(self.visits)), 2)
        self.assertIn("見つからない", out)

    def test_cancel_marks_original(self):
        save(self.visits, [row()])
        self.add([row(status="中止")])
        got = load(self.visits)
        self.assertEqual(len(got), 1)
        self.assertEqual(got[0]["status"], "中止")

    def test_cancel_without_original_is_not_added(self):
        save(self.visits, [row()])
        out = self.add([row(artist="Nobody", status="中止")])
        self.assertEqual(len(load(self.visits)), 1)
        self.assertIn("見つからない", out)

    def test_image_needs_author_and_license(self):
        """画像の列（指示書 050）: Commons のファイル名には、作者とライセンスが要る"""
        ok = row(image="Test Band live.jpg", image_author="Someone", image_license="CC BY-SA 4.0")
        save(self.visits, [ok], extra=("image", "image_author", "image_license"))
        self.assertEqual(run("--check", "--file", str(self.visits)).returncode, 0)
        for bad in (dict(image="Test Band live.jpg", image_author="", image_license="CC BY 4.0"),
                    dict(image="Test Band live.jpg", image_author="Someone", image_license=""),
                    dict(image="https://example.com/a.jpg", image_author="Someone", image_license="CC BY 4.0"),
                    dict(image="File:Test.jpg", image_author="Someone", image_license="CC BY 4.0"),
                    dict(image="", image_author="Someone", image_license="")):
            save(self.visits, [row(**bad)], extra=("image", "image_author", "image_license"))
            self.assertNotEqual(run("--check", "--file", str(self.visits)).returncode, 0, bad)

    def test_file_without_status_columns(self):
        save(self.visits, [row()])
        inbox = Path(self.dir.name) / "plain.csv"
        cols = [c for c in COLS if c != "status"]
        with open(inbox, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=cols, lineterminator="\n")
            w.writeheader()
            w.writerow({c: row(artist="Plain", start_date="2027-06-01", end_date="2027-06-01")[c] for c in cols})
        p = run("--add", str(inbox), "--file", str(self.visits), "--check")
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)
        self.assertEqual(len(load(self.visits)), 2)


# 指示書 016: 来日以外のニュース（articles.csv）の確認
A_COLS = ["id", "date", "kind", "artist", "artist_id", "room", "headline", "summary",
          "source_name", "source_url", "source_url2", "checked_at", "lang"]


def art(**kw):
    r = {c: "" for c in A_COLS}
    r.update(id="t-1", date="2026-12-20", kind="新譜", artist="Test Band", room="rock", headline="テスト・バンドが新しいアルバムを出す",
             summary="テスト・バンドが、新しいアルバムを2027年1月に出すと発表した。前の作品から3年ぶりで、10曲が入る。先に1曲を公開した。" * 1,
             source_name="Test Media", source_url="https://example.com/news/1", checked_at="2026-12-24")
    r.update(kw)
    return r


class ArticlesCheck(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.visits = Path(self.dir.name) / "visits.csv"
        save(self.visits, [row()])
        self.arts = Path(self.dir.name) / "articles.csv"

    def tearDown(self):
        self.dir.cleanup()

    def check(self, rows):
        with open(self.arts, "w", encoding="utf-8", newline="") as f:
            w = csv.DictWriter(f, fieldnames=A_COLS, lineterminator="\n")
            w.writeheader()
            w.writerows(rows)
        return run("--check", "--file", str(self.visits))

    def test_good(self):
        p = self.check([art(), art(id="t-2", kind="訃報", artist="Old Singer", source_url2="https://example.org/2"),
                        art(id="t-3", kind="ゴシップ", artist="Gossip Band", source_name="Test Media",
                            summary="Test Media が、テスト・バンドの2人が一緒に料理番組に出ると報じた。本人たちはSNSで、番組の収録を楽しんだと書いている。")])
        self.assertEqual(p.returncode, 0, p.stdout + p.stderr)

    def test_empty_url_fails(self):
        p = self.check([art(source_url="")])
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("source_url", p.stdout)

    def test_obituary_with_one_source_fails(self):
        p = self.check([art(kind="訃報")])
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("別々の出典2つ", p.stdout)
        # 公式の発表なら1つでよい
        self.assertEqual(self.check([art(kind="訃報", source_name="公式サイト")]).returncode, 0)

    def test_gossip_without_media_fails(self):
        p = self.check([art(kind="ゴシップ", source_name="Test Media")])
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("媒体名", p.stdout)

    def test_31_char_headline_fails(self):
        p = self.check([art(headline="あ" * 31)])
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("見出しが 31 字", p.stdout)
        self.assertEqual(self.check([art(headline="あ" * 30)]).returncode, 0)

    def test_short_summary_and_bad_room_fail(self):
        p = self.check([art(summary="短い"), art(id="t-2", room="metal")])
        self.assertNotEqual(p.returncode, 0)
        self.assertIn("本文が 2 字", p.stdout)
        self.assertIn("room は", p.stdout)


class CreditsAndMissing(unittest.TestCase):
    def setUp(self):
        sys.path.insert(0, str(ROOT / "scripts"))
        import news
        self.news = news

    def info(self, **kw):
        return {"author": "A", "license": "CC BY-SA 4.0", "desc": "", "cats": ["Radiohead in 2025"], **kw}

    def test_credit_needs_name_license_author(self):
        c = self.news.credit_of
        self.assertEqual(c(["Radiohead"], self.info())[:2], ("A", "CC BY-SA 4.0"))
        self.assertIsNone(c(["Suede"], self.info()), "名前がどこにもない")
        self.assertIsNone(c(["Jet"], self.info(cats=["Jets in 2020"])), "別の言葉の一部")
        self.assertIsNone(c(["Radiohead"], self.info(license="CC BY-NC 2.0")))
        self.assertIsNone(c(["Radiohead"], self.info(author="")))
        self.assertIsNone(c(["Radiohead"], self.info(cats=["Radiohead", "Deletion requests/2026"])))

    def test_missing_lists_board_people_first(self):
        nodes = {"1": {"name": "Radiohead"}, "2": {"name": "Weezer"}}
        on, off = self.news.not_listed(["Weezer", "Radiohead", "Someone", ""], [row(artist="Radiohead", end_date="2999-01-01")], nodes)
        self.assertEqual((on, off), (["Weezer"], ["Someone"]))

    def test_band_with_own_name_keeps_id(self):
        r = {"artist": "Dave Matthews", "artist_id": "b"}
        self.news.fix_id(r, {"b": {"name": "Dave Matthews Band"}}, {}, print)
        self.assertEqual(r["artist_id"], "b")
        r = {"artist": "Who", "artist_id": "b"}
        self.news.fix_id(r, {"b": {"name": "The Whole"}}, {}, lambda *_: None)
        self.assertEqual(r["artist_id"], "")

if __name__ == "__main__":
    unittest.main()
