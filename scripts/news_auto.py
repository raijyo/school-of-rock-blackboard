"""校内News の記事を、AI が Web を読まずに、公開のデータから自動で作る（指示書 057）。

GitHub Actions の「黒板のデータ更新」が毎日動かす。結果は data/news/auto.csv に書く。
人が書く visits.csv・articles.csv は変えない。scripts/news.py が3つを合わせて docs/data/news.json を作る。

使い方:
  python scripts/news_auto.py              # 集めて auto.csv と auto_status.md を書く
  python scripts/news_auto.py --only 新譜   # 1つの出どころだけ（確かめるとき）
  python scripts/news_auto.py --no-wait    # 始める前の待ち時間（MusicBrainz の頼み）を入れない
  python scripts/news_auto.py --check-sources          # auto_sources.csv（使ってよい出どころの一覧）の書き方を確かめる
  python scripts/news_auto.py --import-sources FILE    # Issue で届いた一覧（data/news/SOURCES_README.md の形）を足す

出どころ（上から順に作る。使ってよいかの確認は data/news/auto_sources.csv）:
  新譜: MusicBrainz の API。最初の発売日が最近30日の、公式のアルバムと EP（編集盤・ライブなどは除く）。
        黒板にいる人（MBID）が、名義の最初に出ているものだけ
  記事: auto_sources.csv で「使ってよい」の媒体の RSS から、題・日付・リンクだけ。題に黒板の人の名前が1人だけあるものを
        「媒体名の記事」として並べる。題に「来日」などがあれば「来日の知らせ」。一般の言葉と同じ名前・短い名前、
        ゴシップや病気・裁判などの言葉がある題は載せない。前の日の記事は消さずに残す
  来日: auto_sources.csv で「使ってよい」の公式ページの、機械向けの日程（schema.org の Event）だけ。出演者の名前が
        黒板の名前と同じで、日本の会場の、これからの公演。結果は data/news/auto_visits.csv（人が書いた visits.csv は変えない）
  訃報: Wikidata（SPARQL）。黒板にいる人（QID）の亡くなった日が最近30日のもの。日まで分かり、出典（参照 URL か
        「記載元」）の付いた値だけ。書くのは名前・日付・年齢（生年月日が日まで分かるときだけ）。死因は書かない

メディアの記事と来日公演の公式ページは、data/news/auto_sources.csv で verdict が「使ってよい」の所だけを読む。
一覧は Muse が robots.txt と利用規約を確かめて書く（data/news/SOURCES_README.md）。

1つの出どころが取れなくても、ほかは続ける。取れなかった日が3日続いた出どころは auto_status.md に書く。
鍵の要る API は使わない。記事の本文・写真・要約は取らない。
"""
import argparse
import csv
import datetime as dt
import json
import random
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
AUTO = ROOT / "data" / "news" / "auto.csv"
AUTO_VISITS = ROOT / "data" / "news" / "auto_visits.csv"
STATE = ROOT / "data" / "news" / "auto_state.json"
STATUS = ROOT / "data" / "news" / "auto_status.md"
SOURCES_CSV = ROOT / "data" / "news" / "auto_sources.csv"
S_COLS = ["name", "use", "url", "robots_url", "robots_result", "terms_url", "terms_result", "verdict",
          "lang", "checked_at", "checked_by", "note"]
USES = ["新譜", "訃報", "記事", "来日"]
VERDICTS = ["使ってよい", "使わない", "分からない"]
USER_AGENT = "school-of-rock-blackboard/1.0 (https://github.com/raijyo/school-of-rock-blackboard)"
MB_API = "https://musicbrainz.org/ws/2"
DAYS = 30  # 最近何日の出来事を載せるか（紙面も30日で外す）
KEEP_DAYS = 60  # auto.csv に残す日数
FAIL_DAYS = 3  # 何日続けて取れなかったら auto_status.md に書くか
MIN_GAP_MIN = 60  # 同じ媒体の RSS を読む間を、これより短くしない（BARKS は「更新間隔は最低60分以上」と案内している）
COLS = ["id", "date", "kind", "artist", "artist_id", "room", "headline", "summary",
        "source_name", "source_url", "source_url2", "checked_at", "lang"]
MB_CHUNK = 40  # 1回の問い合わせに入れる人の数（URL が長くなりすぎないように）
MB_BACKOFF = 60  # 混んでいると断られたときに待つ秒（1回目60秒、2回目120秒…）
MB_GIVE_UP = 4  # 続けてこの回数断られたら、今日の新譜はやめる
# 新譜に使ってよい秒。取れたり断られたりが交互に続くと MB_GIVE_UP に届かず、手順の上限（30分）で止められて、
# その日の記事も訃報も書かれずに消えた（2026-12-28 の週1回の更新）。上限の前にやめて、ほかの出どころを書く
MB_BUDGET = 15 * 60
MB_SKIP_SECONDARY = {"Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword",
                     "Audiobook", "Audio drama", "Demo", "Soundtrack", "Field recording"}
