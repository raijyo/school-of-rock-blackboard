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


if __name__ == "__main__":
    unittest.main()
