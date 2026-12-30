"""機材のページへのリンク（scripts/gear.py）"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import gear  # noqa: E402


class Gear(unittest.TestCase):
    def test_slug(self):
        self.assertEqual([gear.slug(x) for x in ("Jimi Hendrix", "B.B. King", "Ali Farka Touré", "Keb' Mo'")],
                         ["jimi-hendrix", "bb-king", "ali-farka-toure", "keb-mo"])

    def test_sitemap_index(self):
        pages = {gear.SITEMAP: "<loc>https://equipboard.com/s1.xml.gz</loc>",
                 "https://equipboard.com/s1.xml.gz": "<loc>https://equipboard.com/pros/jimi-hendrix</loc><loc>https://equipboard.com/pros/x/items</loc>"}
        with mock.patch.object(gear, "get", pages.__getitem__), mock.patch.object(gear.time, "sleep"):
            self.assertEqual(gear.equipboard_names(), {"jimi-hendrix"})


if __name__ == "__main__":
    unittest.main()