MB_TYPES = {"Album": "アルバム", "EP": "EP"}
WD_SPARQL = "https://query.wikidata.org/sparql"
WD_CHUNK = 400


def log(*a):
    print(*a, flush=True)


def get_json(url, retries=3, wait=1.1):
    """1回の取りに行き。混んでいる（503）ときだけ、間を空けて取り直す。同じ所に続けて何度も行かない"""
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            if i < retries - 1:
                time.sleep(wait * 5 * (i + 1))
    raise RuntimeError(f"{url[:120]}… を取れなかった（{last}）")


def board():
    g = json.loads(GRAPH.read_text(encoding="utf-8"))
    return g.get("nodes", [])


def display_name(n):
    return n.get("ja") or n.get("name") or ""


def jp_date(s):
    d = dt.date.fromisoformat(s)
    return f"{d.year}年{d.month}月{d.day}日"


# ---- 新譜（MusicBrainz） ----

def mb_query(mbids, since, today):
    ids = " OR ".join(mbids)
    return (f"arid:({ids}) AND firstreleasedate:[{since} TO {today}] "
            "AND (primarytype:album OR primarytype:ep) AND status:official")


def release_rows(groups, by_mbid, since, today, checked):
    """MusicBrainz の release-group の一覧から、載せる新譜の行を作る（テストで中身を確かめる部分）"""
    out = []
    for rg in groups:
        typ = rg.get("primary-type")
        if typ not in MB_TYPES or MB_SKIP_SECONDARY & set(rg.get("secondary-types") or []):
            continue
        date = rg.get("first-release-date") or ""
        if len(date) != 10 or not (since <= date <= today):
            continue  # 年や月だけの日付、先の日付は載せない
        credit = rg.get("artist-credit") or []
        first = (credit[0].get("artist") or {}).get("id") if credit else None
        n = by_mbid.get(first)
        if not n:
            continue  # 黒板の人が名義の最初にいない（客演だけなど）
        title = (rg.get("title") or "").strip()
        if not title or not rg.get("id"):
            continue
        name, word = display_name(n), MB_TYPES[typ]
        out.append({
            "id": f"auto-mb-{rg['id']}", "date": date, "kind": "新譜", "artist": n.get("name") or name,
            "artist_id": n["id"], "room": "", "headline": f"{name}、{word}『{title}』を発売",
            "summary": f"{name}が{jp_date(date)}、{word}『{title}』を出した。MusicBrainz の記録から自動で作った記事。",
            "source_name": "MusicBrainz", "source_url": f"https://musicbrainz.org/release-group/{rg['id']}",
            "source_url2": "", "checked_at": checked, "lang": ""})
    return out


def fetch_releases(nodes, today, fetch=get_json, sleep=time.sleep, now=time.time):
    """黒板の人の最近の新譜を、MusicBrainz の検索で40人ずつ取る。
    混んでいる（503）と断られたら、長めに待って同じまとまりを取り直す。続けて MB_GIVE_UP 回断られたら、今日はやめる
    （断られる間に1つでも取れたら、数え直す）"""
    by_mbid = {n["mbid"]: n for n in nodes if n.get("mbid")}
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=DAYS)).isoformat()
    mbids = sorted(by_mbid)
    rows, fails = [], 0
    end = now() + MB_BUDGET
    for i in range(0, len(mbids), MB_CHUNK):
        q = mb_query(mbids[i:i + MB_CHUNK], since, today)
        offset = 0
        while True:
            if now() > end:  # 途中までの分は使わない（取れなかった人の前の新譜が消えないよう、前の行を残す）
                raise RuntimeError(f"新譜に使える時間（{MB_BUDGET // 60}分）を過ぎたのでやめた（{i}/{len(mbids)}人）")
            url = f"{MB_API}/release-group?" + urllib.parse.urlencode(
                {"query": q, "fmt": "json", "limit": 100, "offset": offset})
            try:
                data = fetch(url)
            except RuntimeError as e:
                fails += 1
                log(f"  新譜: {e}")
                if fails >= MB_GIVE_UP:  # 何度も断られるなら、今日はやめる（ほかの出どころは続ける）
                    raise RuntimeError(f"MusicBrainz に続けて{fails}回断られたのでやめた") from e
                sleep(MB_BACKOFF * fails)  # 間を空けて、同じまとまりをもう一度
                continue
            fails = 0
            groups = data.get("release-groups") or []
            rows += release_rows(groups, by_mbid, since, today, today)
            offset += len(groups)
            sleep(1.1)  # MusicBrainz の頼み: 1秒に1回まで
            if not groups or offset >= int(data.get("count") or 0):
                break
    return rows


# ---- 訃報（Wikidata） ----

