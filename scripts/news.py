"""校内News（来日情報とニュース）のデータを確かめ、ページ用の docs/data/news.json を作る（指示書 009・016）。

使い方:
  python scripts/news.py                 # visits.csv・articles.csv・big_acts.csv を確かめて、docs/data/news.json を作る
  python scripts/news.py --check         # 確かめるだけ（間違いがあれば 1 で終わる）
  python scripts/news.py --add FILE.csv  # 届いた調査結果を visits.csv に足す（同じ公演は新しい内容に更新）
  python scripts/news.py --json-is-current  # docs/data/news.json が CSV から作り直したものと同じか
  python scripts/news.py --check --articles FILE.csv  # ニュースの CSV を1つ確かめる（確認の仕組みの確認用）
  python scripts/news.py --thumbs        # 記事と公演の人の写真（黒板の写真）を docs/img/news/ に小さく切り出す（Pillow が要る）
  python scripts/news.py --credits       # 黒板の写真の作者・ライセンス・本人かを Commons で確かめて photo_credits.csv に足す（Actions が毎日動かす）
  python scripts/news.py --missing FILE  # 名前の一覧（1行に1人）のうち、visits.csv にこれからの公演がない人を出す（漏れの確認）

画像（指示書 050）: image・image_author・image_license の列。
  空なら、黒板にその人の写真があれば docs/img/news/<id>.jpg（Wikimedia Commons。黒板と同じ出どころ）、なければ画面で描くチラシ風の絵。
  黒板にない写真を使うときは、image に Wikimedia Commons のファイル名（File: は付けない）、image_author に作者、
  image_license にライセンス（例: CC BY-SA 4.0）を、ファイルのページを開いて確かめて書く。本人の写真だけにする。
  image_note（指示書 055。なくてもよい）: 写真に写っているのが本人そのものでないとき、写真の下に出す説明。
  グループや「○○トリオ」の、名前の出ている中心の人だけが写っているときはその人の名前（例: スティーヴ・ガッド）、
  本人の写真がなく会場や楽器の写真を使うときは「会場の写真」「楽器の写真」と書き、本人の写真と間違えないようにする。

同じ公演: アーティスト・初日・会場が同じもの（大文字と小文字、前後の空白は区別しない）。
status: 予定どおりなら空、日程や会場が変わったら「変更」、中止や延期（新しい日が未定）なら「中止」。
"""
import argparse
import csv
import datetime as dt
import json
import re
import sys
import urllib.request
from pathlib import Path
from urllib.parse import urlencode, urlparse
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
VISITS = ROOT / "data" / "news" / "visits.csv"
ARTICLES = ROOT / "data" / "news" / "articles.csv"
AUTO = ROOT / "data" / "news" / "auto.csv"  # scripts/news_auto.py が書く自動の記事（指示書 057）
AUTO_VISITS = ROOT / "data" / "news" / "auto_visits.csv"  # 公式ページの機械向けの日程から自動で作った来日公演（指示書 057）
BIG = ROOT / "data" / "news" / "big_acts.csv"
OUT = ROOT / "docs" / "data" / "news.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
FACES = ROOT / "docs" / "data" / "faces.json"
THUMBS = ROOT / "data" / "thumbs"
PICS = ROOT / "docs" / "img" / "news"
CREDITS = ROOT / "data" / "news" / "photo_credits.csv"
USER_AGENT = "school-of-rock-blackboard/1.0 (https://github.com/raijyo/school-of-rock-blackboard)"
IMG_COLS = ["image", "image_author", "image_license", "image_note"]
IMG_EXT = (".jpg", ".jpeg", ".png", ".gif", ".webp", ".svg", ".tif", ".tiff")
COLS = ["artist", "artist_id", "start_date", "end_date", "city", "venue", "title",
        "official_url", "source_url", "checked_at", "status", "room", "image", "image_author", "image_license", "image_note"]
OLD_COLS = ["old_start_date", "old_venue"]
STATUSES = {"", "変更", "中止"}
# 教室（指示書 016）。黒板にいる人は graph.json の rooms[0]、いない人は room の列。空は「そのほか」の面
ROOMS = ["rock", "blues", "jazz", "soul", "hiphop", "pop", "electronic", "folk", "reggae", "classical"]
# ニュース（指示書 016）
A_COLS = ["id", "date", "kind", "artist", "artist_id", "room", "headline", "summary",
          "source_name", "source_url", "source_url2", "checked_at", "lang", "image", "image_author", "image_license", "image_note"]
