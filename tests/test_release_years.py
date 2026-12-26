"""最初のリリース年の取り方（collect.py）と、2つの出どころからの選び方（build.py）。"""
import sys
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import build  # noqa: E402
import collect  # noqa: E402


def since(mb, wd, active):
    d = {"mb": "m", "active": active}
    return build.decide_since("Q", d, [], {"m": mb}, {"Q": wd}, {}, {}, {}, {}, {})[0]


class Choose(unittest.TestCase):
    def test_one_year_apart_uses_musicbrainz(self):
        self.assertEqual(since(1983, 1982, 1981), 1983)

    def test_musicbrainz_long_before_active_is_ignored(self):
        self.assertEqual(since(1956, 1962, 1962), 1962)

    def test_only_one_source(self):
        self.assertEqual(since(None, 1962, 1960), 1962)


class Fetch(unittest.TestCase):
    def test_reads_past_300(self):
        def page(url, params, retries=1):
            self.assertGreater(retries, 1)  # 断られたページは取り直す
            o = params["offset"]
            n = 100 if o < 400 else 20
            y = "1963" if o == 400 else "1990"
            return {"release-groups": [{"first-release-date": y}] * n, "release-group-count": 420}
        with mock.patch.object(collect, "http_json", page), mock.patch.object(collect.time, "sleep"):
            self.assertEqual(collect.first_release_year("x"), 1963)

    def test_order_and_mark(self):
        seen, saved = [], {}
        details = {q: {"mb": q, "sitelinks": s} for q, s in (("new", 1), ("old", 9), ("done", 5))}
        cache = {"first": {"old": 1990, "done": 1980}, "full": ["done"]}
        with mock.patch.object(collect, "load", lambda *a: cache), \
                mock.patch.object(collect, "save", lambda n, v: saved.update(v)), \
                mock.patch.object(collect.time, "sleep"), \
                mock.patch.object(collect, "first_release_year", lambda m, albums=None: seen.append(m) or 1970):
            collect.collect_first_releases(details, refresh=0)
        self.assertEqual(seen, ["old", "new", "done"])  # done は年が済んでいるが、アルバムがまだ
        self.assertEqual(saved["full"], ["done", "new", "old"])


if __name__ == "__main__":
    unittest.main()