def wd_query(qids, since, today):
    vals = " ".join(f"wd:{q}" for q in qids)
    return f"""SELECT ?item ?death ?birth ?bprec WHERE {{
  VALUES ?item {{ {vals} }}
  ?item p:P570 ?st .
  ?st psv:P570 ?dv ; wikibase:rank ?rank ; prov:wasDerivedFrom ?ref .
  ?dv wikibase:timeValue ?death ; wikibase:timePrecision 11 .
  FILTER(?rank != wikibase:DeprecatedRank)
  FILTER(?death >= "{since}T00:00:00Z"^^xsd:dateTime && ?death <= "{today}T00:00:00Z"^^xsd:dateTime)
  {{ ?ref pr:P854 ?u }} UNION {{ ?ref pr:P248 ?w }}
  OPTIONAL {{ ?item p:P569/psv:P569 ?bv . ?bv wikibase:timeValue ?birth ; wikibase:timePrecision ?bprec . }}
}}"""


def age_at(birth, death):
    b, d = dt.date.fromisoformat(birth), dt.date.fromisoformat(death)
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


def death_rows(bindings, by_qid, since, today, checked):
    """SPARQL の答えから訃報の行を作る（テストで中身を確かめる部分）。同じ人の値が2つ以上あって日が違えば載せない"""
    found = {}
    for b in bindings:
        q = b.get("item", {}).get("value", "").rsplit("/", 1)[-1]
        death = b.get("death", {}).get("value", "")[:10]
        if q not in by_qid or len(death) != 10 or not (since <= death <= today):
            continue
        birth = b.get("birth", {}).get("value", "")[:10] if b.get("bprec", {}).get("value") == "11" else ""
        found.setdefault(q, {"deaths": set(), "births": set()})
        found[q]["deaths"].add(death)
        if birth:
            found[q]["births"].add(birth)
    out = []
    for q, f in found.items():
        if len(f["deaths"]) != 1:
            continue  # 亡くなった日が2つ以上ある（どちらか分からない）
        death = next(iter(f["deaths"]))
        n = by_qid[q]
        name = display_name(n)
        age = age_at(next(iter(f["births"])), death) if len(f["births"]) == 1 else None
        when = f"{jp_date(death)}に亡くなった" + (f"。{age}歳" if age is not None else "")
        out.append({
            "id": f"auto-wd-{q}", "date": death, "kind": "訃報", "artist": n.get("name") or name, "artist_id": n["id"],
            "room": "", "headline": f"{name}さん死去",
            "summary": f"{name}さんが{when}。Wikidata の記録（出典つき）から自動で作った記事。",
            "source_name": "Wikidata", "source_url": f"https://www.wikidata.org/wiki/{q}",
            "source_url2": "", "checked_at": checked, "lang": ""})
    return out


def wd_post(query):
    body = urllib.parse.urlencode({"query": query, "format": "json"}).encode()
    req = urllib.request.Request(WD_SPARQL, data=body, headers={
        "User-Agent": USER_AGENT, "Accept": "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded"})
    last = None
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read().decode("utf-8"))["results"]["bindings"]
        except Exception as e:  # noqa: BLE001
            last = e
            if i < 2:
                time.sleep(10 * (i + 1))
    raise RuntimeError(f"Wikidata を取れなかった（{last}）")


def fetch_deaths(nodes, today, post=wd_post, sleep=time.sleep):
    by_qid = {n["qid"]: n for n in nodes if n.get("qid") and n.get("human", True) is not False}
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=DAYS)).isoformat()
    qids = sorted(by_qid)
    bindings = []
    for i in range(0, len(qids), WD_CHUNK):
        bindings += post(wd_query(qids[i:i + WD_CHUNK], since, today))
        sleep(2)
    return death_rows(bindings, by_qid, since, today, today)


# ---- メディアの記事（RSS の題・日付・リンクだけ） ----

