"""指示書 071 の D: 代表曲のデータ（scripts/songs.py）。ListenBrainz には取りに行かない（質問1への回答）"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import songs  # noqa: E402

A = "a1"


class Titles(unittest.TestCase):
    def test_clean(self):
        for raw, want in [("Let It Be - Remastered 2009", "Let It Be"), ("Hey Jude (2015 Mix)", "Hey Jude"), ("Help! [Live at the BBC]", "Help!"),
                          ("Imagine - Live", "Imagine"), ("Yesterday (Remastered 2009) - Mono", "Yesterday"), ("Mix Tape", "Mix Tape")]:
            self.assertEqual(songs.clean_title(raw), want, raw)


class Run(unittest.TestCase):
    G = {"nodes": [{"id": "low", "pop": 1}, {"id": A, "pop": 9}, {"id": "mid", "pop": 5}]}

    def test_playlist_only_and_on_board(self):
        lists = {A: [{"t": "Jailhouse Rock", "from": "playlist"}, {"t": "Jailhouse Rock - Remastered", "from": "playlist"}, {"t": "Hound Dog", "from": "playlist"},
                     {"t": "Love Me Tender", "from": "playlist"}, {"t": "Suspicious Minds", "from": "playlist"}],
                 "gone": [{"t": "X", "from": "playlist"}]}
        data = songs.run(self.G, lists=lists, today="2026-12-29")
        self.assertEqual([x["t"] for x in data["songs"][A]], ["Jailhouse Rock", "Hound Dog", "Love Me Tender"], "同じ曲は1つ、3曲まで")
        self.assertNotIn("gone", data["songs"], "黒板にいない人は出さない")
        self.assertNotIn("done", data, "ListenBrainz の進み具合はもう持たない")

    def test_no_network(self):
        src = (Path(songs.__file__)).read_text(encoding="utf-8")
        for w in ["urllib", "listenbrainz.org", "requests"]:
            self.assertNotIn(w, src, "ネットにはつながない")

    def test_real_playlists(self):
        import json
        g = json.loads(songs.GRAPH.read_text(encoding="utf-8"))
        data = songs.run(g)
        self.assertGreater(len(data["songs"]), 0)
        for v in data["songs"].values():
            self.assertLessEqual(len(v), songs.PER)


if __name__ == "__main__":
    unittest.main()
