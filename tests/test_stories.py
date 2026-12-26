"""scripts/stories.py --check の確かめ（指示書 044）。わざと間違えたファイルで失敗し、正しいもので通る。

  python -m unittest tests/test_stories.py
"""
import contextlib
import io
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import stories as S  # noqa: E402

GOOD = S.STORIES / "3936e586-2f74-427e-93a3-24b4d0ae2767.md"


class StoriesCheck(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.old = S.STORIES
        S.STORIES = self.tmp
        shutil.copy(GOOD, self.tmp / GOOD.name)

    def tearDown(self):
        S.STORIES = self.old
        shutil.rmtree(self.tmp)

    def run_check(self, changed=None, scope=False):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            r = S.check(changed, scope)
        return r, buf.getvalue()

    def edit(self, f):
        p = self.tmp / GOOD.name
        p.write_text(f(p.read_text(encoding="utf-8")), encoding="utf-8")

    def test_good(self):
        r, out = self.run_check()
        self.assertEqual(r, 0, out)

    def test_too_short(self):
        self.edit(lambda t: t.split("\n## ")[0] + "\n## 短い\n\nこれだけです。\n")
        r, out = self.run_check()
        self.assertEqual(r, 1)
        self.assertIn("本文の字数", out)

    def test_no_sources(self):
        self.edit(lambda t: "\n".join(l for l in t.split("\n") if not l.startswith("  - ")))
        r, out = self.run_check()
        self.assertEqual(r, 1)
        self.assertIn("出典が 0 つ", out)

    def test_html(self):
        self.edit(lambda t: t + "\n<script>alert(1)</script>\n")
        r, out = self.run_check()
        self.assertEqual(r, 1)
        self.assertIn("HTML", out)

    def test_banned_word(self):
        self.edit(lambda t: t.replace("。", "。天才だった。", 1))
        r, out = self.run_check()
        self.assertEqual(r, 1)
        self.assertIn("使わない言葉", out)

    def test_other_link(self):
        self.edit(lambda t: t + "\n[ここ](https://example.com)を見る。\n")
        r, out = self.run_check()
        self.assertEqual(r, 1)
        self.assertIn("リンクは", out)

    def test_other_file_changed(self):
        r, out = self.run_check(["docs/app.js", "docs/data/stories/" + GOOD.name], scope=True)
        self.assertEqual(r, 1)
        self.assertIn("docs/app.js", out)

    def test_not_in_batch(self):
        # 見本の人は束にいないので、生成AIのプルリクエストとしては置けない
        r, out = self.run_check(["docs/data/stories/" + GOOD.name], scope=True)
        self.assertEqual(r, 1)
        self.assertIn("束の CSV にいません", out)

    def test_first(self):
        # リクエストした人のいる束だけが「先に書く束」になり、解説ができたら消える
        old = S.BATCHES, S.FIRST, S.SKIPPED
        S.BATCHES, S.FIRST, S.SKIPPED = self.tmp / "b", self.tmp / "first.txt", self.tmp / "none"
        try:
            S.BATCHES.mkdir()
            (S.BATCHES / "001.csv").write_text("id,name\naaa,A\n", encoding="utf-8")
            (S.BATCHES / "002.csv").write_text("id,name\nbbb,B\n", encoding="utf-8")
            by = {"aaa": {}, "bbb": {"asked": 1}}
            with contextlib.redirect_stdout(io.StringIO()):
                S.first(by)
            self.assertEqual(S.FIRST.read_text(encoding="utf-8"), "002\n")
            shutil.copy(GOOD, self.tmp / "bbb.md")
            with contextlib.redirect_stdout(io.StringIO()):
                S.first(by)
            self.assertEqual(S.FIRST.read_text(encoding="utf-8"), "")
        finally:
            S.BATCHES, S.FIRST, S.SKIPPED = old


if __name__ == "__main__":
    unittest.main()