# 一般の言葉と同じ名前。題に出てきても、その人の話とは決められないので、題だけでは載せない
COMMON_NAMES = {
    "yes", "air", "free", "heart", "live", "love", "low", "kiss", "queen", "prince", "cream", "genesis", "journey",
    "train", "europe", "america", "boston", "chicago", "kansas", "texas", "poison", "bush", "garbage", "japan",
    "berlin", "asia", "ghost", "tool", "rush", "wire", "television", "suede", "spoon", "hole", "muse", "blur",
    "oasis", "beck", "sting", "seal", "adele", "madonna", "cher", "drake", "future", "common", "nas", "eve",
    "brandy", "monica", "lorde", "halsey", "phoenix", "gorillaz", "ladytron", "magazine", "the band", "the who",
    "the cure", "the clash", "the jam", "the kills", "the national", "the smiths", "the fall", "the birthday",
    "pulp", "slowdive", "cast", "ride", "lush", "wham!", "abc", "the the", "x", "u2", "m", "styx", "toto", "boc",
    "editors", "elbow", "keane", "travis", "hurts", "years & years", "london grammar", "the specials", "the beat",
    "the police", "the cars", "the doors", "television", "talk talk", "japan", "camel", "yes", "family", "free",
    "traffic", "spirit", "love", "the move", "the creation", "the church", "the sound", "the wedding present",
    "underworld", "orbital", "massive attack", "portishead", "tricky", "the prodigy", "chic", "space", "kraftwerk",
    "mono", "toe", "lamp", "boris", "melt-banana", "envy", "salyu", "uru", "aimer", "milet", "ado", "eve", "yuki",
}
# 日本語の題で、ふつうの言葉や別の人の名としても出る名前（バンドの Live が「ライブ映像」に当たるなど）
COMMON_NAMES |= {
    "ライブ", "ライツ", "ロード", "ホール", "ハート", "ゴースト", "レインボー", "ハロウィン", "スラッシュ", "スノー", "フリー",
    "マンガ", "マウンテン", "マガジン", "フォーカス", "オール", "ヨーロッパ", "ボストン", "シカゴ", "アラバマ", "ゴジラ", "マンゴー",
    "クリーム", "プリンス", "ジャーニー", "ヘルメット", "ハイウェイ", "ワイヤー", "ブレイド", "クライム", "ナイトメア", "ウイングス",
    "スウィート", "ミネラル", "カルテル", "キメラ", "ベリー", "ビッグバン", "ポピー", "シール", "トゥール", "ポイズン", "ラッシュ",
    "リサ", "ジェニー", "ニコ", "ジェイン", "サンディ", "ヤス", "モルガン", "テッサ", "アンジェル", "エステル",
}
MIN_NAME = 5  # これより短い名前（英字。ABBA、Blur など4字まで）は題だけでは載せない
MIN_NAME_JA = 3  # カタカナなどの日本語名
# 題にこの言葉がある記事は載せない（ゴシップや、病気・裁判などの話は、題だけでは載せてよいか決められない）
NG_WORDS = [
    "病", "依存", "裁判", "逮捕", "訴", "薬物", "離婚", "不倫", "交際", "熱愛", "破局", "結婚", "妊娠", "死因", "入院", "がん",
    "容疑", "疑惑", "炎上", "暴行", "事故", "急死", "死去", "訃報", "亡",
    "arrest", "lawsuit", "sue", "sued", "court", "trial", "divorce", "rehab", "addiction", "cancer", "hospital",
    "dating", "affair", "charged", "police", "allegation", "accused", "assault", "pregnan", "dies", "dead", "death",
    "illness", "diagnos", "overdose", "crash", "split from", "girlfriend", "boyfriend", "wife", "husband",
]
KIND_WORDS = [
    ("来日の知らせ", ["来日", "ジャパンツアー", "ジャパン・ツアー", "japan tour", "tokyo", "東京公演", "大阪公演"]),
    ("インタビュー", ["インタビュー", "interview"]),
    ("再結成・解散", ["再結成", "解散", "reunion", "reunite", "break up", "breakup", "disband"]),
    ("ツアー", ["ツアー", "tour", "公演"]),
    ("新譜", ["アルバム", "ニュー・アルバム", "新曲", "album", "single", "ep "]),
]


def plain(s):
    import html
    return " ".join(html.unescape(re.sub(r"<[^>]+>", " ", s or "")).split())


def parse_feed(text):
    """RSS 2.0 と Atom から、題・日付（YYYY-MM-DD）・リンクだけを取り出す。本文や要約は読まない"""
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    root = ET.fromstring(text)
    out = []

    def tag(e):
        return e.tag.rsplit("}", 1)[-1]
    for it in root.iter():
        if tag(it) not in ("item", "entry"):
            continue
        title = link = date = ""
        for c in it:
            t = tag(c)
            if t == "title":
                title = plain(c.text)
            elif t == "link":
                href = c.get("href")
                if href and c.get("rel", "alternate") == "alternate":
                    link = href.strip()
                elif not href and (c.text or "").strip():
                    link = c.text.strip()
            elif t in ("pubDate", "published", "updated", "date") and not date:
                v = (c.text or "").strip()
                try:
                    date = parsedate_to_datetime(v).date().isoformat() if t == "pubDate" else v[:10]
                except (TypeError, ValueError):
                    date = v[:10]
        if title and link.startswith(("https://", "http://")) and re.match(r"^\d{4}-\d{2}-\d{2}$", date or ""):
            out.append({"title": title, "link": link, "date": date})
    return out


