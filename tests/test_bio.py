"""解説の土台（scripts/bio.py）のまとめ方。"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import bio  # noqa: E402

BODY = """試験バンド（）は、日本のロックバンド。1990年に結成。「歌。と、音」を大事にする。[要出典]

== 来歴 ==
=== 結成 ===
1990年に大阪で結成された四人組のバンドで、はじめは別の名前だった。二文目は入らない。
メンバー
=== 活動 ===
1995年、アルバムを発表して全国で知られるようになった。
2001年、ドラムが逮捕されて活動を休んだ。
2010年、新しい編成でアルバムを発表し、海外でも演奏した。
=== 私生活 ===
2011年に結婚したことを公表し、多くの人から祝福された。
== 音楽性 ==
速い曲と、静かな曲を行き来する作風で、ギターを何本も重ねる。
== ディスコグラフィ ==
1991年に発売された最初のアルバムは、いまも聴かれている名盤である。
"""


class Digest(unittest.TestCase):
    def test_digest(self):
        d = bio.digest(BODY)
        self.assertEqual(d["s"], "試験バンドは、日本のロックバンド。1990年に結成。「歌。と、音」を大事にする。")
        self.assertEqual(d["h"], ["1990年に大阪で結成された四人組のバンドで、はじめは別の名前だった。",
                                  "1995年、アルバムを発表して全国で知られるようになった。",
                                  "2010年、新しい編成でアルバムを発表し、海外でも演奏した。"])
        self.assertEqual(d["m"], "速い曲と、静かな曲を行き来する作風で、ギターを何本も重ねる。")

    def test_steps_reach_the_end(self):
        body = "x\n== 来歴 ==\n" + "\n".join(f"{y}年、この年にも大きな出来事があり、みんなが喜んだ。" for y in range(1980, 2020))
        h = bio.digest(body)["h"]
        self.assertEqual(len(h), bio.STEPS)
        self.assertTrue(h[0].startswith("1980") and h[-1].startswith("2019"))

    def test_english_sentences(self):
        self.assertEqual(bio.sentences("Dr. John was born in 1941. He played piano."), ["Dr. John was born in 1941.", "He played piano."])

    def test_shard(self):
        self.assertEqual(bio.shard("070d193a-845c-479f-980e-bef15710653e"), "07")
        self.assertEqual(bio.shard("x:a"), "13")


if __name__ == "__main__":
    unittest.main()
