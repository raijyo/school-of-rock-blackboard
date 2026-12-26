"""リクエストされた人の中身が薄くならないための決め方（LOSTAGE。2026-12-26）。"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import about  # noqa: E402
import build  # noqa: E402
import collect  # noqa: E402


class Albums(unittest.TestCase):
    def test_order_of_sources(self):
        d = {"mb": "m", "albums": [{"en": "W", "year": 2000}]}
        mb = {"m": [{"t": "M", "y": 1999}]}
        self.assertEqual(build.albums_for("Q", d, {"Q": [{"t": "H", "y": 1}]}, mb)[0]["t"], "H")
        self.assertEqual(build.albums_for("Q", d, {}, mb)[0]["t"], "W")
        self.assertEqual(build.albums_for("Q", {"mb": "m"}, {}, mb)[0]["t"], "M")
        self.assertEqual(build.albums_for("Q", {"mb": "x"}, {}, mb), [])

    def test_musicbrainz_albums_only_originals_oldest_first(self):
        rg = lambda t, y, p="Album", s=(): {"title": t, "first-release-date": y, "primary-type": p, "secondary-types": list(s)}
        page = {"release-groups": [rg("b", "2007-01"), rg("a", "2006"), rg("single", "2004", "Single"),
                                   rg("live", "2005", s=["Live"])], "release-group-count": 4}
        got = []
        with mock.patch.object(collect, "http_json", lambda *a, **k: page):
            self.assertEqual(collect.first_release_year("x", got), 2004)
        self.assertEqual(got, [{"t": "a", "y": 2006}, {"t": "b", "y": 2007}])

    def test_fetch_once_requested_first(self):
        details = {"1": {"mb": "a", "sl": 9}, "2": {"mb": "b", "sl": 1, "request": True},
                   "3": {"mb": "c", "albums": [{"en": "x"}]}, "4": {"mb": "d"}}
        self.assertEqual(collect.albums_missing({"albums": {"d": []}}, details), ["b", "a"])


class Japanese(unittest.TestCase):
    def test_marks_only_when_sure(self):
        nodes = [{"id": "j1", "jp": 1}, {"id": "j2", "jp": 1}, {"id": "ng", "name": "Number Girl"},
                 {"id": "tamio", "name": "奥田民生"}, {"id": "kevin", "name": "Kevin Shields"},
                 {"id": "us", "name": "X", "area": "na"}, {"id": "idol", "name": "Hanako"},
                 {"id": "damo", "name": "Damo"}, {"id": "can", "name": "Can", "area": "eu"}, {"id": "list", "name": "GEZAN"}]
        e = lambda s, t, k="similar": {"s": s, "t": t, "type": k}
        edges = [e("ng", "j1"), e("j2", "ng"), e("tamio", "j1"), e("kevin", "j1"), e("us", "j1"), e("us", "j2"),
                 e("idol", "j1", "member"), e("damo", "can", "member"), e("damo", "j1", "member"), e("list", "us")]
        self.assertEqual({n["id"] for n in build.mark_japanese(nodes, edges, {"gezan"})}, {"ng", "tamio", "idol", "list"})


    def test_abroad(self):
        nodes = [{"id": "damo", "name": "Damo", "jp": 1, "human": True}, {"id": "can", "name": "Can", "area": "eu"},
                 {"id": "steve", "name": "Steve", "jp": 1}, {"id": "kid", "name": "Kid", "jp": 1, "human": True}, {"id": "akb", "jp": 1, "area": "as"}]
        m = lambda s, t: {"s": s, "t": t, "type": "member"}
        build.mark_abroad(nodes, [m("can", "damo"), m("akb", "kid")], {"steve"})
        self.assertEqual({n["id"] for n in nodes if n.get("abroad")}, {"damo", "steve"})


class About(unittest.TestCase):
    def test_more_from_history_and_style_only(self):
        body = ("冒頭。\n\n== メンバー ==\nこれはメンバーの説明なので、絶対に入れてはいけない長い文である。\n"
                "== 来歴 ==\n=== 結成 ===\n2001年の秋に、奈良県で兄弟を中心に結成された四人組のバンドである。\n短い行\n"
                "=== 死去 ===\nこの節は、入れてはいけない内容の、とても長い説明の文になっている。\n"
                "== ディスコグラフィ ==\nこれは作品の一覧なので、絶対に入れてはいけない長い文である。")
        self.assertEqual(about.more_from(body), "2001年の秋に、奈良県で兄弟を中心に結成された四人組のバンドである。")


if __name__ == "__main__":
    unittest.main()