def name_index(nodes):
    """題で探す名前の一覧。一般の言葉と同じ名前、短い名前は外す"""
    idx = []
    for n in nodes:
        for nm in {n.get("name") or "", n.get("ja") or ""}:
            nm = nm.strip()
            if not nm or nm.lower() in COMMON_NAMES:
                continue
            latin = bool(re.search(r"[A-Za-z]", nm)) and not re.search(r"[぀-ヿ一-鿿]", nm)
            if len(nm) < (MIN_NAME if latin else MIN_NAME_JA):
                continue
            if latin:
                pat = re.compile(r"(?<![A-Za-z0-9])" + re.escape(nm) + r"(?![A-Za-z0-9])")
            else:
                pat = re.compile(r"(?<![゠-ヿ])" + re.escape(nm) + r"(?![゠-ヿ])")
            idx.append((pat, nm, n))
    idx.sort(key=lambda x: -len(x[1]))  # 長い名前を先に（Black Sabbath と Sabbath なら前者）
    return idx


def match_title(title, idx):
    """題にある黒板の人。2人以上いれば、だれの話か決められないので載せない"""
    hits, spans = [], []
    for pat, nm, n in idx:
        for m in pat.finditer(title):
            if any(m.start() < e and s < m.end() for s, e in spans):
                continue  # もっと長い名前の一部
            spans.append((m.start(), m.end()))
            if n["id"] not in [h["id"] for h in hits]:
                hits.append(n)
    return hits[0] if len(hits) == 1 else None


def title_kind(title):
    low = title.lower()
    if any(w in low for w in NG_WORDS):
        return None
    for kind, words in KIND_WORDS:
        if any(w in low for w in words):
            return kind
    return "そのほか"


def article_rows(items, idx, source, since, today, checked):
    out = []
    for it in items:
        if not (since <= it["date"] <= today):
            continue
        kind = title_kind(it["title"])
        n = match_title(it["title"], idx) if kind else None
        if not n:
            continue
        head = it["title"] if len(it["title"]) <= 60 else it["title"][:59] + "…"
        name = display_name(n)
        import hashlib
        rid = "auto-rss-" + hashlib.sha1(it["link"].encode()).hexdigest()[:12]
        out.append({
            "id": rid, "date": it["date"], "kind": kind, "artist": n.get("name") or name, "artist_id": n["id"],
            "room": "", "headline": head,
            "summary": f"{source['name']}の記事。題に{name}の名前があるので、自動で並べた。中身は元の記事で読める。",
            "source_name": source["name"], "source_url": it["link"], "source_url2": "", "checked_at": checked,
            "lang": "ja" if source.get("lang") == "ja" else ""})
    return out


def get_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/rss+xml, application/atom+xml, application/xml, text/xml"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read(5_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")


def too_soon(st, now, gap_min=MIN_GAP_MIN):
    """前にその媒体を読んでから gap_min 分たっていなければ True。記録がない・読めないときは False"""
    try:
        last = dt.datetime.fromisoformat((st or {}).get("last_at", ""))
    except ValueError:
        return False
    return now - last < dt.timedelta(minutes=gap_min)


def fetch_articles(nodes, today, sources=None, get=get_text, sleep=time.sleep, state=None, now=None):
    """auto_sources.csv で「使ってよい」の RSS を1回ずつ読む。取れない媒体は飛ばして続け、媒体ごとの結果を state に残す。
    手で動かし直したときも、同じ媒体を MIN_GAP_MIN 分より短い間で読み直さない（前の記事はそのまま残る）"""
    sources = allowed(read_sources(), "記事") if sources is None else sources
    if not sources:
        log("  記事: 使ってよい媒体がまだない（data/news/SOURCES_README.md）")
        return []
    now = now or dt.datetime.now(dt.timezone.utc)
    idx = name_index(nodes)
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=DAYS)).isoformat()
    rows, ok, waited = [], 0, 0
    for s in sources:
        key = f"記事:{s['name']}"
        if state is not None and too_soon(state.get(key), now):
            log(f"  記事: {s['name']} は前に読んでから{MIN_GAP_MIN}分たっていないので、今回は読まない")
            waited += 1
            continue
        try:
            items = parse_feed(get(s["url"]))
        except Exception as e:  # noqa: BLE001 1つの媒体が止まっても、ほかは続ける
            log(f"  記事: {s['name']} を取れなかった（{e}）")
            if state is not None:
                st = state.setdefault(key, {"fails": 0})
                st["fails"] = st.get("fails", 0) + 1
                st["last_error"] = str(e)[:200]
                st["last_at"] = now.isoformat(timespec="seconds")
            continue
        got = article_rows(items, idx, s, since, today, today)
        log(f"  記事: {s['name']} {len(items)}件のうち {len(got)}件")
        if state is not None:
            state[key] = {"fails": 0, "last_ok": today, "last_at": now.isoformat(timespec="seconds")}
        rows += got
        ok += 1
        sleep(2)
    if not ok and not waited:
        raise RuntimeError("どの媒体も取れなかった")
    return rows


# ---- 来日公演（公式ページの schema.org の Event だけ） ----

V_COLS = ["artist", "artist_id", "start_date", "end_date", "city", "venue", "title", "official_url", "source_url",
          "checked_at", "status", "room"]


