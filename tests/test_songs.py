"""指示書 071 の D: 代表曲のデータ（scripts/songs.py）"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import songs  # noqa: E402

A = "a1"


def rec(name, arts=(A,), rid="r"):
    return {"recording_name": name, "artist_mbids": list(arts), "recording_mbid": rid}


class Titles(unittest.TestCase):
    def test_clean(self):
        for raw, want in [("Let It Be - Remastered 2009", "Let It Be"), ("Hey Jude (2015 Mix)", "Hey Jude"), ("Help! [Live at the BBC]", "Help!"),
                          ("Imagine - Live", "Imagine"), ("Yesterday (Remastered 2009) - Mono", "Yesterday"), ("Mix Tape", "Mix Tape")]:
            self.assertEqual(songs.clean_title(raw), want, raw)

    def test_pick_merges_versions_and_own_songs_only(self):
        got = songs.pick([rec("Let It Be - Remastered 2009", rid="1"), rec("Let It Be (Live)", rid="2"), rec("Feat", arts=(A, "b")),
                          rec("Other", arts=("b",)), rec("Hey Jude"), rec("Help!"), rec("Yesterday")], A)
        self.assertEqual([x["t"] for x in got], ["Let It Be", "Hey Jude", "Help!"])
        self.assertEqual(got[0]["rec"], "1")


class Run(unittest.TestCase):
    G = {"nodes": [{"id": "low", "pop": 1}, {"id": A, "pop": 9}, {"id": "mid", "pop": 5}]}

    def run_with(self, fetcher, old=None, budget=900):
        clock = [0.0]
        return songs.run(self.G, old or {}, budget=budget, fetcher=fetcher, now=lambda: clock[0], sleep=lambda s: clock.__setitem__(0, clock[0] + s), today="2026-12-29")

    def test_famous_first_and_keeps_old(self):
        order = []

        def f(mbid):
            order.append(mbid)
            return [rec("Song", arts=(mbid,))]
        data, n, _ = self.run_with(f, old={"songs": {"gone": [{"t": "X"}]}, "done": []})
        self.assertEqual(order, [A, "mid", "low"])
        self.assertEqual(n, 3)
        self.assertNotIn("gone", data["songs"], "黒板にいない人は残さない")
        self.assertEqual(data["songs"][A], [{"t": "Song", "rec": "r"}])
        # 2回目は調べた人を飛ばし、前の曲を残す
        data2, n2, _ = self.run_with(lambda m: self.fail("もう調べた"), old=data)
        self.assertEqual(n2, 0)
        self.assertEqual(data2["songs"][A], data["songs"][A])

    def test_stops_when_refused_or_key(self):
        for code_msg in ["断られた", "鍵"]:
            calls = []

            def f(mbid, m=code_msg):
                calls.append(mbid)
                raise songs.Stop(m)
            data, n, msg = self.run_with(f)
            self.assertEqual(len(calls), 1, "1回断られたら、その日はやめる")
            self.assertEqual(n, 0)
            self.assertIn(code_msg, msg)

    def test_budget(self):
        clock = [0.0]

        def f(mbid):
            clock[0] += 500
            return []
        _, n, msg = songs.run(self.G, {}, budget=900, fetcher=f, now=lambda: clock[0], sleep=lambda s: None, today="x")
        self.assertEqual(n, 2)
        self.assertIn("15分", msg)

    def test_playlist_first(self):
        lists = {A: [{"t": "Jailhouse Rock", "from": "playlist"}]}
        out = songs.merge({}, lists, {A: [{"t": "Jailhouse Rock - Remastered", "rec": "1"}, {"t": "Hound Dog", "rec": "2"}]})
        self.assertEqual([x["t"] for x in out[A]], ["Jailhouse Rock", "Hound Dog"])


if __name__ == "__main__":
    unittest.main()