KINDS = ["新譜", "再結成・解散", "受賞", "ツアー", "インタビュー", "ゴシップ", "訃報", "そのほか"]
HEAD_MAX, SUM_MIN, SUM_MAX = 30, 60, 150
B_COLS = ["artist", "venue", "capacity", "source_url", "checked_at"]


def norm(s):
    return " ".join((s or "").split()).lower()


def key(r, start="start_date", venue="venue"):
    return (norm(r.get("artist")), (r.get(start) or "").strip(), norm(r.get(venue)))


def read(path, optional=()):
    """CSV を読む。optional の列はなくてもよい（届いたファイルには status の列がないことがある）"""
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        missing = [c for c in COLS if c not in (rd.fieldnames or []) and c not in optional and c != "room" and c not in IMG_COLS]
        if missing:
            raise SystemExit(f"{path}: 列が足りません: {', '.join(missing)}")
        return [{k: (v or "").strip() for k, v in r.items() if k} for r in rd]


def write(rows):
    rows.sort(key=lambda r: (r["start_date"], norm(r["artist"]), norm(r["venue"])))
    with open(VISITS, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS, lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def graph_nodes():
    try:
        g = read_graph(GRAPH)
    except FileNotFoundError:
        return {}
    return {n["id"]: n for n in g.get("nodes", [])}


def alt_ids(nodes):
    """graph.json の人の前の ID（別名 alt。指示書 037）。前の ID で書いた行も、その人の行とみなす"""
    return {a for n in nodes.values() for a in n.get("alt") or []}


def date_ok(s):
    try:
        return dt.date.fromisoformat(s).isoformat() == s
    except ValueError:
        return False


def url_ok(s):
    u = urlparse(s)
    return u.scheme in ("http", "https") and bool(u.netloc) and "." in u.netloc


def check_image(r, where):
    """画像の列（指示書 050）: Wikimedia Commons のファイル名なら、作者とライセンスも書く"""
    errs = []
    img, au, li = r.get("image", ""), r.get("image_author", ""), r.get("image_license", "")
    if img == "-":
        if au or li:
            errs.append(f"{where}: image が「-」（写真を使わない）なのに、作者かライセンスが書いてある")
        return errs
    if img:
        if img.lower().startswith(("file:", "http")) or not img.lower().endswith(IMG_EXT):
            errs.append(f"{where}: image は Wikimedia Commons のファイル名だけを書く（File: や URL は付けない。{img!r}）")
        if not au:
            errs.append(f"{where}: image_author（写真の作者）が空")
        if not li:
            errs.append(f"{where}: image_license（写真のライセンス）が空")
    elif au or li or r.get("image_note"):
        errs.append(f"{where}: image が空なのに、作者・ライセンス・説明のどれかが書いてある")
    return errs


def check(rows, nodes):
    """間違いの一覧を返す（空なら合格）"""
    errs = []
    seen = {}
    for i, r in enumerate(rows, start=2):  # 1行目は見出し
        where = f"{i}行目（{r.get('artist') or '名前なし'}）"
        if not r.get("artist"):
            errs.append(f"{where}: artist が空")
        for c in ("start_date", "end_date", "checked_at"):
            if not date_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が YYYY-MM-DD の正しい日付ではない（{r.get(c)!r}）")
        if date_ok(r.get("start_date", "")) and date_ok(r.get("end_date", "")) and r["end_date"] < r["start_date"]:
            errs.append(f"{where}: end_date が start_date より前")
        for c in ("official_url", "source_url"):
            if not url_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が空か、URL ではない（{r.get(c)!r}）")
        for c in ("city", "venue"):
            if not r.get(c):
                errs.append(f"{where}: {c} が空")
        if r.get("status", "") not in STATUSES:
            errs.append(f"{where}: status は空・変更・中止のどれか（{r.get('status')!r}）")
        aid = r.get("artist_id", "")
        if aid and nodes and aid not in nodes and aid not in alt_ids(nodes):
            errs.append(f"{where}: artist_id が graph.json にない（{aid}）")
        if r.get("room", "") and r["room"] not in ROOMS:
            errs.append(f"{where}: room は {', '.join(ROOMS)} のどれか（{r.get('room')!r}）")
        errs += check_image(r, where)
        k = key(r)
        if k in seen:
            errs.append(f"{where}: {seen[k]}行目と同じ公演（アーティスト・初日・会場が同じ）")
        else:
            seen[k] = i
    return errs


def read_any(path, cols):
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        missing = [c for c in cols if c not in (rd.fieldnames or []) and c not in IMG_COLS]
        if missing:
            raise SystemExit(f"{path}: 列が足りません: {', '.join(missing)}")
        return [{k: (v or "").strip() for k, v in r.items() if k} for r in rd]


def check_articles(rows, nodes):
    """来日以外のニュース（articles.csv）を確かめる（指示書 016）"""
    errs, ids, seen = [], set(), {}
    for i, r in enumerate(rows, start=2):
        where = f"articles {i}行目（{r.get('id') or 'ID なし'}）"
        rid = r.get("id", "")
        if not rid:
            errs.append(f"{where}: id が空")
        elif rid in ids:
            errs.append(f"{where}: id が重なっている")
        ids.add(rid)
        for c in ("date", "checked_at"):
            if not date_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が YYYY-MM-DD の正しい日付ではない（{r.get(c)!r}）")
        kind = r.get("kind", "")
        if kind not in KINDS:
            errs.append(f"{where}: kind は {'／'.join(KINDS)} のどれか（{kind!r}）")
        if not r.get("artist"):
            errs.append(f"{where}: artist が空")
        aid = r.get("artist_id", "")
        if aid and nodes and aid not in nodes and aid not in alt_ids(nodes):
            errs.append(f"{where}: artist_id が graph.json にない（{aid}）")
        if r.get("room", "") and r["room"] not in ROOMS:
            errs.append(f"{where}: room は {', '.join(ROOMS)} のどれか（{r.get('room')!r}）")
        hd, sm = r.get("headline", ""), r.get("summary", "")
        if not hd or len(hd) > HEAD_MAX:
            errs.append(f"{where}: 見出しが {len(hd)} 字（1〜{HEAD_MAX}字にする）")
        if not SUM_MIN <= len(sm) <= SUM_MAX:
            errs.append(f"{where}: 本文が {len(sm)} 字（{SUM_MIN}〜{SUM_MAX}字にする）")
        name = r.get("source_name", "")
        if not name:
            errs.append(f"{where}: source_name（出典の名前）が空")
        if not url_ok(r.get("source_url", "")):
            errs.append(f"{where}: source_url が空か、URL ではない（{r.get('source_url')!r}）")
        u2 = r.get("source_url2", "")
        if u2 and not url_ok(u2):
            errs.append(f"{where}: source_url2 が URL ではない（{u2!r}）")
        if u2 and u2 == r.get("source_url"):
            errs.append(f"{where}: source_url と source_url2 が同じ")
        if kind in ("訃報", "再結成・解散") and not u2 and "公式" not in name:
            errs.append(f"{where}: {kind}は、公式の発表（source_name に「公式」）か、別々の出典2つで確かめる")
        if kind == "ゴシップ":
            media = name.split("（")[0].strip()
            if not media or media not in sm:
                errs.append(f"{where}: ゴシップは、だれの話か（媒体名「{media}」）を本文に書く")
        errs += check_image(r, where)
        if r.get("lang", "") not in ("", "ja"):
            errs.append(f"{where}: lang は空か ja（日本語で読める）")
        k = (norm(r.get("artist")), r.get("date"), kind)
        if k in seen:
            errs.append(f"{where}: {seen[k]}行目と同じ人・同じ日・同じ種類")
        else:
            seen[k] = i
    return errs


AUTO_HEAD_MAX, AUTO_SUM = 60, (20, 150)
# 自動の記事の種類。ゴシップは自動では載せない。「来日の知らせ」はメディアの記事で、来日の面に出す（指示書 057）
AUTO_KINDS = [k for k in KINDS if k != "ゴシップ"] + ["来日の知らせ"]
SAME_EVENT_DAYS = 14  # 人が書いた記事と、この日数以内に同じ人・同じ種類なら、同じ出来事とみなす


def check_auto(rows, nodes):
    """自動の記事（auto.csv。指示書 057）を確かめる。決まった形で作るので、見出しと本文の長さの決まりは人の記事と別"""
    errs, ids = [], set()
    for i, r in enumerate(rows, start=2):
        where = f"auto {i}行目（{r.get('id') or 'ID なし'}）"
        rid = r.get("id", "")
        if not rid.startswith("auto-"):
            errs.append(f"{where}: id は auto- で始める")
        elif rid in ids:
            errs.append(f"{where}: id が重なっている")
        ids.add(rid)
        for c in ("date", "checked_at"):
            if not date_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が YYYY-MM-DD の正しい日付ではない（{r.get(c)!r}）")
        if r.get("kind") not in AUTO_KINDS:
            errs.append(f"{where}: kind が使えない（{r.get('kind')!r}。ゴシップは自動では載せない）")
        aid = r.get("artist_id", "")
        if not r.get("artist") or not aid or (nodes and aid not in nodes and aid not in alt_ids(nodes)):
            errs.append(f"{where}: 黒板にいる人（artist_id）だけを載せる（{aid!r}）")
        hd, sm = r.get("headline", ""), r.get("summary", "")
        if not hd or len(hd) > AUTO_HEAD_MAX:
            errs.append(f"{where}: 見出しが {len(hd)} 字（1〜{AUTO_HEAD_MAX}字）")
        if not AUTO_SUM[0] <= len(sm) <= AUTO_SUM[1]:
            errs.append(f"{where}: 本文が {len(sm)} 字（{AUTO_SUM[0]}〜{AUTO_SUM[1]}字）")
        if not r.get("source_name") or not url_ok(r.get("source_url", "")):
            errs.append(f"{where}: 出どころの名前とリンクが要る")
    return errs


def good_auto_visits(rows, human, nodes):
    """自動の来日公演のうち、決まりに合い、人が書いた公演（visits.csv）と重ならないものだけ"""
    good = []
    for r in rows:
        aid = r.get("artist_id", "")
        if not aid or (nodes and aid not in nodes and aid not in alt_ids(nodes)):
            continue
        if not (date_ok(r.get("start_date", "")) and date_ok(r.get("end_date", "")) and r["end_date"] >= r["start_date"]):
            continue
        if not r.get("venue") or not url_ok(r.get("official_url", "")):
            continue
        same = any((v.get("artist_id") == aid or norm(v.get("artist")) == norm(r.get("artist")))
                   and v.get("start_date", "") <= r["end_date"] and r["start_date"] <= (v.get("end_date") or v.get("start_date", ""))
                   for v in human)
        if not same and not any(key(g) == key(r) for g in good):
            good.append(r)
    return good


def good_auto(rows, nodes):
    """決まりに合う自動の記事と、外した行の理由"""
    good, bad = [], []
    for r in rows:
        e = check_auto([r], nodes)
        if e:
            bad += [x.replace("auto 2行目", f"auto（{r.get('id')}）") for x in e]
        elif r["id"] not in {g["id"] for g in good}:
            good.append(r)
    return good, bad


def same_event(a, b):
    """同じ出来事か: 同じ人（ID か名前）・同じ種類で、日付が SAME_EVENT_DAYS 日以内"""
    who = (a.get("artist_id") and a.get("artist_id") == b.get("artist_id")) or norm(a.get("artist")) == norm(b.get("artist"))
    if not who or a.get("kind") != b.get("kind"):
        return False
    try:
        return abs((dt.date.fromisoformat(a["date"]) - dt.date.fromisoformat(b["date"])).days) <= SAME_EVENT_DAYS
    except (KeyError, ValueError):
        return False


def drop_dupes(auto, arts, visits=()):
    """人が書いた記事に同じ出来事があれば、人が書いた方だけを出す。自動の記事どうしも1本にする。
    「来日の知らせ」は、その人のこれからの公演が visits.csv にあれば出さない（人が確かめた公演を出す）"""
    out = []
    planned = {v.get("artist_id") for v in visits if v.get("artist_id") and (v.get("end_date") or v.get("start_date", "")) >= dt.date.today().isoformat()}
    planned |= {norm(v.get("artist")) for v in visits if (v.get("end_date") or v.get("start_date", "")) >= dt.date.today().isoformat()}
    for r in sorted(auto, key=lambda r: (r.get("date", ""), r.get("id", ""))):
        if any(same_event(r, h) for h in arts) or any(same_event(r, o) for o in out):
            continue
        if r.get("kind") == "来日の知らせ" and (r.get("artist_id") in planned or norm(r.get("artist")) in planned):
            continue
        out.append(r)
    return out


def check_big(rows):
    """黒板にいないが、1万人以上入る会場で公演する人（一面に出せる人。指示書 016）"""
    errs = []
    for i, r in enumerate(rows, start=2):
        where = f"big_acts {i}行目（{r.get('artist') or '名前なし'}）"
        if not r.get("artist") or not r.get("venue"):
            errs.append(f"{where}: artist と venue を書く")
        if not (r.get("capacity", "").isdigit() and int(r["capacity"]) >= 10000):
            errs.append(f"{where}: capacity は1万人以上の数字（{r.get('capacity')!r}）")
        if not url_ok(r.get("source_url", "")):
            errs.append(f"{where}: 収容人数を確かめた source_url がない")
        if not date_ok(r.get("checked_at", "")):
            errs.append(f"{where}: checked_at が正しい日付ではない")
    return errs


def room_report(rows, arts, nodes):
    """黒板にいない人で room が空の件数（「そのほか」の面に入る）"""
    v = sum(1 for r in rows if not r.get("artist_id") and not r.get("room"))
    a = sum(1 for r in arts if not r.get("artist_id") and not r.get("room"))
    return f"教室が決まっていない（そのほかの面に入る）: 来日 {v}件、ニュース {a}件"


def fix_id(r, nodes, by_name, log):
    """artist_id を graph.json と照らして直す。名前で1人に決まればその人、決まらなければ空にする"""
    aid = r.get("artist_id", "")
    if aid in nodes and norm(r["artist"]) in (norm(nodes[aid]["name"]), norm(nodes[aid].get("ja"))):
        return
    if aid in nodes and len(norm(r["artist"])) >= 5 and norm(r["artist"]) in norm(nodes[aid]["name"]):
        return  # 自分の名前の付いたバンドの id（Dave Matthews のソロ公演に Dave Matthews Band）
    cand = by_name.get(norm(r["artist"]), [])
    new = cand[0] if len(cand) == 1 else ""
    if new != aid:
        log(f"  ID を直した: {r['artist']}  {aid or '（空）'} → {new or '（空）'}")
        r["artist_id"] = new


def add(path, nodes):
    rows = read(VISITS) if VISITS.exists() else []
    inbox = read(path, optional=("status", "title"))
    by_name = {}
    for nid, n in nodes.items():
        for nm in {norm(n["name"]), norm(n.get("ja"))} - {""}:
            by_name.setdefault(nm, []).append(nid)
    index = {key(r): r for r in rows}
    added = updated = 0
    for r in inbox:
        r = {c: r.get(c, "") for c in COLS + OLD_COLS}
        fix_id(r, nodes, by_name, print)
        st = r["status"]
        old = index.get(key(r, "old_start_date", "old_venue")) if r["old_start_date"] or r["old_venue"] else None
        cur = index.get(key(r))
        if st == "中止":
            target = cur or old
            if not target:
                print(f"  中止の元の公演が見つからないので足さない: {r['artist']} {r['start_date']} {r['venue']}")
                continue
            target["status"] = "中止"
            target["checked_at"] = r["checked_at"] or target["checked_at"]
            if r["official_url"]:
                target["official_url"] = r["official_url"]
            updated += 1
            continue
        if st == "変更" and old is not None and old is not cur:
            # 元の公演を書き換える（増やさない）
            del index[key(old)]
            old.update({c: r[c] for c in COLS})
            if cur is not None and cur is not old:  # 新しい日の公演がすでにあれば、そちらは消す
                rows.remove(cur)
            index[key(old)] = old
            updated += 1
            continue
        if st == "変更" and old is None and cur is None:
            print(f"  変更の元の公演が見つからないので、新しい公演として足した: {r['artist']} {r['start_date']} {r['venue']}")
        if cur is not None:
            cur.update({c: r[c] for c in COLS})
            updated += 1
        else:
            nr = {c: r[c] for c in COLS}
            rows.append(nr)
            index[key(nr)] = nr
            added += 1
    write(rows)
    print(f"{path}: {added}件を足し、{updated}件を更新した（全部で{len(rows)}件）")


def faces():
    try:
        fc = json.loads(FACES.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"faces": {}, "files": {}}
    # 写真の出典は faces_credits.json に分けた（指示書 073）。前の形（faces.json の中）も読める
    cr = FACES.with_name("faces_credits.json")
    if "files" not in fc:
        fc["files"] = json.loads(cr.read_text(encoding="utf-8")).get("files", {}) if cr.exists() else {}
    return fc


def canon(aid, nodes):
    """前の ID（別名）を今の ID に"""
    if not aid or aid in nodes:
        return aid
    for n in nodes.values():
        if aid in (n.get("alt") or []):
            return n["id"]
    return aid


def credits():
    """黒板の写真のうち、Commons のページで作者・ライセンス・本人かを確かめたもの（指示書 050）"""
    try:
        with open(CREDITS, encoding="utf-8-sig", newline="") as f:
            return {r["file"]: r for r in csv.DictReader(f) if r.get("file") and r.get("author") and r.get("license") and r.get("depicts")}
    except FileNotFoundError:
        return {}


def pic_of(r, nodes, fc, cr=None):
    """その行の画像（指示書 050）。image の列 → 黒板の写真（docs/img/news/<id>.jpg）→ なし（画面でチラシ風の絵）"""
    img = r.get("image", "")
    if img:
        p = {"src": "https://commons.wikimedia.org/wiki/Special:FilePath/" + img.replace(" ", "_") + "?width=320",
             "file": img, "author": r.get("image_author", ""), "license": r.get("image_license", "")}
        if r.get("image_note"):
            p["note"] = r["image_note"]
        return p
    if img == "-":
        return None  # 写真を使わない（チラシ風の絵）
    aid = canon(r.get("artist_id", ""), nodes)
    f = fc.get("files", {}).get(aid) if aid else None
    c = (cr or {}).get(f) if f else None
    if f and c and (PICS / f"{aid}.jpg").exists():
        return {"src": f"img/news/{aid}.jpg", "file": f, "author": c["author"], "license": c["license"], "board": True}
    return None


def missing_pics(rows, arts, nodes, fc, cr):
    """黒板に写真があるのに、切り出した写真のファイルがない人（--thumbs で作る）と、作者・ライセンスを確かめていない写真"""
    files, credit = set(), set()
    for r in list(rows) + list(arts):
        aid = canon(r.get("artist_id", ""), nodes)
        if r.get("image") or not aid or aid not in fc.get("files", {}):
            continue
        if not (PICS / f"{aid}.jpg").exists():
            files.add(f"{r.get('artist')}（{aid}）")
        if fc["files"][aid] not in cr:
            credit.add(f"{r.get('artist')}: {fc['files'][aid]}")
    return sorted(files), sorted(credit)


def plain(html):
    """Commons の説明（HTML）を文字だけにする"""
    return " ".join(re.sub(r"<[^>]+>", " ", html or "").replace("&amp;", "&").replace("&nbsp;", " ").split())


def commons_info(file):
    """Commons のファイルの作者・ライセンス・説明・分類。なければ None"""
    q = urlencode({"action": "query", "format": "json", "titles": "File:" + file, "prop": "imageinfo|categories",
                   "iiprop": "extmetadata", "cllimit": "max", "redirects": 1})
    req = urllib.request.Request("https://commons.wikimedia.org/w/api.php?" + q, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as res:
        page = next(iter(json.load(res)["query"]["pages"].values()))
    if "imageinfo" not in page:
        return None
    m = {k: plain(str(v.get("value", ""))) for k, v in page["imageinfo"][0].get("extmetadata", {}).items()}
    return {"author": m.get("Artist", ""), "license": m.get("LicenseShortName", ""), "desc": m.get("ImageDescription", ""),
            "cats": [c["title"].split(":", 1)[-1] for c in page.get("categories", [])]}


def credit_of(names, info):
    """使ってよい写真なら (作者, ライセンス, 本人だと分かった所)。決まりは data/news/README.md「画像を付ける」"""
    if not info or not info["author"] or len(info["author"]) > 120:
        return None
    if not re.match(r"(CC BY(-SA)? \d|CC0|Public domain|Attribution)", info["license"], re.I):
        return None
    if any("deletion" in c.lower() for c in info["cats"]):
        return None
    for nm in names:
        pat = re.compile(r"(?<!\w)" + re.escape(norm(nm).rstrip(".")) + r"(?!\w)")
        for c in info["cats"]:
            if pat.search(norm(c)):
                return info["author"], info["license"], f"分類「{c}」"
        if pat.search(norm(info["desc"])):
            return info["author"], info["license"], f"説明「{info['desc'][:60]}」"
    return None


def make_credits(rows, arts, nodes, fc, cr):
    """まだ確かめていない黒板の写真を Commons で確かめて、photo_credits.csv に足す。確かめられない写真は足さない"""
    todo = {}
    for r in list(rows) + list(arts):
        aid = canon(r.get("artist_id", ""), nodes)
        f = fc.get("files", {}).get(aid) if aid and not r.get("image") else None
        if f and f not in cr:
            todo[f] = [x for x in (nodes[aid]["name"], nodes[aid].get("ja")) if x]
    new = []
    for f, names in sorted(todo.items()):
        try:
            c = credit_of(names, commons_info(f))
        except (OSError, ValueError, KeyError) as e:
            print(f"  読めなかった: {f}（{e}）")
            continue
        if c:
            new.append([f, *c, dt.date.today().isoformat()])
        else:
            print(f"  確かめられない（チラシ風の絵のまま）: {names[0]}: {f}")
    if new:
        with open(CREDITS, "a", encoding="utf-8", newline="") as out:
            csv.writer(out, lineterminator="\n").writerows(new)
    print(f"photo_credits.csv: {len(new)}枚を足した（確かめたのは{len(todo)}枚）")


def not_listed(names, rows, nodes):
    """名前の一覧のうち、これからの公演が visits.csv にない人。黒板にいる人を先に出す"""
    today = dt.date.today().isoformat()
    have = [norm(r["artist"]) for r in rows if r["end_date"] >= today]
    board = {norm(x) for n in nodes.values() for x in (n["name"], n.get("ja")) if x}
    out = [n for n in dict.fromkeys(x.strip() for x in names) if n and not any(norm(n) in h or h in norm(n) for h in have)]
    return [n for n in out if norm(n) in board], [n for n in out if norm(n) not in board]


def make_thumbs(rows, arts, nodes, fc):
    """記事と公演の人の黒板の写真を、1人1枚の小さな画像にする（スマホで読む量を減らすため。指示書 050）"""
    from PIL import Image
    PICS.mkdir(parents=True, exist_ok=True)
    want, made = set(), 0
    for r in list(rows) + list(arts):
        aid = canon(r.get("artist_id", ""), nodes)
        if aid and aid in fc.get("files", {}) and aid in nodes and nodes[aid].get("qid"):
            want.add(aid)
            out = PICS / f"{aid}.jpg"
            src = THUMBS / f"{nodes[aid]['qid']}.jpg"
            if out.exists() or not src.exists():
                continue
            Image.open(src).convert("RGB").save(out, "JPEG", quality=82, optimize=True, progressive=True)
            made += 1
    gone = 0
    for f in PICS.glob("*.jpg"):
        if f.stem not in want:
            f.unlink()
            gone += 1
    print(f"docs/img/news/: {made}枚を作り、{gone}枚を消した（使うのは{len(want)}人）")


def build(rows, arts=(), big=(), nodes=None, fc=None, cr=None, auto=(), auto_visits=()):
    nodes = nodes or {}
    fc = fc or {"faces": {}, "files": {}}
    cr = cr or {}
    visits = [{c: r.get(c, "") for c in COLS} for r in rows]
    visits += [{**{c: r.get(c, "") for c in COLS}, "auto": 1} for r in good_auto_visits(auto_visits, rows, nodes)]
    for v in visits:
        p = pic_of(v, nodes, fc, cr)
        if p:
            v["pic"] = p
    visits.sort(key=lambda r: (r["start_date"], norm(r["artist"]), norm(r["venue"])))
    checked = max((r["checked_at"] for r in visits if not r.get("auto")), default="")
    articles = [{c: r.get(c, "") for c in A_COLS} for r in arts]
    # 自動の記事（指示書 057）。画面で「自動」と出し、人が書いた記事と見分けられるようにする
    articles += [{**{c: r.get(c, "") for c in A_COLS}, "auto": 1} for r in drop_dupes(auto, arts, rows)]
    for v in articles:
        p = pic_of(v, nodes, fc, cr)
        if p:
            v["pic"] = p
    articles.sort(key=lambda r: (r["date"], r["id"]), reverse=True)
    return {"checked_at": checked, "count": len(visits), "visits": visits,
            "articles_checked_at": max((r["checked_at"] for r in articles if not r.get("auto")), default=""),
            "articles": articles, "big_acts": [{c: r.get(c, "") for c in B_COLS} for r in big]}


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, indent=1) + "\n"


def main():
    ap = argparse.ArgumentParser(description="校内News（来日情報）のデータ")
    ap.add_argument("--check", action="store_true", help="確かめるだけ")
    ap.add_argument("--add", metavar="CSV", help="届いた調査結果を visits.csv に足す")
    ap.add_argument("--json-is-current", action="store_true", help="news.json が visits.csv と合っているか")
    ap.add_argument("--file", default=None, help="確かめる CSV（初めは data/news/visits.csv）")
    ap.add_argument("--articles", default=None, help="確かめるニュースの CSV（初めは data/news/articles.csv）")
    ap.add_argument("--big", default=None, help="確かめる大きな会場の CSV（初めは data/news/big_acts.csv）")
    ap.add_argument("--thumbs", action="store_true", help="記事と公演の人の写真を docs/img/news/ に作る（Pillow が要る）")
    ap.add_argument("--credits", action="store_true", help="黒板の写真の作者とライセンスを Commons で確かめて photo_credits.csv に足す")
    ap.add_argument("--missing", metavar="FILE", help="名前の一覧（1行に1人）のうち、これからの公演がない人を出す")
    a = ap.parse_args()
    global VISITS, ARTICLES, BIG
    if a.file:
        VISITS = Path(a.file)
        if not a.articles:
            ARTICLES = Path(a.file).with_name("articles.csv")
        if not a.big:
            BIG = Path(a.file).with_name("big_acts.csv")
    if a.articles:
        ARTICLES = Path(a.articles)
    if a.big:
        BIG = Path(a.big)
    nodes = graph_nodes()
    if a.add:
        add(a.add, nodes)
    rows = read(VISITS)
    arts = read_any(ARTICLES, A_COLS) if ARTICLES.exists() else []
    big = read_any(BIG, B_COLS) if BIG.exists() else []
    auto = read_any(AUTO, A_COLS) if AUTO.exists() and not a.file else []
    # 自動の記事は、決まりに合わない行だけ外して知らせる（自動の分で人の記事の更新を止めない）
    auto, bad = good_auto(auto, nodes)
    auto_visits = read_any(AUTO_VISITS, ["artist", "artist_id", "start_date", "end_date", "venue", "official_url"]) if AUTO_VISITS.exists() and not a.file else []
    for e in bad:
        print(f"外した自動の記事: {e}")
    errs = check(rows, nodes) + check_articles(arts, nodes) + check_big(big)
    if errs:
        print("\n".join(errs))
        print(f"間違いが {len(errs)} 件あります")
        sys.exit(1)
    print(f"{VISITS.name}: {len(rows)}件、{ARTICLES.name}: {len(arts)}件、{BIG.name}: {len(big)}件、{AUTO.name}: {len(auto)}件、間違いなし")
    print(room_report(rows, arts, nodes))
    if a.missing:
        on, off = not_listed(Path(a.missing).read_text(encoding="utf-8").splitlines(), rows, nodes)
        print(f"載っていない人（黒板にいる {len(on)}人）: {'、'.join(on) or 'なし'}")
        print(f"載っていない人（黒板にいない {len(off)}人）: {'、'.join(off) or 'なし'}")
        return
    fc = faces()
    if a.credits:
        make_credits(rows, arts, nodes, fc, credits())
    if a.thumbs:
        make_thumbs(rows, arts, nodes, fc)
    cr = credits()
    miss, nocredit = missing_pics(rows, arts, nodes, fc, cr)
    if miss:
        print(f"黒板に写真があるのに、記事用の写真のファイルがない人が {len(miss)} 人（python scripts/news.py --thumbs で作る）: {'、'.join(miss[:10])}")
    if nocredit:
        print(f"作者・ライセンス・本人かを確かめていない黒板の写真が {len(nocredit)} 枚（確かめるまでチラシ風の絵。data/news/photo_credits.csv に書く）: {'、'.join(nocredit[:10])}")
    if a.check:
        return
    text = dump(build(rows, arts, big, nodes, fc, cr, auto, auto_visits))
    if a.json_is_current:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            print("docs/data/news.json が visits.csv と合っていません。python scripts/news.py で作り直してください")
            sys.exit(1)
        print("docs/data/news.json は最新")
        return
    OUT.write_text(text, encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)} を作った")


if __name__ == "__main__":
    main()
