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

    def test_history_stays_in_order_and_on_music(self):
        body = ("x\n== 来歴 ==\n2001年、最初のアルバムを発表して注目された。\n2019年、あとから当時を振り返る番組に出演した。\n"
                "2005年、海外でも演奏し、作品も発表した。\n2008年、市の広報大使に選ばれて活動した。\n11月2日、大きな催しに出演したことがある。\n2012年、新しい作品を発表した。")
        self.assertEqual([x[:4] for x in bio.digest(body)["h"]], ["2001", "2005", "2012"])

    def test_sound_is_picked_from_the_history(self):
        self.assertEqual(bio.digest("四人組。\n== 来歴 ==\nブルースに強く影響を受けた、重いギターの音で知られるようになった。")["m"],
                         "ブルースに強く影響を受けた、重いギターの音で知られるようになった。")

    def test_sentence_that_needs_the_one_before_is_not_picked(self):
        self.assertNotIn("m", bio.digest("四人組。\n== 来歴 ==\nだが、音楽性の違いが表面化して、ギターの担当が抜けていった。\n映画のサウンドトラックに曲を提供して話題になった。"))

    def test_group_article_is_not_the_person(self):
        band = {"id": "b", "name": "Blue Band", "ja": "ブルー・バンド"}
        adj = [("member", "in", band)]
        g = lambda name, text: bio.group_page({"id": "p", "name": name}, "u", text, adj, {"b": ("w", 0)}, {"w": {"s": "日本語の説明。"}})
        self.assertEqual(g("山田 花子", "ブルー・バンド（Blue Band）は、日本のバンド。山田花子が歌う。"), ["ブルー・バンド", "日本語の説明。"])
        self.assertEqual(g("山田 花子", "山田花子は、ブルー・バンドの歌手。"), [])
        self.assertEqual(g("Debbie Doe", "Deborah Doe is the bassist of Blue Band."), [])

    def test_board_summary(self):
        n = {"id": "p", "name": "P", "human": True, "rooms": ["rock"], "genres": ["blues rock"], "jp": 1}
        self.assertEqual(bio.board_summary(n, [("member", "in", {"id": "b", "name": "B"})], "", {"rock": "ロック"}),
                         "Pは、日本のロックのミュージシャン。Bのメンバーとして活動。ジャンルは blues rock。")

    def test_english_sentences(self):
        self.assertEqual(bio.sentences("Dr. John was born in 1941. He played piano."), ["Dr. John was born in 1941.", "He played piano."])

    def test_shard(self):
        self.assertEqual(bio.shard("070d193a-845c-479f-980e-bef15710653e"), "07")
        self.assertEqual(bio.shard("x:a"), "13")


if __name__ == "__main__":
    unittest.main()
