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



def member(own, band, active=None, birth=1990, own_wd=None):
    """バンドに在籍した個人の年（指示書 067 の決まり）。own は本人の MusicBrainz の年、band はバンドの年"""
    d = {"mb": "m", "human": True, "birth": birth, "active": active}
    return build.decide_since("Q", d, [], {"m": own, "b": band}, {"Q": own_wd} if own_wd else {},
                              {"m": ["b"]}, {}, {}, {}, {})


class Members(unittest.TestCase):
    def test_band_from_age_ten_counts(self):
        # 活動開始が分からず、子ども（11歳）のころにグループで盤を出した人は、グループの年になる
        self.assertEqual(member(1972, 1969, birth=1958), (1969, "release"))

    def test_band_before_age_ten_does_not_count(self):
        self.assertEqual(member(1990, 1966, birth=1958)[0], 1990)

    def test_joined_later_keeps_active_year(self):
        # すでに盤を出していたグループにあとから入った人は、10年を超えて後のソロの年を使わない
        self.assertEqual(member(2025, 1997, active=2008, birth=1996, own_wd=2025), (2008, "active"))

    def test_joined_later_but_solo_within_ten_years(self):
        self.assertEqual(member(2016, 1997, active=2008, birth=1996, own_wd=2016), (2016, "release"))

    def test_without_band_solo_year_is_used(self):
        # 在籍バンドのない人には広げない（最初の盤の年のまま）
        d = {"mb": "m", "human": True, "birth": 1934, "active": 1956}
        self.assertEqual(build.decide_since("Q", d, [], {"m": 1967}, {"Q": 1967}, {}, {}, {}, {}, {}), (1967, "release"))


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
        # 検索のやり方（指示書 066）でまだ取っていない人を有名な順に取り、印 search を付ける。
        # 取ってある人（searched）は、アルバムの一覧がないときだけ一覧を取る（年は取り直さない）
        seen, lists, saved = [], [], {}
        details = {q: {"mb": q, "sitelinks": s} for q, s in (("new", 1), ("old", 9), ("done", 5))}
        details["done"]["albums"] = [{"t": "x"}]  # Wikidata にアルバムがある人は、一覧を取らない
        cache = {"first": {"old": 1990, "done": 1980}, "full": ["done"], "search": ["done"]}
        with mock.patch.object(collect, "load", lambda *a: cache), \
                mock.patch.object(collect, "save", lambda n, v: saved.update(v)), \
                mock.patch.object(collect.time, "sleep"), \
                mock.patch.object(collect, "first_release_year_search", lambda m, **k: seen.append(m) or 1970), \
                mock.patch.object(collect, "first_release_year", lambda m, albums=None: lists.append(m) or 1960):
            collect.collect_first_releases(details, refresh=0)
        self.assertEqual(seen, ["old", "new"])
        self.assertEqual(lists, ["old", "new"])
        self.assertEqual(saved["search"], ["done", "new", "old"])
        # 1日目は、取った年を search_first に残すだけで、黒板に出る年（first）は変えない
        self.assertEqual(saved["first"], {"old": 1990, "done": 1980})
        self.assertEqual(saved["search_first"], {"old": 1970, "new": 1970})

    def test_applies_when_not_shadow(self):
        saved = {}
        details = {"a": {"mb": "a", "sitelinks": 1, "albums": [{"t": "x"}]}}
        cache = {"first": {"a": 1980}, "search": []}
        with mock.patch.object(collect, "load", lambda *a: cache), \
                mock.patch.object(collect, "save", lambda n, v: saved.update(v)), \
                mock.patch.object(collect.time, "sleep"), mock.patch.object(collect, "MB_SEARCH_SHADOW", False), \
                mock.patch.object(collect, "first_release_year_search", lambda m, **k: 1975):
            collect.collect_first_releases(details, refresh=0)
        self.assertEqual(saved["first"], {"a": 1975})

    def test_no_query_after_deadline(self):
        # 時間の上限を過ぎたら、1人の途中でも次の問い合わせをしない
        asked = []
        with mock.patch.object(collect, "MB_SEARCH_DEADLINE", 1.0), \
                mock.patch.object(collect, "http_json", lambda *a, **k: asked.append(1)):
            with self.assertRaises(TimeoutError):
                collect.mb_search("q", sleep=lambda s: None)
        self.assertEqual(asked, [])

    def test_stops_early_when_refused(self):
        # 3人続けて断られ続けたら、その日は打ち切る（あとの人には問い合わせない）
        asked = []
        details = {q: {"mb": q, "sitelinks": 10 - i, "albums": [{"t": "x"}]} for i, q in enumerate("abcde")}
        cache = {"first": {}, "search": []}

        def refuse(m, **k):
            asked.append(m)
            raise RuntimeError("HTTP Error 503")
        with mock.patch.object(collect, "load", lambda *a: cache), mock.patch.object(collect, "save", lambda n, v: None), \
                mock.patch.object(collect.time, "sleep"), mock.patch.object(collect, "first_release_year_search", refuse):
            collect.collect_first_releases(details, refresh=0)
        self.assertEqual(asked, ["a", "b", "c"])

    def test_keeps_old_year_when_refused(self):
        # 断られ続けた人は、前の年のまま（一度に空にしない）。印も付けない
        saved = {}
        details = {"a": {"mb": "a", "sitelinks": 1, "albums": [{"t": "x"}]}}
        cache = {"first": {"a": 1980}, "search": []}

        def refuse(m, **k):
            raise RuntimeError("HTTP Error 503")
        with mock.patch.object(collect, "load", lambda *a: cache), \
                mock.patch.object(collect, "save", lambda n, v: saved.update(v)), \
                mock.patch.object(collect.time, "sleep"), \
                mock.patch.object(collect, "first_release_year_search", refuse):
            collect.collect_first_releases(details, refresh=0)
        self.assertEqual(cache["first"]["a"], 1980)
        self.assertEqual(saved, {})  # 1人も取れなかった回は保存しない


