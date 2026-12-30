"""機材の拾い方（scripts/gear.py）"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import gear  # noqa: E402


class Gear(unittest.TestCase):
    def test_section_and_use(self):
        got = gear.gear_in("ブルースの人。\n== 来歴 ==\nレスポールとテレキャスターが並ぶ店で働いた。\nES-335を愛用した。\n"
                           "== 使用機材 ==\n* フェンダー・ストラトキャスター\n* マーシャル・アンプ\n== 作品 ==\n* 使用 Flying V\n")
        self.assertEqual(got, {"ギブソン・ES-335": 1, "フェンダー・ストラトキャスター": 3, "マーシャル": 3})

    def test_english_and_false_friends(self):
        got = gear.gear_in("He played with Les Paul in 1950. He used a Gibson Les Paul Custom. He played with Jackson Browne and Marshall Tucker.")
        self.assertEqual(got, {"ギブソン・レスポール": 1})

    def test_les_paul_the_person(self):
        self.assertEqual(gear.gear_in("レス・ポールの演奏に憧れてギターを弾き始めた。"), {})
        self.assertEqual(gear.gear_in("レス・ポールを愛用した。"), {"ギブソン・レスポール": 1})

    def test_slug(self):
        self.assertEqual([gear.slug(x) for x in ("Jimi Hendrix", "B.B. King", "Ali Farka Touré", "Keb' Mo'")],
                         ["jimi-hendrix", "bb-king", "ali-farka-toure", "keb-mo"])


if __name__ == "__main__":
    unittest.main()