def json_ld(html_text):
    """ページの <script type="application/ld+json"> を読む。読めないものは飛ばす"""
    out = []
    for m in re.finditer(r'(?is)<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>', html_text):
        try:
            data = json.loads(m.group(1).strip())
        except ValueError:
            continue
        stack = [data]
        while stack:
            x = stack.pop()
            if isinstance(x, list):
                stack += x
            elif isinstance(x, dict):
                if "@graph" in x:
                    stack.append(x["@graph"])
                out.append(x)
    return out


def ld_names(v):
    if isinstance(v, list):
        return [n for x in v for n in ld_names(x)]
    if isinstance(v, dict):
        return [str(v.get("name") or "").strip()]
    return [str(v or "").strip()]


def event_rows(blocks, by_name, page_url, today, checked):
    """Event（MusicEvent など）から、黒板にいる人のこれからの公演を作る。出演者の名前が黒板の名前と同じときだけ"""
    out = []
    for e in blocks:
        typ = e.get("@type")
        types = typ if isinstance(typ, list) else [typ]
        if not any(str(t).endswith("Event") for t in types):
            continue
        start = str(e.get("startDate") or "")[:10]
        end = str(e.get("endDate") or "")[:10] or start
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", start) or not re.match(r"^\d{4}-\d{2}-\d{2}$", end) or end < today:
            continue
        loc = e.get("location") if isinstance(e.get("location"), dict) else {}
        venue = str(loc.get("name") or "").strip()
        addr = loc.get("address") if isinstance(loc.get("address"), dict) else {}
        city = str(addr.get("addressLocality") or addr.get("addressRegion") or "").strip()
        country = str(addr.get("addressCountry") or "JP")
        if not venue or (country and country not in ("JP", "Japan", "日本")):
            continue  # 会場が分からない、日本でない
        names = [n for n in ld_names(e.get("performer")) if n]
        hits = {by_name[n.lower()]["id"]: by_name[n.lower()] for n in names if n.lower() in by_name}
        if len(hits) != 1:
            continue  # 出演者が黒板にいない、2人以上いて決められない
        n = next(iter(hits.values()))
        url = str(e.get("url") or page_url)
        out.append({"artist": n.get("name"), "artist_id": n["id"], "start_date": start, "end_date": end, "city": city,
                    "venue": venue, "title": plain(str(e.get("name") or ""))[:80],
                    "official_url": url if url.startswith("https://") else page_url, "source_url": page_url,
                    "checked_at": checked, "status": "", "room": ""})
    return out


def fetch_events(nodes, today, sources=None, get=get_text, sleep=time.sleep):
    sources = allowed(read_sources(), "来日") if sources is None else sources
    if not sources:
        log("  来日: 使ってよい公式ページがまだない（data/news/SOURCES_README.md）")
        return []
    by_name = {}
    for n in nodes:
        for nm in (n.get("name"), n.get("ja")):
            if nm and nm.lower() not in COMMON_NAMES:
                by_name.setdefault(nm.strip().lower(), n)
    rows, ok = [], 0
    for s in sources:
        try:
            blocks = json_ld(get(s["url"]))
        except Exception as e:  # noqa: BLE001
            log(f"  来日: {s['name']} を取れなかった（{e}）")
            continue
        got = event_rows(blocks, by_name, s["url"], today, today)
        log(f"  来日: {s['name']} {len(blocks)}個のデータのうち公演 {len(got)}件")
        rows += got
        ok += 1
        sleep(2)
    if not ok:
        raise RuntimeError("どの公式ページも取れなかった")
    return rows


fetch_articles.wants_state = True  # 媒体ごとの取れた・取れなかったを残す
SOURCES = {"新譜": fetch_releases, "訃報": fetch_deaths, "記事": fetch_articles}


# ---- 使ってよい出どころの一覧（auto_sources.csv） ----

def read_sources(path=SOURCES_CSV):
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        missing = [c for c in S_COLS if c not in (rd.fieldnames or [])]
        if missing:
            raise SystemExit(f"{path.name}: 列が足りません: {', '.join(missing)}")
        return [{c: (r.get(c) or "").strip() for c in S_COLS} for r in rd]


def is_url(s):
    u = urllib.parse.urlparse(s or "")
    return u.scheme == "https" and "." in u.netloc


