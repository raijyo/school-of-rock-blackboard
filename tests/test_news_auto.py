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

    def test_pages_and_gives_up_after_repeated_refusals(self):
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
        tries = []
        with self.assertRaises(RuntimeError):
            na.fetch_releases(many, TODAY, fetch=lambda u: (tries.append(u), broken(u)), sleep=lambda s: None)
        self.assertEqual(len(tries), na.MB_GIVE_UP, "続けて断られた回数でやめる")

    def test_waits_and_retries_the_same_chunk_when_busy(self):
        # 2026-12-27 の毎日の更新で、最初のまとまりから 503 が続いて新譜が0件になった。待って同じまとまりを取り直す
        nodes = [{"id": f"n{i}", "mbid": f"n{i}", "name": f"N{i}"} for i in range(na.MB_CHUNK * 2)]
        calls, waits = [], []

        def fetch(url):
            calls.append(url)
            if len(calls) in (1, 2, 4):  # 1つ目のまとまりは2回断られ、2つ目は1回断られる
                raise RuntimeError("HTTP Error 503")
            n = "n0" if len(calls) == 3 else f"n{na.MB_CHUNK}"
            return {"count": 1, "release-groups": [rg(id=f"g{len(calls)}", **{"artist-credit": [{"artist": {"id": n}}]})]}
        rows = na.fetch_releases(nodes, TODAY, fetch=fetch, sleep=waits.append)
        self.assertEqual(len(calls), 5)
        self.assertEqual(calls[0], calls[2], "断られたまとまりを、そのまま取り直す")
        self.assertEqual({r["id"] for r in rows}, {"auto-mb-g3", "auto-mb-g5"})
        self.assertIn(na.MB_BACKOFF, waits)
        self.assertIn(na.MB_BACKOFF * 2, waits, "続けて断られると長く待つ")


    def test_stops_at_time_limit(self):
        # 取れたり断られたりが交互に続いても、時間の上限でやめる（手順ごと止められて記事や訃報が消えないように）
        nodes = [{"id": f"n{i}", "mbid": f"n{i}", "name": f"N{i}"} for i in range(na.MB_CHUNK * 50)]
        clock, calls = [0.0], []

        def fetch(url):
            calls.append(url)
            clock[0] += 120
            if len(calls) % 2:
                raise RuntimeError("HTTP Error 503")
            return {"count": 0, "release-groups": []}
        with self.assertRaises(RuntimeError) as e:
            na.fetch_releases(nodes, TODAY, fetch=fetch, sleep=lambda s: None, now=lambda: clock[0])
        self.assertIn("時間", str(e.exception))
        self.assertLessEqual(clock[0], na.MB_BUDGET + 240)


def wd(q, death, birth="", bprec="11"):
    b = {"item": {"value": f"http://www.wikidata.org/entity/{q}"}, "death": {"value": f"{death}T00:00:00Z"}}
    if birth:
        b["birth"], b["bprec"] = {"value": f"{birth}T00:00:00Z"}, {"value": bprec}
    return b