def fake_engine(releases, refuse=0):
    """MusicBrainz の盤の検索の作り物。公式・種類・除外・日付の上限で絞り、100件まで返す。
    refuse 回だけ、最初に断る（503）"""
    state = {"refuse": refuse, "calls": 0}

    def call(url, params, retries=1):
        assert url.endswith("/release")
        state["calls"] += 1
        if state["refuse"] > 0:
            state["refuse"] -= 1
            raise RuntimeError("HTTP Error 503: Service Unavailable")
        q = params["query"]
        before = q.rsplit("TO ", 1)[1].split("-")[0]
        hits = []
        for r in releases:
            rg = r["release-group"]
            if r["status"] != "Official" or rg["primary-type"] not in ("Album", "Single", "EP"):
                continue
            if set(rg.get("secondary-types", [])) & set(collect.MB_SKIP_SECONDARY):
                continue
            if not r.get("date") or r["date"][:4] > before:
                continue
            hits.append(r)
        # 関係の深い順（ここでは新しい順）に100件まで。古い盤が後ろに来るようにする
        hits.sort(key=lambda r: r["date"], reverse=True)
        return {"count": len(hits), "releases": hits[:100]}
    return call, state


def rel(date, status="Official", primary="Album", secondary=()):
    return {"date": date, "status": status, "release-group": {"primary-type": primary, "secondary-types": list(secondary)}}


class Search(unittest.TestCase):
    def run_search(self, releases, refuse=0):
        call, state = fake_engine(releases, refuse)
        collect.MB_SEARCH_COUNT["queries"] = 0
        with mock.patch.object(collect, "http_json", call):
            y = collect.first_release_year_search("x", sleep=lambda s: None, this_year=2026)
        return y, state["calls"]

    def test_official_release_found(self):
        # デモ（1988）と公式でない盤（1990）は数えず、公式なアルバム（1996）が最初
        rs = [rel("1988-01-01", secondary=["Demo"]), rel("1990-05-01", status="Promotion"), rel("1996-11-12"), rel("1999-02-23")]
        self.assertEqual(self.run_search(rs)[0], 1996)

    def test_no_official_release(self):
        rs = [rel("1990-05-01", status="Bootleg"), rel("1991-01-01", secondary=["Live"])]
        self.assertEqual(self.run_search(rs), (None, 1))

    def test_year_only_date(self):
        # 日付が年だけの盤も、その年として数える。日付のない盤は数えない
        rs = [rel("1965"), rel(""), rel("1967-06-01")]
        self.assertEqual(self.run_search(rs)[0], 1965)

    def test_refused_then_retried(self):
        rs = [rel("1971-03-01"), rel("1975-01-01")]
        y, calls = self.run_search(rs, refuse=2)
        self.assertEqual(y, 1971)
        self.assertEqual(calls, 3)  # 2回断られて、同じ問い合わせを3回目で取れた

    def test_refused_too_many_times_raises(self):
        with self.assertRaises(RuntimeError):
            self.run_search([rel("1971-03-01")], refuse=collect.MB_SEARCH_GIVE_UP)

    def test_many_releases_need_few_queries(self):
        # 盤が1,000枚ある人でも、数回で最初の年が決まる（作り物は新しい順に返す、いちばん不利な並び）
        rs = [rel(f"{1962 + (i % 60)}-01-01") for i in range(1000)] + [rel("1961-10-01", primary="Single")]
        y, calls = self.run_search(rs)
        self.assertEqual(y, 1961)
        self.assertLessEqual(calls, 7)

    def test_most_people_need_one_query(self):
        # 公式な盤が100枚以下の人は、1回で決まる
        y, calls = self.run_search([rel(f"{2000 + i % 20}-03-01") for i in range(80)])
        self.assertEqual((y, calls), (2000, 1))

    def test_query_asks_official_and_types(self):
        q = collect.search_query("abc", 1970)
        for part in ("arid:abc", "status:official", "primarytype:(album OR single OR ep)", '"demo"', "date:[* TO 1970-12-31]"):
            self.assertIn(part, q)


if __name__ == "__main__":
    unittest.main()