def check_sources(rows):
    """一覧の書き方を確かめる。間違いは、書いた人（Muse）がそのまま直せる日本語で出す"""
    errs, seen = [], {}
    for i, r in enumerate(rows, start=2):
        where = f"{i}行目（{r.get('name') or '名前なし'}）"
        if not r["name"]:
            errs.append(f"{where}: name（媒体や会場の名前）が空です")
        if r["use"] not in USES:
            errs.append(f"{where}: use は {'／'.join(USES)} のどれかにしてください（いまは {r['use']!r}）")
        if r["verdict"] not in VERDICTS:
            errs.append(f"{where}: verdict は {'／'.join(VERDICTS)} のどれかにしてください（いまは {r['verdict']!r}）")
        if not is_url(r["url"]):
            errs.append(f"{where}: url は https:// で始まる、実際に開いた URL にしてください（いまは {r['url']!r}）")
        try:
            dt.date.fromisoformat(r["checked_at"])
        except ValueError:
            errs.append(f"{where}: checked_at は確かめた日を YYYY-MM-DD で書いてください（いまは {r['checked_at']!r}）")
        if not r["checked_by"]:
            errs.append(f"{where}: checked_by（確かめた人。Muse など）が空です")
        if r["lang"] not in ("ja", "en", ""):
            errs.append(f"{where}: lang は ja か en にしてください（いまは {r['lang']!r}）")
        if r["verdict"] == "使ってよい":
            for c, what in (("robots_url", "robots.txt の URL"), ("terms_url", "利用規約のページの URL")):
                if not is_url(r[c]):
                    errs.append(f"{where}: 「使ってよい」にするには、{c} に{what}を書いてください")
            for c, what in (("robots_result", "robots.txt で読んだこと"), ("terms_result", "利用規約で読んだこと")):
                if len(r[c]) < 10:
                    errs.append(f"{where}: 「使ってよい」にするには、{c} に{what}を、確かめた文と一緒に書いてください")
        if r["verdict"] in ("使わない", "分からない") and not (r["robots_result"] or r["terms_result"] or r["note"]):
            errs.append(f"{where}: 「{r['verdict']}」の理由を robots_result・terms_result・note のどれかに書いてください")
        k = (r["use"], r["url"])
        if k in seen:
            errs.append(f"{where}: {seen[k]}行目と同じ使い道・同じ URL です。1行にまとめてください")
        seen.setdefault(k, i)
    return errs


def allowed(rows, use):
    """その使い道で「使ってよい」とされた出どころだけ"""
    return [r for r in rows if r["use"] == use and r["verdict"] == "使ってよい"]


def import_sources(text, rows):
    """Issue の本文（~~~~ で囲んだ CSV）から行を取り出し、同じ使い道・同じ URL は新しい方に置きかえる"""
    parts = text.split("~~~~")
    if len(parts) < 3:
        raise SystemExit("~~~~ の行で囲んだ CSV が見つかりません（data/news/SOURCES_README.md の「Issue で届ける」）")
    body = parts[1].strip("\n")
    rd = csv.DictReader(body.splitlines())
    missing = [c for c in S_COLS if c not in (rd.fieldnames or [])]
    if missing:
        raise SystemExit(f"届いた CSV の列が足りません: {', '.join(missing)}")
    new = [{c: (r.get(c) or "").strip() for c in S_COLS} for r in rd]
    by = {(r["use"], r["url"]): r for r in rows}
    for r in new:
        by[(r["use"], r["url"])] = r
    return list(by.values()), len(new)


def write_sources(rows, path=SOURCES_CSV):
    rows = sorted(rows, key=lambda r: (USES.index(r["use"]) if r["use"] in USES else 9, r["lang"] != "ja", r["name"]))
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=S_COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


# ---- まとめ ----

def read_auto(path=AUTO):
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [{c: (r.get(c) or "").strip() for c in COLS} for r in csv.DictReader(f)]