class Deaths(unittest.TestCase):
    by = {"Q1": {"id": "p1", "qid": "Q1", "name": "Old Singer", "ja": "オールド・シンガー"}, "Q2": {"id": "p2", "qid": "Q2", "name": "Two Dates"}}

    def rows(self, *b):
        return na.death_rows(list(b), self.by, SINCE, TODAY, TODAY)

    def test_name_date_age_only(self):
        r = self.rows(wd("Q1", "2026-12-10", "1950-12-11"))[0]
        self.assertEqual(r["headline"], "オールド・シンガーさん死去")
        self.assertEqual(r["summary"], "オールド・シンガーさんが2026年12月10日に亡くなった。75歳。Wikidata の記録（出典つき）から自動で作った記事。")
        self.assertEqual((r["kind"], r["artist_id"], r["source_url"]), ("訃報", "p1", "https://www.wikidata.org/wiki/Q1"))

    def test_no_age_without_exact_birthday(self):
        r = self.rows(wd("Q1", "2026-12-10", "1950-01-01", bprec="9"))[0]
        self.assertNotIn("歳", r["summary"])

    def test_skips_unsure_and_outside(self):
        self.assertEqual(self.rows(wd("Q2", "2026-12-01"), wd("Q2", "2026-12-02")), [], "亡くなった日が2つある")
        self.assertEqual(self.rows(wd("Q1", "2026-10-01"), wd("Q9", "2026-12-10")), [], "30日より前、黒板にいない人")
        self.assertEqual(len(self.rows(wd("Q1", "2026-12-10"), wd("Q1", "2026-12-10"))), 1, "出典が2つでも1本")

    def test_query_needs_reference_and_day_precision(self):
        q = na.wd_query(["Q1", "Q2"], SINCE, TODAY)
        for part in ("wd:Q1 wd:Q2", "prov:wasDerivedFrom", "pr:P854", "pr:P248", "timePrecision 11", "DeprecatedRank"):
            self.assertIn(part, q)
        calls = []
        rows = na.fetch_deaths([{"id": "p1", "qid": "Q1", "name": "Old Singer"}, {"id": "g", "qid": "Q3", "human": False}],
                               TODAY, post=lambda q: calls.append(q) or [wd("Q1", "2026-12-10")], sleep=lambda s: None)
        self.assertEqual(len(rows), 1)
        self.assertNotIn("wd:Q3", calls[0], "人でないものは問い合わせない")


def src(**kw):
    r = {c: "" for c in na.S_COLS}
    r.update(name="Test News", use="記事", url="https://news.example.com/feed/", robots_url="https://news.example.com/robots.txt",
             robots_result="User-agent: * / Disallow: /admin/ のみ", terms_url="https://news.example.com/terms",
             terms_result="「リンクは自由です」。自動で読むことを禁じる文はない", verdict="使ってよい", lang="ja",
             checked_at="2026-12-27", checked_by="Muse")
    r.update(kw)
    return r


class Sources(unittest.TestCase):
    def test_repo_list_passes(self):
        self.assertEqual(na.check_sources(na.read_sources()), [])

    def test_ok_needs_robots_and_terms(self):
        self.assertEqual(na.check_sources([src()]), [])
        errs = na.check_sources([src(terms_url="", robots_result="")])
        self.assertEqual(len(errs), 2)
        self.assertIn("terms_url に利用規約のページの URL", errs[0])
        self.assertEqual(na.check_sources([src(verdict="分からない", robots_url="", robots_result="", terms_url="",
                                                terms_result="", note="利用規約が開けなかった")]), [])
        self.assertTrue(na.check_sources([src(verdict="たぶん")]))
        self.assertTrue(na.check_sources([src(url="http://news.example.com/feed")]), "https だけ")
        self.assertTrue(na.check_sources([src(), src(name="同じ")]), "同じ使い道・同じ URL")

    def test_only_allowed_are_read(self):
        rows = [src(), src(url="https://b.example.com/rss", verdict="使わない", note="禁じている"), src(use="来日", url="https://c.example.com/")]
        self.assertEqual([r["url"] for r in na.allowed(rows, "記事")], ["https://news.example.com/feed/"])

    def test_import_from_issue(self):
        body = "確かめた結果です\n~~~~\n" + ",".join(na.S_COLS) + "\n" + ",".join(f'"{src()[c]}"' for c in na.S_COLS) + "\n~~~~\n"
        rows, n = na.import_sources(body, [src(verdict="分からない", note="前の行")])
        self.assertEqual((n, len(rows), rows[0]["verdict"]), (1, 1, "使ってよい"), "同じ URL は新しい方")
        with self.assertRaises(SystemExit):
            na.import_sources("囲みがない", [])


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


