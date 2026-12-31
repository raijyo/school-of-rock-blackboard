import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import name_check  # noqa: E402


class NameCheck(unittest.TestCase):
    def test_find(self):
        san = "さ" + "ん"  # このファイル自身が引っかからないように分けて書く
        self.assertEqual(name_check.find(f"1行目\n山田{san}の了承\n"), [2])
        self.assertEqual(name_check.find(f"（山田太郎 {san}「直して」）"), [1])
        for ok in (f"raijyo {san}の了承", f"皆{san}へ", f"声優{san}", "山田さくら", "たくさん、はさんだ", "二人でさんざん歩いた"):
            self.assertEqual(name_check.find(ok), [], ok)

    def test_old_history(self):
        now = name_check.subprocess.run(["git", "rev-list", "--max-parents=0", "HEAD"], cwd=name_check.ROOT, capture_output=True, text=True).stdout.split()
        self.assertFalse(name_check.old_history())
        old, name_check.OLD_ROOT = name_check.OLD_ROOT, now[-1]
        try:
            self.assertTrue(name_check.old_history())
            self.assertEqual(name_check.main([]), 1)
        finally:
            name_check.OLD_ROOT = old

    def test_repo(self):
        self.assertEqual(name_check.main([]), 0)


if __name__ == "__main__":
    unittest.main()