def write_auto(rows, path=AUTO):
    rows = sorted(rows, key=lambda r: (r["date"], r["id"]), reverse=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def merge(old, new, done, today):
    """前の auto.csv と今日の分を合わせる。取れた出どころの行は今日の分で置きかえ、取れなかった出どころの行は残す"""
    cut = (dt.date.fromisoformat(today) - dt.timedelta(days=KEEP_DAYS)).isoformat()
    keep = [r for r in old if r["source_name"] not in done and r["date"] >= cut]
    by_id = {r["id"]: r for r in keep}
    for r in new:
        by_id[r["id"]] = r
    return list(by_id.values())


def recheck_articles(rows, nodes):
    """前に並べた記事（RSS）を、いまの名前の決まりで見直す。名前がもう題で探せない人（一般の言葉と同じ名前など）の記事は外す
    （名前の決まりを直したとき、前の取り違えが紙面に残らないように。短く切った題は読み直さず、人で見る）"""
    can = {n["id"] for _, _, n in name_index(nodes)}
    out = []
    for r in rows:
        if r["id"].startswith("auto-rss-") and r["artist_id"] not in can:
            log(f"  記事を外した: {r['headline'][:40]}（{r['artist']}）")
            continue
        out.append(r)
    return out


def run(sources, nodes, today, state):
    """出どころを1つずつ動かす。失敗しても次へ進む。結果（行・取れた出どころ・件数）を返す"""
    rows, done, counts = [], set(), {}
    for name, fn in sources.items():
        try:
            got = fn(nodes, today, state=state) if getattr(fn, "wants_state", False) else fn(nodes, today)
        except Exception as e:  # noqa: BLE001 1つが止まっても、ほかは続ける
            log(f"{name}: 取れなかった（{e}）")
            s = state.setdefault(name, {"fails": 0})
            s["fails"] = s.get("fails", 0) + 1
            s["last_error"] = str(e)[:200]
            counts[name] = None
            continue
        state[name] = {"fails": 0, "last_ok": today}
        done.add(SOURCE_NAMES.get(name, name))
        rows += got
        counts[name] = len(got)
        log(f"{name}: {len(got)}件")
    return rows, done, counts


SOURCE_NAMES = {"新譜": "MusicBrainz", "訃報": "Wikidata"}  # 出どころ → auto.csv の source_name


def status_md(state, today):
    bad = [(k, v) for k, v in sorted(state.items()) if v.get("fails", 0) >= FAIL_DAYS]
    lines = ["# 校内News の自動の記事: 取れていない出どころ", "",
             f"`scripts/news_auto.py` が書く（{today}）。{FAIL_DAYS}日以上続けて取れなかった出どころを出す。", ""]
    if not bad:
        lines.append("なし")
    for k, v in bad:
        lines.append(f"- {k}: {v['fails']}日続けて取れていない（最後に取れた日: {v.get('last_ok') or 'なし'}）。{v.get('last_error', '')}")
    return "\n".join(lines) + "\n"


def read_visits(path=None):
    path = path or AUTO_VISITS
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [{c: (r.get(c) or "").strip() for c in V_COLS} for r in csv.DictReader(f)]


def write_visits(rows, path=None):
    path = path or AUTO_VISITS
    rows = sorted(rows, key=lambda r: (r["start_date"], r["artist"], r["venue"]))
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=V_COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def visits_step(nodes, today, state, fetch=None):
    """来日公演。取れたら今日の分で置きかえ、取れなかったら前の分のうち、これからの公演を残す"""
    fetch = fetch or fetch_events
    try:
        got = fetch(nodes, today)
    except Exception as e:  # noqa: BLE001
        log(f"来日: 取れなかった（{e}）")
        s = state.setdefault("来日", {"fails": 0})
        s["fails"] = s.get("fails", 0) + 1
        s["last_error"] = str(e)[:200]
        old = [r for r in read_visits() if (r["end_date"] or r["start_date"]) >= today]
        write_visits(old)
        return None
    state["来日"] = {"fails": 0, "last_ok": today}
    uniq = {(r["artist_id"], r["start_date"], r["venue"]): r for r in got}
    write_visits(list(uniq.values()))
    log(f"来日: {len(uniq)}件")
    return len(uniq)


def main():
    ap = argparse.ArgumentParser(description="校内News の記事を公開のデータから自動で作る")
    ap.add_argument("--only", choices=list(SOURCES) + ["来日"], help="1つの出どころだけ動かす")
    ap.add_argument("--no-wait", action="store_true", help="始める前の待ち時間を入れない")
    ap.add_argument("--check-sources", action="store_true", help="auto_sources.csv を確かめるだけ")
    ap.add_argument("--import-sources", metavar="FILE", help="Issue で届いた一覧を auto_sources.csv に足す")
    ap.add_argument("--today", default=None, help=argparse.SUPPRESS)
    a = ap.parse_args()
    if a.check_sources or a.import_sources:
        rows = read_sources()
        if a.import_sources:
            rows, n = import_sources(Path(a.import_sources).read_text(encoding="utf-8"), rows)
        errs = check_sources(rows)
        if errs:
            print("\n".join(errs))
            print(f"間違いが {len(errs)} 件あります")
            return 1
        if a.import_sources:
            write_sources(rows)
            print(f"{n}行を取り込んだ")
        ok = {u: len(allowed(rows, u)) for u in USES}
        print(f"auto_sources.csv: {len(rows)}行、間違いなし。使ってよい: " + "、".join(f"{u} {n}" for u, n in ok.items()))
        return 0
    if not a.no_wait:
        # MusicBrainz の頼み: 毎日同じ時刻にまとめて取りに来ない。少しずらして始める
        time.sleep(random.randint(0, 300))
    today = a.today or (dt.datetime.utcnow() + dt.timedelta(hours=9)).date().isoformat()
    nodes = board()
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    sources = {a.only: SOURCES[a.only]} if a.only in SOURCES else {} if a.only else SOURCES
    new, done, counts = run(sources, nodes, today, state)
    rows = recheck_articles(merge(read_auto(), new, done, today), nodes)
    write_auto(rows)
    if not a.only or a.only == "来日":
        counts["来日"] = visits_step(nodes, today, state)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    STATUS.write_text(status_md(state, today), encoding="utf-8")
    log("取れた件数: " + "、".join(f"{k} {'失敗' if v is None else v}" for k, v in counts.items()))
    log(f"auto.csv: {len(rows)}件")


if __name__ == "__main__":
    sys.exit(main())