RSS = """<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>T</title>
<item><title>Radiohead announce new album</title><link>https://news.example.com/1</link>
<pubDate>Sun, 20 Dec 2026 10:00:00 +0900</pubDate><description>本文は読まない</description></item>
<item><title>No date</title><link>https://news.example.com/2</link></item>
</channel></rss>"""
ATOM = """<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>T</title>
<entry><title>レディオヘッド、来日公演を発表</title><link rel="alternate" href="https://ja.example.com/a"/>
<published>2026-12-21T09:00:00+09:00</published><summary>要約は読まない</summary></entry></feed>"""
NODES = [{"id": "rh", "name": "Radiohead", "ja": "レディオヘッド"}, {"id": "bs", "name": "Black Sabbath", "ja": "ブラック・サバス"},
         {"id": "sb", "name": "Sabbath"}, {"id": "q", "name": "Queen", "ja": "クイーン"}, {"id": "abc", "name": "ABBA"},
         {"id": "mu", "name": "Muse", "ja": "ミューズ"}, {"id": "lv", "name": "Live", "ja": "ライブ"},
         {"id": "ht", "name": "Heart", "ja": "ハート"}]


class Articles(unittest.TestCase):
    idx = na.name_index(NODES)
    media = {"name": "Test News", "url": "https://news.example.com/feed", "lang": "ja"}

    def test_feeds_give_title_date_link_only(self):
        self.assertEqual(na.parse_feed(RSS), [{"title": "Radiohead announce new album", "link": "https://news.example.com/1", "date": "2026-12-20"}])
        self.assertEqual(na.parse_feed(ATOM), [{"title": "レディオヘッド、来日公演を発表", "link": "https://ja.example.com/a", "date": "2026-12-21"}])

    def test_strict_names(self):
        m = lambda t: (na.match_title(t, self.idx) or {}).get("id")  # noqa: E731
        self.assertEqual(m("Radiohead announce new album"), "rh")
        self.assertEqual(m("Black Sabbath reunion show"), "bs", "長い名前を先に")
        self.assertIsNone(m("Queen of pop returns"), "一般の言葉と同じ名前")
        self.assertIsNone(m("ドラァグクイーンの舞台"), "一般の言葉と同じ名前（日本語）")
        self.assertIsNone(m("ABBA Voyage"), "短い名前")
        self.assertIsNone(m("Radioheads fans"), "言葉の一部")
        self.assertIsNone(m("Radiohead and Black Sabbath on one bill"), "2人いればだれの話か決めない")
        self.assertIsNone(m("Muse at the museum"))
        # 2026-12-27 の取り違え: 題の「ライブ」で、バンドの Live の記事にしていた
        self.assertIsNone(m("YONA YONA WEEKENDERS、恒例の周年ライブ全国ツアーへ拡大"), "ライブはふつうの言葉")
        self.assertIsNone(m("ハートのアン・ウィルソンの半生をたどる"), "ハートはふつうの言葉（題だけでは決めない）")
        self.assertEqual(m("レディオヘッド、ライブ映像を公開"), "rh", "ふつうの言葉があっても、ほかの名前では探せる")

    def test_recheck_drops_old_mixups(self):
        row = lambda rid, head, aid: {"id": rid, "headline": head, "artist_id": aid, "artist": aid}  # noqa: E731
        rows = [row("auto-rss-1", "YONA YONA WEEKENDERS、周年ライブ", "lv"), row("auto-rss-2", "とても長い題を切ったので名前が…", "rh"),
                row("auto-mb-x", "ライブ盤", "lv")]
        self.assertEqual([r["id"] for r in na.recheck_articles(rows, NODES)], ["auto-rss-2", "auto-mb-x"])

    def test_japanese_everyday_words_are_not_band_names(self):
        """バンドの Live が「ライブ映像」に当たって、ほかの人の記事が Live の記事になっていた（2026-12-27）"""
        idx = na.name_index([{"id": "lv", "name": "Live", "ja": "ライブ"}, {"id": "rh", "name": "Radiohead", "ja": "レディオヘッド"}])
        self.assertIsNone(na.match_title("知らないバンド、ライブ映像を公開", idx))
        self.assertEqual((na.match_title("レディオヘッド、ライブ映像を公開", idx) or {}).get("id"), "rh")

    def test_kinds_and_ng_words(self):
        self.assertEqual(na.title_kind("レディオヘッド、来日公演を発表"), "来日の知らせ")
        self.assertEqual(na.title_kind("Radiohead announce 2027 tour"), "ツアー")
        self.assertEqual(na.title_kind("An interview with Radiohead"), "インタビュー")
        for t in ("Radiohead singer arrested", "レディオヘッドのメンバーが入院", "Radiohead lawsuit", "Radiohead dating rumours"):
            self.assertIsNone(na.title_kind(t), t)

    def test_rows(self):
        rows = na.article_rows(na.parse_feed(RSS) + na.parse_feed(ATOM), self.idx, self.media, SINCE, TODAY, TODAY)
        self.assertEqual([(r["kind"], r["artist_id"]) for r in rows], [("新譜", "rh"), ("来日の知らせ", "rh")])
        self.assertEqual(rows[1]["source_name"], "Test News")
        self.assertEqual(rows[1]["source_url"], "https://ja.example.com/a")
        self.assertIn("元の記事で読める", rows[0]["summary"])
        good, bad = news.good_auto(rows, {"rh": NODES[0]})
        self.assertEqual((len(good), bad), (2, []))

    def test_one_broken_media_does_not_stop_others(self):
        def get(url):
            if "broken" in url:
                raise OSError("403")
            return RSS
        state = {}
        srcs = [{"name": "Broken", "url": "https://broken.example.com/feed"}, self.media]
        rows = na.fetch_articles(NODES, TODAY, sources=srcs, get=get, sleep=lambda s: None, state=state)
        self.assertEqual(len(rows), 1)
        self.assertEqual((state["記事:Broken"]["fails"], state["記事:Test News"]["fails"]), (1, 0))
        later = na.dt.datetime.now(na.dt.timezone.utc) + na.dt.timedelta(hours=2)
        with self.assertRaises(RuntimeError):
            na.fetch_articles(NODES, TODAY, sources=srcs[:1], get=get, sleep=lambda s: None, state=state, now=later)
        self.assertEqual(na.fetch_articles(NODES, TODAY, sources=[], get=get), [], "使ってよい媒体がなければ何もしない")

    def test_same_media_is_not_read_again_within_60_minutes(self):
        calls = []
        def get(url):
            calls.append(url)
            return RSS
        state, t0 = {}, na.dt.datetime(2026, 12, 26, 20, 0, tzinfo=na.dt.timezone.utc)
        kw = dict(sources=[self.media], get=get, sleep=lambda s: None, state=state)
        self.assertEqual(len(na.fetch_articles(NODES, TODAY, now=t0, **kw)), 1)
        # 59分後に手で動かし直しても読まない。失敗にも数えない
        self.assertEqual(na.fetch_articles(NODES, TODAY, now=t0 + na.dt.timedelta(minutes=59), **kw), [])
        self.assertEqual((len(calls), state["記事:Test News"]["fails"]), (1, 0))
        # 60分たてば読む
        na.fetch_articles(NODES, TODAY, now=t0 + na.dt.timedelta(minutes=60), **kw)
        self.assertEqual(len(calls), 2)
        # 読み直さなかった媒体の前の記事は、auto.csv に残る
        old = na.article_rows(na.parse_feed(RSS), self.idx, self.media, SINCE, TODAY, TODAY)
        self.assertEqual(len(na.merge(old, [], {"記事"}, TODAY)), len(old))

    def test_notice_hidden_when_visit_is_listed(self):
        notice = art(id="auto-rss-1", kind="来日の知らせ", artist="Radiohead", artist_id="rh", date="2026-12-21")
        visit = {"artist": "Radiohead", "artist_id": "rh", "start_date": "2999-04-01", "end_date": "2999-04-02"}
        self.assertEqual(news.drop_dupes([notice], [], [visit]), [])
        self.assertEqual(len(news.drop_dupes([notice], [], [])), 1)


