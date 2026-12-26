"""scripts/news_auto.py と、自動の記事を合わせる news.py の部分の確認（指示書 057）。
python -m unittest tests/test_news_auto.py で動かす（ネットには行かない）"""
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import news  # noqa: E402
import news_auto as na  # noqa: E402

TODAY = "2026-12-26"
SINCE = "2026-11-26"
BAND = {"id": "b1", "mbid": "b1", "name": "Test Band", "ja": "テスト・バンド"}
SOLO = {"id": "s1", "mbid": "s1", "name": "Solo Singer"}


def rg(**kw):
    r = {"id": "rg1", "title": "New Album", "primary-type": "Album", "secondary-types": [],
         "first-release-date": "2026-12-20", "artist-credit": [{"name": "Test Band", "artist": {"id": "b1", "name": "Test Band"}}]}
    r.update(kw)
    return r


class Releases(unittest.TestCase):
    by = {"b1": BAND, "s1": SOLO}

    def rows(self, *groups):
        return na.release_rows(list(groups), self.by, SINCE, TODAY, TODAY)

    def test_album_and_ep_make_fixed_japanese(self):
        r = self.rows(rg(), rg(id="rg2", title="Small", **{"primary-type": "EP"}))
        self.assertEqual([x["headline"] for x in r], ["テスト・バンド、アルバム『New Album』を発売", "テスト・バンド、EP『Small』を発売"])
        self.assertEqual(r[0]["source_url"], "https://musicbrainz.org/release-group/rg1")
        self.assertEqual(r[0]["artist_id"], "b1")
        self.assertIn("2026年12月20日", r[0]["summary"])
        # 日本語名がない人は英語名
        self.assertEqual(self.rows(rg(**{"artist-credit": [{"artist": {"id": "s1"}}]}))[0]["headline"], "Solo Singer、アルバム『New Album』を発売")

    def test_skips_what_should_not_be_news(self):
        self.assertEqual(self.rows(
            rg(**{"secondary-types": ["Live"]}), rg(**{"secondary-types": ["Compilation"]}),
            rg(**{"primary-type": "Single"}),
            rg(**{"first-release-date": "2026-12"}), rg(**{"first-release-date": "2027-01-10"}),  # 月だけ、先の日
            rg(**{"first-release-date": "2026-10-01"}),  # 30日より前
            rg(**{"artist-credit": [{"artist": {"id": "zz"}}, {"artist": {"id": "b1"}}]}),  # 黒板の人は客演だけ
            rg(title="")), [])

    def test_pages_and_gives_up_after_five_refusals(self):
        nodes = [{"id": f"n{i}", "mbid": f"n{i}", "name": f"N{i}"} for i in range(na.MB_CHUNK + 1)]
        calls = []

        def fetch(url):
            calls.append(url)
            if len(calls) == 1:
                return {"count": 101, "release-groups": [rg(id="a", **{"artist-credit": [{"artist": {"id": "n0"}}]})] * 100}
            if len(calls) == 2:
                return {"count": 101, "release-groups": [rg(id="b", **{"artist-credit": [{"artist": {"id": "n0"}}]})]}
            return {"count": 0, "release-groups": []}
        rows = na.fetch_releases(nodes, TODAY, fetch=fetch, sleep=lambda s: None)
        self.assertEqual(len(calls), 3, "2ページ目と、2つ目の人のまとまり")
        self.assertIn("offset=100", calls[1])
        self.assertEqual({r["id"] for r in rows}, {"auto-mb-a", "auto-mb-b"})

        def broken(url):
            raise RuntimeError("503")
        many = [{"id": f"n{i}", "mbid": f"n{i}"} for i in range(na.MB_CHUNK * 6)]
        with self.assertRaises(RuntimeError):
            na.fetch_releases(many, TODAY, fetch=broken, sleep=lambda s: None)


class RunAndMerge(unittest.TestCase):
    def test_one_broken_source_does_not_stop_others(self):
        def bad(nodes, today):
            raise RuntimeError("止まった")

        def good(nodes, today):
            return [{"id": "auto-x", "source_name": "Good"}]
        state = {}
        rows, done, counts = na.run({"悪い": bad, "良い": good}, [], TODAY, state)
        self.assertEqual([r["id"] for r in rows], ["auto-x"])
        self.assertEqual(counts, {"悪い": None, "良い": 1})
        self.assertEqual(state["悪い"]["fails"], 1)
        for _ in range(2):
            na.run({"悪い": bad}, [], TODAY, state)
        self.assertIn("悪い: 3日続けて取れていない", na.status_md(state, TODAY))
        self.assertNotIn("良い", na.status_md(state, TODAY))
        na.run({"悪い": good}, [], TODAY, state)
        self.assertIn("なし", na.status_md(state, TODAY), "取れたら消える")

    def test_merge_keeps_rows_of_failed_source_and_drops_old(self):
        old = [{"id": "auto-mb-1", "date": "2026-12-01", "source_name": "MusicBrainz"},
               {"id": "auto-x-1", "date": "2026-12-01", "source_name": "X"},
               {"id": "auto-x-0", "date": "2026-09-01", "source_name": "X"}]
        new = [{"id": "auto-mb-2", "date": "2026-12-20", "source_name": "MusicBrainz"}]
        got = {r["id"] for r in na.merge(old, new, {"MusicBrainz"}, TODAY)}
        self.assertEqual(got, {"auto-mb-2", "auto-x-1"})


def art(**kw):
    r = {c: "" for c in news.A_COLS}
    r.update(id="auto-mb-1", date="2026-12-20", kind="新譜", artist="Test Band", artist_id="b1",
             headline="テスト・バンド、アルバム『New Album』を発売",
             summary="テスト・バンドが2026年12月20日、アルバム『New Album』を出した。MusicBrainz の記録から自動で作った記事。",
             source_name="MusicBrainz", source_url="https://musicbrainz.org/release-group/rg1", checked_at=TODAY)
    r.update(kw)
    return r


class NewsJoin(unittest.TestCase):
    nodes = {"b1": BAND, "s1": SOLO}

    def test_human_article_wins_for_same_event(self):
        human = art(id="h-1", date="2026-12-18", headline="人が書いた見出し")
        self.assertEqual(news.drop_dupes([art()], [human]), [])
        self.assertEqual(len(news.drop_dupes([art()], [art(id="h-2", kind="ツアー")])), 1, "種類が違えば別の出来事")
        self.assertEqual(len(news.drop_dupes([art()], [art(id="h-3", date="2026-11-01")])), 1, "日が離れていれば別")
        self.assertEqual(len(news.drop_dupes([art(), art(id="auto-mb-2", date="2026-12-21")], [])), 1, "自動どうしも1本")

    def test_bad_auto_rows_are_left_out(self):
        good, bad = news.good_auto([art(), art(id="auto-mb-2", artist_id="nobody"), art(id="x-1"),
                                    art(id="auto-mb-3", kind="ゴシップ"), art(id="auto-mb-4", source_url="")], self.nodes)
        self.assertEqual([r["id"] for r in good], ["auto-mb-1"])
        self.assertEqual(len(bad), 4)

    def test_build_marks_auto(self):
        out = news.build([], [], [], self.nodes, None, None, [art()])
        self.assertEqual(out["articles"][0]["auto"], 1)
        self.assertEqual(out["articles_checked_at"], "", "人が書いた記事の確認日だけを出す")


if __name__ == "__main__":
    unittest.main()