PAGE = """<html><head><script type="application/ld+json">
[{"@context":"https://schema.org","@type":"MusicEvent","name":"Radiohead Japan Tour 2027","startDate":"2027-04-01T19:00:00+09:00",
  "location":{"@type":"Place","name":"テスト・アリーナ","address":{"@type":"PostalAddress","addressLocality":"東京","addressCountry":"JP"}},
  "performer":{"@type":"MusicGroup","name":"Radiohead"},"url":"https://promoter.example.com/radiohead"},
 {"@type":"MusicEvent","name":"Two acts","startDate":"2027-04-02","location":{"name":"会場"},
  "performer":[{"name":"Radiohead"},{"name":"Black Sabbath"}]},
 {"@type":"MusicEvent","name":"Old","startDate":"2026-01-01","location":{"name":"会場"},"performer":{"name":"Radiohead"}},
 {"@type":"MusicEvent","name":"Abroad","startDate":"2027-05-01","location":{"name":"Hall","address":{"addressCountry":"US"}},"performer":{"name":"Radiohead"}},
 {"@type":"Organization","name":"Promoter"}]
</script><script type="application/ld+json">{broken</script></head></html>"""


class Events(unittest.TestCase):
    by = {"radiohead": NODES[0], "black sabbath": NODES[1]}

    def test_only_future_japan_single_board_act(self):
        rows = na.event_rows(na.json_ld(PAGE), self.by, "https://promoter.example.com/", TODAY, TODAY)
        self.assertEqual(len(rows), 1)
        r = rows[0]
        self.assertEqual((r["artist_id"], r["start_date"], r["end_date"], r["city"], r["venue"]), ("rh", "2027-04-01", "2027-04-01", "東京", "テスト・アリーナ"))
        self.assertEqual(r["official_url"], "https://promoter.example.com/radiohead")

    def test_visit_step_keeps_future_rows_when_broken(self):
        import tempfile
        with tempfile.TemporaryDirectory() as d:
            old = na.AUTO_VISITS
            na.AUTO_VISITS = Path(d) / "auto_visits.csv"
            try:
                na.write_visits([{**{c: "" for c in na.V_COLS}, "artist": "A", "start_date": "2027-01-01", "end_date": "2027-01-01"},
                                 {**{c: "" for c in na.V_COLS}, "artist": "B", "start_date": "2026-01-01", "end_date": "2026-01-01"}])
                state = {}

                def broken(nodes, today):
                    raise RuntimeError("止まった")
                self.assertIsNone(na.visits_step([], TODAY, state, fetch=broken))
                self.assertEqual([r["artist"] for r in na.read_visits()], ["A"], "これからの公演だけ残す")
                self.assertEqual(state["来日"]["fails"], 1)
            finally:
                na.AUTO_VISITS = old

    def test_human_visit_wins(self):
        auto = {"artist": "Radiohead", "artist_id": "rh", "start_date": "2027-04-01", "end_date": "2027-04-01", "venue": "テスト・アリーナ",
                "official_url": "https://promoter.example.com/radiohead"}
        human = {"artist": "Radiohead", "artist_id": "rh", "start_date": "2027-03-30", "end_date": "2027-04-02", "venue": "別の会場"}
        self.assertEqual(news.good_auto_visits([auto], [human], {"rh": NODES[0]}), [])
        self.assertEqual(len(news.good_auto_visits([auto], [], {"rh": NODES[0]})), 1)
        self.assertEqual(news.good_auto_visits([{**auto, "artist_id": "nobody"}], [], {"rh": NODES[0]}), [])
        out = news.build([], [], [], {"rh": NODES[0]}, None, None, [], [auto])
        self.assertEqual((out["visits"][0]["auto"], out["checked_at"]), (1, ""), "確認日は人が確かめた公演だけ")
