"""特別授業（先生の全アルバム解説）の書き方を確かめる（指示書 014）。

使い方:
  python scripts/lessons.py --check            # docs/data/lessons/*.json を全部確かめる
  python scripts/lessons.py --check FILE.json  # 1つだけ確かめる

確かめること: 枚数、発売日の形と順番、空の欄、解説の字数（1枚300〜500字。全曲紹介 tracks のある1枚は800〜1500字）、
聴きどころの曲（2〜3曲）、出典の URL（1枚2つ以上。tracks のある1枚は3つ以上）、影響の人の ID が graph.json にいるか、
全曲紹介（曲順、面と曲番号、紹介文80〜200字、同じ紹介文がないこと、曲ごとの出典）、Spotify のアルバムの ID の形。
書き方は docs/data/lessons/README.md にある。
"""
import argparse
import datetime as dt
import json
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ids  # noqa: E402  前の ID を別名（alt）として扱う（指示書 037）
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）
import wording  # noqa: E402  言い回しの「見直してほしい所」（指示書 097）

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "docs" / "data" / "lessons"
GRAPH = ROOT / "docs" / "data" / "graph.json"
TEACHERS = ROOT / "docs" / "data" / "teachers.json"
TEXT_PARTS = ("period", "change", "about", "comment")  # 解説の字数に数える欄
MIN_CHARS, MAX_CHARS = 300, 500
DEEP_MIN, DEEP_MAX = 800, 1500        # 全曲紹介（tracks）のある1枚（指示書 018）
NOTE_MIN, NOTE_MAX = 80, 200          # 1曲の紹介文
SCORE_NOTE_MIN = 40                   # 演奏だけの映画音楽の面の紹介文（指示書 020）
TRACK_KEYS = ("side", "no", "title", "title_ja", "length", "writers", "vocal", "note")
# 深い解説（指示書 043）: data/lessons/deep/<先生のid>/<ファイル>.md。今ある解説と曲の紹介は1字も変えない
DEEP_DIR = LESSONS / "deep"
DEEP_ALBUM = (2500, 4000)      # 1枚
DEEP_PICK = (200, 900)         # 聴きどころの曲（ふつうは500字から。書けることが少ない短い曲は200字から）
DEEP_TRACK = (200, 600)        # ほかの曲（語ることがあるものだけ）
DEEP_PARA = 200                # 1段落（スマホで4行ほど）の字数の上限
DEEP_BANNED = ["名曲", "天才", "伝説的", "圧倒的", "唯一無二", "過言ではない", "魂の", "奇跡"]
LEFTOVER = re.compile(r"[〇○]{2}|（年）|TODO|（[^（）]*(?:出典で|確かめて?[）、]|として書く|要確認|要出典)[^（）]*）")  # 書きかけのメモの消し忘れ
FROZEN = ("period", "change", "about", "comment")


def url_ok(s):
    u = urlparse(s or "")
    return u.scheme == "https" and "." in u.netloc


def date_ok(s):
    try:
        return dt.date.fromisoformat(s).isoformat() == s
    except (TypeError, ValueError):
        return False


WORD_KEYS = {"album": "アルバム", "count": "枚目", "this": "この1枚", "release": "発売", "tracks": "全曲"}  # 画面の言葉の切りかえ（指示書 058）
LENGTH = re.compile(r"\d{1,2}:\d{2}|約\d{1,3}分")  # 長さ。クラシックは「約12分」（演奏で変わる）


def check_meta(d, where, nodes, partial=False):
    """先生全体のこと（lesson.json、または組み上げた JSON の albums 以外）"""
    errs = []
    err = errs.append
    if nodes and d.get("id") not in nodes:
        err(f"{where}: id が graph.json にいない（{d.get('id')!r}）")
    for k in ("name", "ja", "scope", "note", "checked_at"):
        if not d.get(k):
            err(f"{where}: {k} が空")
    if not date_ok(d.get("checked_at")):
        err(f"{where}: checked_at が YYYY-MM-DD ではない")
    w = d.get("words")
    if w is not None:
        if not isinstance(w, dict) or set(w) - set(WORD_KEYS) or not all(isinstance(v, str) and 0 < len(v) <= 12 for v in w.values()):
            err(f"{where}: words は {', '.join(WORD_KEYS)} の欄だけで、12字までの言葉を書く（{w!r}）")
    s = d.get("summary") or {}
    if not partial or s.get("title") or s.get("text"):
        if not (s.get("title") and s.get("text")):
            err(f"{where}: まとめ（summary の title と text）が空")
        if not s.get("sources") or not all(url_ok(u) for u in s.get("sources")):
            err(f"{where}: まとめの出典がない")
    for o in d.get("others") or []:
        if not o.get("title") or not isinstance(o.get("year"), int):
            err(f"{where}: others は title と year（数字）を書く（{o}）")
    if d.get("others") and not d.get("others_sources"):
        err(f"{where}: others の出典（others_sources）がない")
    return errs


def check_album(w, a, nodes, notes_seen):
    """1枚ごと（組み上げた JSON の albums の1つ、または parts/<id>/NN.json）"""
    errs = []
    err = errs.append
    for k in ("title", "title_ja", "release", "label", "period", "change", "about"):
        if not str(a.get(k) or "").strip():
            err(f"{w}: {k} が空")
    if not date_ok(a.get("release", "")):
        err(f"{w}: release が YYYY-MM-DD の正しい日付ではない（{a.get('release')!r}）")
    tracks = a.get("tracks") or []
    if tracks and a.get("no_tracks"):
        err(f"{w}: no_tracks（全曲紹介のない1枚）なのに tracks がある。どちらかにする")
    lo, hi = (DEEP_MIN, DEEP_MAX) if tracks else (MIN_CHARS, MAX_CHARS)
    n = sum(len(a.get(k) or "") for k in TEXT_PARTS)
    if not lo <= n <= hi:
        err(f"{w}: 解説が {n} 字（{lo}〜{hi}字にする）")
    if a.get("spotify") and not re.fullmatch(r"[0-9A-Za-z]{22}", a.get("spotify") or ""):
        err(f"{w}: spotify はアルバムの ID（22文字の英数字）だけを書く。分からなければ \"\"（{a.get('spotify')!r}）")
    errs.extend(check_tracks(w, a, tracks, nodes, notes_seen))
    picks = a.get("picks") or []
    if not 2 <= len(picks) <= 3 or any(not (p.get("title") and p.get("note")) for p in picks):
        err(f"{w}: 聴きどころの曲は2〜3曲で、title と note を書く")
    src = a.get("sources") or []
    if tracks and len(src) < 3:
        err(f"{w}: 全曲紹介のある1枚は、出典を3つ以上にする")
    if len(src) < 2 or not all(url_ok(u) for u in src) or len(set(src)) != len(src):
        err(f"{w}: 出典は https の URL を2つ以上（重ならないように）")
    for side in ("influenced_by", "influenced"):
        for p in a.get(side) or []:
            if not p.get("name"):
                err(f"{w}: {side} に名前のない人がいる")
            if p.get("id") and nodes and p["id"] not in nodes:
                err(f"{w}: {side} の {p.get('name')} の id が graph.json にいない")
    return errs


def check_lesson(path, nodes):
    errs = []
    err = errs.append
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"{path.name}: JSON として読めない（{e}）"]
    if path.stem != d.get("id"):
        err(f"{path.name}: ファイル名と id が違う（{d.get('id')}）")
    errs += check_meta(d, path.name, nodes, partial=bool(d.get("partial")))
    albums = d.get("albums") or []
    if not albums:
        err(f"{path.name}: albums が空")
    prev = ""
    notes_seen = {}
    for i, a in enumerate(albums, 1):
        w = f"{path.name} {i}枚目（{a.get('title') or '題名なし'}）"
        r = a.get("release", "")
        if date_ok(r) and r < prev:
            err(f"{w}: 発売日が前の1枚より前（{r} < {prev}）。発売順に並べる")
        elif date_ok(r):
            prev = r
        errs.extend(check_album(w, a, nodes, notes_seen))
    errs.extend(check_deep(path, d, nodes))
    return errs


def check_tracks(w, a, tracks, nodes, notes_seen):
    """全曲紹介（指示書 018）。曲順に、A面1曲目から並べる。面のない CD は side を書かず、1曲目から（指示書 058）"""
    errs = []
    if not tracks:
        return errs
    sideless = all(not t.get("side") for t in tracks)
    if not sideless and any(not t.get("side") for t in tracks):
        errs.append(f"{w}: side（面）を書く曲と書かない曲がまざっている。面のない CD は全部の曲で side を書かない")
    expect_side, expect_no = ("", 1) if sideless else ("A", 1)
    for t in tracks:
        tw = f"{w} {t.get('side') or ''}{t.get('no')}「{t.get('title') or '曲名なし'}」"
        for k in TRACK_KEYS:
            if k == "side" and sideless or k == "vocal" and t.get("instrumental"):
                continue
            if not str(t.get(k) or "").strip():
                errs.append(f"{tw}: {k} が空" + ("（演奏だけの曲なら \"instrumental\": true を書く）" if k == "vocal" else ""))
        side, no = t.get("side") or "", t.get("no")
        if not sideless and side != expect_side and side == chr(ord(expect_side) + 1) and no == 1:
            expect_side, expect_no = side, 1
        if (side, no) != (expect_side, expect_no):
            where = f"{expect_no}曲目" if sideless else f"{expect_side}面{expect_no}曲目"
            errs.append(f"{tw}: 曲順が飛んでいる（{where}のはず）")
        expect_side, expect_no = side or expect_side, (no or 0) + 1
        if not LENGTH.fullmatch(str(t.get("length") or "")):
            errs.append(f"{tw}: length は 2:52 の形（クラシックは「約12分」）で書く")
        note = t.get("note") or ""
        # 演奏だけの映画音楽の面（『イエロー・サブマリン』のB面、score_side）は40字からでよい（指示書 020）
        lo = SCORE_NOTE_MIN if a.get("score_side") and side == a.get("score_side") else NOTE_MIN
        if not lo <= len(note) <= NOTE_MAX:
            errs.append(f"{tw}: 紹介文が {len(note)} 字（{lo}〜{NOTE_MAX}字にする）")
        if note in notes_seen:
            errs.append(f"{tw}: 紹介文が {notes_seen[note]} と同じ")
        notes_seen.setdefault(note, tw)
        src = t.get("sources") or []
        if not src or not all(url_ok(u) for u in src):
            errs.append(f"{tw}: 曲の事実を確かめた出典（https の URL）を1つ以上書く")
        o = t.get("original")
        if o is not None:
            if not o.get("name"):
                errs.append(f"{tw}: original（カバー曲の元の歌手）の name が空")
            if o.get("id") and nodes and o["id"] not in nodes:
                errs.append(f"{tw}: original の id が graph.json にいない")
    picks = {p.get("title", "").lower().replace("mr.", "mister") for p in a.get("picks") or []}
    marked = {t.get("title", "").lower().replace("mr.", "mister") for t in tracks if t.get("pick")}
    if picks != marked:
        errs.append(f"{w}: 聴きどころの曲（picks）と、全曲の中の印（pick）が合わない")
    return errs


def parse_md(text):
    """--- で囲んだ頭と本文（scripts/stories.py と同じ形）"""
    m = re.match(r"\A---\n(.*?)\n---\n?(.*)\Z", text, re.S)
    out = {"sources": [], "body": m.group(2) if m else text, "_ok": bool(m)}
    if not m:
        return out
    key = None
    for line in m.group(1).split("\n"):
        km = re.match(r"^([a-z_]+):\s*(.*)$", line)
        if km:
            key = km.group(1)
            if key != "sources":
                out[key] = km.group(2).strip().strip("\"'")
            continue
        sm = re.match(r"^\s+-\s*(.+)$", line)
        if sm and key == "sources":
            parts = [x.strip() for x in sm.group(1).split("|")]
            if len(parts) >= 3:
                out["sources"].append({"lang": parts[0], "title": " | ".join(parts[1:-1]), "url": parts[-1]})
    return out


LINK = re.compile(r"\[([^\]\n]+)\]\((id|listen):([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)")


def deep_chars(body):
    """字数に数える本文: 見出しを除き、[名前](id:…) は名前だけ、[▶ 聴く](listen:…) は数えない、空白を除く"""
    t = "\n".join(l for l in body.split("\n") if not l.startswith("#"))
    t = LINK.sub(lambda m: m.group(1) if m.group(2) == "id" else "", t)
    return len(re.sub(r"\s", "", t))


def frozen_digest(d):
    """今ある解説（period・change・about・comment）と曲の紹介（note）の指紋。深い解説を足しても変わらないことを確かめる"""
    import hashlib
    h = hashlib.sha256()
    for a in d.get("albums") or []:
        for k in FROZEN:
            h.update((a.get(k) or "").encode("utf-8") + b"\0")
        for t in a.get("tracks") or []:
            h.update((t.get("note") or "").encode("utf-8") + b"\0")
    return h.hexdigest()


def check_deep(path, d, nodes):
    """深い解説の決まり（指示書 043）"""
    errs = []
    lid = d.get("id")
    folder = DEEP_DIR / str(lid)
    used = []
    for i, a in enumerate(d.get("albums") or [], 1):
        w = f"{path.name} {i}枚目（{a.get('title')}）"
        titles = {t.get("title", "").lower() for t in a.get("tracks") or []}
        want = []
        if a.get("deep"):
            want.append((a["deep"], DEEP_ALBUM, w, 3))
        for t in a.get("tracks") or []:
            if t.get("deep"):
                want.append((t["deep"], DEEP_PICK if t.get("pick") else DEEP_TRACK, f"{w}「{t.get('title')}」", 1))
        for key, (lo, hi), ww, quotes in want:
            used.append(key)
            if not re.fullmatch(r"[a-z0-9-]+", key):
                errs.append(f"{ww}: deep は英小文字・数字・- だけのファイル名にする（{key!r}）")
                continue
            f = folder / f"{key}.md"
            if not f.exists():
                errs.append(f"{ww}: 深い解説のファイル {f.relative_to(ROOT)} がない")
                continue
            s = parse_md(f.read_text(encoding="utf-8"))
            if not s["_ok"]:
                errs.append(f"{f.name}: 最初と頭の終わりに「---」の行がない")
            for k in ("title", "lead", "checked_at"):
                if not s.get(k):
                    errs.append(f"{f.name}: 頭に「{k}:」がない")
            body = s["body"]
            n = deep_chars(body)
            if not lo <= n <= hi:
                errs.append(f"{f.name}: 本文が {n} 字（{lo}〜{hi}字にする）")
            if (lo, hi) == DEEP_ALBUM and len(re.findall(r"^## ", body, re.M)) < 4:
                errs.append(f"{f.name}: 1枚の解説は、章の題（## …）で4つ以上に分ける")
            for wd in DEEP_BANNED:
                if wd in body or wd in s.get("title", ""):
                    errs.append(f"{f.name}: 使わない言葉「{wd}」がある。何の音が、どこで、なぜ胸を打つのかを具体的に書く")
            for m in LEFTOVER.finditer("\n".join([s.get("title", ""), s.get("lead", ""), body])):
                errs.append(f"{f.name}: 書きかけのメモ「{m.group(0)}」が残っている")
            if re.search(r"<[a-zA-Z/!]", body):
                errs.append(f"{f.name}: HTML のタグは使えない")
            for m in re.finditer(r"\[[^\]\n]*\]\(([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)", body):
                tgt = m.group(1)
                if tgt.startswith("id:"):
                    if nodes and tgt[3:] not in nodes:
                        errs.append(f"{f.name}: [名前](id:…) の id が graph.json にいない（{tgt[3:][:40]}）")
                elif tgt.startswith("listen:"):
                    if tgt[7:].lower() not in titles:
                        errs.append(f"{f.name}: ▶ 聴く の曲名が、この1枚の曲にない（{tgt[7:]}）")
                else:
                    errs.append(f"{f.name}: 本文のリンクは [名前](id:…) と [▶ 聴く: 曲名](listen:曲名) だけ（{tgt[:40]}）")
            for p in re.split(r"\n\s*\n", body):
                p = p.strip()
                if p and not p.startswith("#") and deep_chars(p) > DEEP_PARA:
                    errs.append(f"{f.name}: 段落が長い（{deep_chars(p)}字。{DEEP_PARA}字までに分ける）: 「{p[:20]}…」")
            srcs = s["sources"]
            if len(srcs) < 2 or not all(url_ok(x["url"]) for x in srcs):
                errs.append(f"{f.name}: 出典は https の URL を2つ以上")
            if srcs and sum(1 for x in srcs if x["lang"].lower() not in ("ja", "jp")) * 2 < len(srcs):
                errs.append(f"{f.name}: 日本以外の音楽は、出典の半分以上を英語の資料にする")
    if folder.exists():
        for f in folder.glob("*.md"):
            if f.stem not in used:
                errs.append(f"{f.relative_to(ROOT)}: どの1枚・曲の deep からも使われていない")
        fz = folder / "frozen.json"
        if fz.exists():
            want = json.loads(fz.read_text(encoding="utf-8")).get("digest")
            if want != frozen_digest(d):
                errs.append(f"{path.name}: 今ある解説（period・change・about・comment）か曲の紹介（note）が変わっている。深い解説は別のファイルに書き、今の文は1字も変えない")
        elif used:
            errs.append(f"{fz.relative_to(ROOT)} がない（python scripts/lessons.py --deep-index で作る）")
    return errs


def deep_index(path):
    """data/lessons/deep/<id>/index.json（題・書き出し・字数）と frozen.json（今の文の指紋）を作る"""
    d = json.loads(path.read_text(encoding="utf-8"))
    folder = DEEP_DIR / d["id"]
    if not folder.exists():
        return None
    files = {}
    for f in sorted(folder.glob("*.md")):
        s = parse_md(f.read_text(encoding="utf-8"))
        files[f.stem] = {"title": s.get("title", ""), "lead": s.get("lead", ""), "chars": deep_chars(s["body"])}
    (folder / "index.json").write_text(json.dumps({"_": "特別授業の深い解説の一覧（指示書 043。scripts/lessons.py --deep-index で作る）", "files": files}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    if not (folder / "frozen.json").exists():
        (folder / "frozen.json").write_text(json.dumps({"_": "今ある解説と曲の紹介の指紋（指示書 043）。この文は変えない", "digest": frozen_digest(d)}, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return len(files)


# ---------------------------------------------------------------- ほかの生成AIから届いた1枚分（指示書 058）
PARTS = ROOT / "data" / "lessons" / "parts"
PART_PATH = re.compile(r"^data/lessons/parts/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/(lesson|\d{2})\.json$")


def check_part(path, nodes):
    """1枚分（NN.json）か先生全体のこと（lesson.json）を確かめる。間違いは、書いた AI がそのまま直せる日本語で出す"""
    path = Path(path)
    where = f"{path.parent.name}/{path.name}"
    if not re.fullmatch(r"lesson|\d{2}", path.stem):
        return [f"{where}: ファイルの名前は lesson.json か、発売順の2けたの番号（01.json など）にする"]
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"{where}: JSON として読めない（{e}）。カンマの付けすぎ・付け忘れ、かっこの閉じ忘れを見る"]
    if not isinstance(d, dict):
        return [f"{where}: いちばん外側は {{ }} の1つの JSON にする"]
    if path.stem == "lesson":
        errs = []
        if d.get("id") != path.parent.name:
            errs.append(f"{where}: id は、フォルダの名前と同じ（{path.parent.name}）にする")
        if "albums" in d:
            errs.append(f"{where}: lesson.json には albums を書かない（1枚ずつ 01.json などに書く）")
        return errs + check_meta(d, where, nodes, partial=True)
    if "deep" in d:
        return [f"{where}: deep の欄は書かない"]
    return check_album(where, d, nodes, {})


def part_albums(folder, nodes, jackets=None):
    """フォルダの 01.json…から、決まりに合う1枚だけを発売順に。合わないものは理由と一緒に返す。
    spotify が空の1枚には、jackets.json で見つけた番号を入れる（届いたファイルは変えない。指示書 059）"""
    good, bad = [], []
    found = (jackets or {}).get(folder.name) or {}
    for p in sorted(folder.glob("[0-9][0-9].json")):
        e = check_part(p, nodes)
        if e:
            bad.append((p.name, e))
            continue
        a = json.loads(p.read_text(encoding="utf-8"))
        j = found.get(p.stem) or {}
        if not a.get("spotify") and SPOTIFY_ID.fullmatch(j.get("spotify") or ""):
            a["spotify"] = j["spotify"]
        good.append(a)
    good.sort(key=lambda a: a["release"])
    return good, bad


def assemble(nodes, parts=PARTS, out=LESSONS, jackets=None):
    """parts/<id>/ の lesson.json と1枚以上から docs/data/lessons/<id>.json を作り、index.json に足す。
    全部そろっていなくても出す（まとめがまだなら partial: true で、画面は「準備中」）"""
    made = []
    if jackets is None:
        jackets = read_jackets(JACKETS) if parts == PARTS else {}
    for folder in sorted(p for p in parts.glob("*") if p.is_dir()):
        meta_path = folder / "lesson.json"
        if not meta_path.exists():
            print(f"{folder.name}: lesson.json がまだないので組み上げない")
            continue
        e = check_part(meta_path, nodes)
        if e:
            print("\n".join(f"組み上げない: {x}" for x in e))
            continue
        albums, bad = part_albums(folder, nodes, jackets)
        for name, errs in bad:
            print(f"{folder.name}/{name}: 決まりに合わないので、まだ出さない（{len(errs)}件）: {errs[0]}")
        if not albums:
            print(f"{folder.name}: 出せる1枚がまだない")
            continue
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        s = meta.get("summary") or {}
        lesson = {**{k: v for k, v in meta.items() if k != "albums"}, "albums": albums}
        lesson["partial"] = not (s.get("title") and s.get("text"))
        (out / f"{folder.name}.json").write_text(json.dumps(lesson, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        made.append(folder.name)
        print(f"{folder.name}.json: {meta.get('ja')} {len(albums)}枚を組み上げた" + ("（まとめは準備中）" if lesson["partial"] else ""))
    idx = out / "index.json"
    data = json.loads(idx.read_text(encoding="utf-8")) if idx.exists() else {"ids": []}
    for m in made:
        if m not in data["ids"]:
            data["ids"].append(m)
    data["counts"] = lesson_counts(out, data["ids"])
    idx.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return made


def lesson_counts(out, ids):
    """先生ごとの、今ある1枚の数（職員室の「新しい授業」の印に使う。指示書 080）"""
    counts = {}
    for i in ids:
        f = out / f"{i}.json"
        try:
            counts[i] = len(json.loads(f.read_text(encoding="utf-8")).get("albums") or [])
        except (OSError, ValueError):
            pass
    return counts


# ---- ジャケット（指示書 059）: spotify が空の1枚の番号を、公開のデータからプログラムで探す
# Wikidata の「Spotify アルバム ID」（P2205）→ なければ MusicBrainz の盤に付いた open.spotify.com/album/ のリンク。
# 題と先生が合い、候補が1つの作品に決まるときだけ使う。見つけた番号は Spotify の公開の oEmbed（鍵なし）で題を確かめる。
# 迷ったら空のまま（画面はチョークの絵と YouTube Music の検索）
JACKETS = ROOT / "data" / "lessons" / "jackets.json"
SPOTIFY_ID = re.compile(r"[0-9A-Za-z]{22}")
UA = "school-of-rock-blackboard/1.0 (https://github.com/raijyo/school-of-rock-blackboard)"
WDQS = "https://query.wikidata.org/sparql"
MB = "https://musicbrainz.org/ws/2"
OEMBED = "https://open.spotify.com/oembed?url="
NOT_STUDIO = {"Q222910", "Q209939", "Q2031291", "Q1092563"}  # ベスト盤（編集盤）、ライブ盤、リミックス盤、DJミックス
MB_NOT_STUDIO = {"Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword", "Audiobook", "Demo"}
# 盤の説明のかっこ書き・後ろの説明（指示書 090）。これだけのときは、同じ作品の別の盤とみなす
EDITION_WORDS = r"remaster|reissue|re-issue|edition|deluxe|expanded|anniversary|version|mono|stereo|bonus|legacy|collector|special|super|original|180|digital|vinyl|lp"
# 別の作品にするかっこ書き（ライブ、カラオケ、トリビュート、演奏だけ）。これが入っていれば、盤の説明があっても外さない
OTHER_WORK = re.compile(r"\blive\b|karaoke|tribute|instrumental|cover|remix|demos?\b|sessions?\b|acoustic|unplugged", re.I)
EDITION = re.compile(r"\s*(?:[\(\[][^\)\]]*(?:" + EDITION_WORDS + r")[^\)\]]*[\)\]]"
                     r"|\s[-–—:]\s.*(?:" + EDITION_WORDS + r").*$)", re.I)
MISS_RETRY_DAYS = 30  # 見つからなかった1枚は、30日たってから探し直す（指示書 090。毎日は聞かない）
METHOD = 2  # 探し方の版。前の探し方で見つからなかった1枚は、版が上がったら日数を待たずに探し直す


def title_key(s):
    """題の比べ方: 大文字と小文字、全角と半角、アクセント記号、かっこ・引用符などの記号、空白、& と and、
    頭の The / A / An の違いを見ない（指示書 090）"""
    s = unicodedata.normalize("NFKD", str(s or ""))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    s = unicodedata.normalize("NFKC", s).casefold().replace("&", " and ")
    words = re.findall(r"\w+", s.replace("'", "").replace("\u2019", ""))
    if len(words) > 1 and words[0] in ("the", "a", "an"):
        words = words[1:]
    return "".join(words).replace("_", "")


def edition_base(s):
    """盤の説明（Reissue、Remaster、Deluxe など）のかっこ書き・後ろの説明を外した題。ライブ・カラオケ・トリビュート・
    演奏だけの印があるかっこ書きは外さない（別の作品のまま）"""
    s = str(s or "")
    while True:
        m = EDITION.search(s)
        if not m or OTHER_WORK.search(m.group(0)):
            return s.strip()
        s = (s[:m.start()] + s[m.end():]).strip()


def same_work(cand, title):
    """候補の題が、届いた1枚の原題と同じ作品か。版違い（リマスター、記念盤、再発など）の飾りは外して比べる。
    返す値: 0 = 違う、2 = 同じ題（通常の盤）、1 = 版違い"""
    if title_key(cand) == title_key(title):
        return 2
    base = edition_base(cand)
    if base and base != str(cand or "").strip() and title_key(base) == title_key(edition_base(title)):
        return 1
    tb = edition_base(title)
    if tb != str(title or "").strip() and title_key(tb) == title_key(cand):
        return 1  # 届いた題のほうに盤の説明がある
    return 0


def http_json(url, data=None, tries=3, wait=1.1):
    """公開のデータを読む（鍵は使わない）。混んでいるときは少し待って読み直す"""
    for k in range(tries):
        req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, "Accept": "application/json",
                                                              **({"Content-Type": "application/x-www-form-urlencoded"} if data else {})})
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            if k == tries - 1 or e.code not in (429, 500, 502, 503, 504):
                raise
        time.sleep(wait * (k + 2))
    return None


def wd_albums(qid, get=http_json):
    """先生（Wikidata の QID）が演奏者のアルバムのうち、Spotify アルバム ID のあるもの"""
    q = f"""SELECT ?album ?label ?sp (YEAR(MIN(?d)) AS ?y) (GROUP_CONCAT(DISTINCT STRAFTER(STR(?k), "entity/")) AS ?kinds) WHERE {{
  ?album wdt:P175 wd:{qid} ; wdt:P2205 ?sp ; rdfs:label ?label . FILTER(LANG(?label) = "en")
  OPTIONAL {{ ?album wdt:P577 ?d }} OPTIONAL {{ ?album wdt:P31|wdt:P7937 ?k }}
}} GROUP BY ?album ?label ?sp"""
    j = get(WDQS, data=urllib.parse.urlencode({"query": q, "format": "json"}).encode())
    out = []
    for b in ((j or {}).get("results") or {}).get("bindings") or []:
        v = lambda k: (b.get(k) or {}).get("value", "")
        y = v("y")
        out.append({"item": v("album").rsplit("/", 1)[-1], "title": v("label"), "spotify": v("sp"), "year": int(y) if y.isdigit() else None,
                    "kinds": set(v("kinds").split()) if v("kinds") else set()})
    return out


def mb_spotify(mbid, title, year, get=http_json, sleep=time.sleep):
    """MusicBrainz: 先生のアルバム（作品のまとまり）で題が合うものを1つに決め、その盤に付いた Spotify のリンクを集める"""
    q = f'arid:{mbid} AND releasegroup:"{title}" AND primarytype:album'
    j = get(f"{MB}/release-group/?query={urllib.parse.quote(q)}&limit=25&fmt=json")
    sleep(1.1)
    rgs = []
    for rg in (j or {}).get("release-groups") or []:
        if not same_work(rg.get("title"), title):
            continue
        if set(rg.get("secondary-types") or []) & MB_NOT_STUDIO:
            continue
        credit = [((c.get("artist") or {}).get("id")) for c in rg.get("artist-credit") or []]
        if mbid not in credit:
            continue  # 同じ題の、別の人の作品
        ry = (rg.get("first-release-date") or "")[:4]
        if year and ry.isdigit() and abs(int(ry) - year) > 1:
            continue
        rgs.append(rg)
    if len({rg["id"] for rg in rgs}) != 1:
        return [], ("MusicBrainz に合う作品がない" if not rgs else f"MusicBrainz に合う作品が {len(rgs)} つあり、1つに決まらない")
    rg = rgs[0]
    r = get(f"{MB}/release?release-group={rg['id']}&inc=url-rels&limit=100&fmt=json")
    sleep(1.1)
    cands = []
    for rel in (r or {}).get("releases") or []:
        normal = same_work(rel.get("title"), title) == 2 and not re.search(r"deluxe|edition|anniversary|remaster|expanded", rel.get("disambiguation") or "", re.I)
        for u in rel.get("relations") or []:
            m = re.search(r"open\.spotify\.com/album/([0-9A-Za-z]{22})", (u.get("url") or {}).get("resource") or "")
            if m:
                cands.append((0 if normal else 1, rel.get("date") or "9999", m.group(1)))
    seen, out = set(), []
    for _, _, sid in sorted(cands):
        if sid not in seen:
            seen.add(sid)
            out.append(sid)
    return out, ("" if out else "MusicBrainz の盤に Spotify のリンクがない")


def oembed_title(sid, get=http_json):
    j = get(OEMBED + urllib.parse.quote(f"https://open.spotify.com/album/{sid}", safe=""))
    return (j or {}).get("title") or ""


DUMP = ROOT / "data" / "raw" / "mb_spotify.json"  # 配布データから作った番号の候補（scripts/mb_dump.py。指示書 090）


def read_dump(path=DUMP):
    if not path.exists():
        return {}
    return json.loads(path.read_text(encoding="utf-8")).get("albums", {})


def find_jacket(qid, mbid, album, get=http_json, sleep=time.sleep, dump=None):
    """1枚の番号を探す。返す値: {spotify, found, checked_title} か {spotify: "", reason}。
    dump: 配布データから作った候補（{spotify: [...], reason}）。あれば先に使い、MusicBrainz には問い合わせない"""
    title, year = album.get("title") or "", int((album.get("release") or "0")[:4] or 0) or None
    tried, why = [], []
    if dump is not None:
        tried += [("MusicBrainz の配布データ", x) for x in dump.get("spotify") or []]
        if not tried and dump.get("reason"):
            why.append(dump["reason"])
    if qid and not tried:
        wd = [x for x in wd_albums(qid, get) if same_work(x["title"], title) and not (x["kinds"] & NOT_STUDIO)
              and not (year and x["year"] and abs(x["year"] - year) > 1)]
        if len({x["item"] for x in wd}) > 1:
            why.append(f"Wikidata に合う作品が {len({x['item'] for x in wd})} つあり、1つに決まらない")
        else:
            tried += [("Wikidata", x["spotify"]) for x in sorted(wd, key=lambda x: -same_work(x["title"], title))]
            if not wd:
                why.append("Wikidata に Spotify アルバム ID がない")
        sleep(1.1)
    if not tried and mbid and dump is None:
        ids_, r = mb_spotify(mbid, title, year, get, sleep)
        tried += [("MusicBrainz", s) for s in ids_]
        if r:
            why.append(r)
    for src, sid in tried:
        if not SPOTIFY_ID.fullmatch(sid or ""):
            continue
        try:
            got = oembed_title(sid, get)
        except Exception as e:  # noqa: BLE001 確かめられないものは使わない
            why.append(f"Spotify で題を確かめられない（{e}）")
            continue
        sleep(0.5)
        if same_work(got, title):
            return {"spotify": sid, "found": src, "checked_title": got}
        why.append(f"{src} の番号の題が「{got}」で、原題と合わない")
    return {"spotify": "", "reason": "、".join(why) or "候補がない"}


def read_jackets(path=JACKETS):
    if not path.exists():
        return {}
    d = json.loads(path.read_text(encoding="utf-8"))
    return {k: v for k, v in d.items() if not k.startswith("_")}


def retry_now(old, today, dump):
    """見つからなかった1枚を、今日探し直すか: 探し方の版が上がった、配布データに新しい候補がある、30日たった"""
    if not old.get("checked_at"):
        return True
    if old.get("v") != METHOD:
        return True
    if dump and dump.get("spotify") and old.get("dump_ids") != dump["spotify"]:
        return True
    return (dt.date.fromisoformat(today) - dt.date.fromisoformat(old["checked_at"])).days >= MISS_RETRY_DAYS


def jackets(nodes, parts=PARTS, path=JACKETS, get=http_json, sleep=time.sleep, today=None, dumps=None):
    """parts/<id>/ の spotify が空の1枚について探し、jackets.json に残す。一度確かめたものは取り直さない"""
    today = today or dt.date.today().isoformat()
    dumps = read_dump() if dumps is None else dumps
    data = read_jackets(path)
    for folder in sorted(p for p in parts.glob("*") if p.is_dir()):
        n = nodes.get(folder.name) or {}
        mine = data.setdefault(folder.name, {})
        for p in sorted(folder.glob("[0-9][0-9].json")):
            try:
                a = json.loads(p.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if a.get("spotify"):
                continue
            old = mine.get(p.stem) or {}
            if old.get("spotify"):
                continue  # 確かめ済み
            dump = dumps.get(f"{folder.name}/{p.stem}")
            if not retry_now(old, today, dump):
                print(f"{folder.name}/{p.name}「{a.get('title')}」: 見つからなかった（{old.get('reason')}）。{old['checked_at']} に探したので、今日は探さない")
                continue
            try:
                r = find_jacket(n.get("qid"), n.get("mbid") or folder.name, a, get, sleep, dump)
            except Exception as e:  # noqa: BLE001 1枚が止まっても、ほかは続ける
                print(f"{folder.name}/{p.name}「{a.get('title')}」: 探せなかった（{e}）")
                continue
            mine[p.stem] = {"title": a.get("title"), **r, "checked_at": today, "v": METHOD, **({"dump_ids": dump["spotify"]} if dump and dump.get("spotify") and not r["spotify"] else {})}
            print(f"{folder.name}/{p.name}「{a.get('title')}」: " + (f"{r['found']} で見つけた（Spotify の題「{r['checked_title']}」）" if r["spotify"] else f"見つからない（{r['reason']}）"))
    out = {"_": "特別授業のジャケット（指示書 059）。scripts/lessons.py --jackets が、spotify が空の1枚の番号を公開のデータから探して書く。--assemble が空の欄にだけ入れる"}
    out.update({k: v for k, v in sorted(data.items()) if v})
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return data


STORIES = ROOT / "docs" / "data" / "principal_stories.json"
PJACKETS = ROOT / "docs" / "data" / "principal_jackets.json"
PJ_DAILY = 20  # 校長室のジャケットを1日に探す数の上限（指示書 074）


def story_key(a):
    """校長室のアルバムの名前（docs/office.js の albumKey と同じ形）"""
    return f"{a.get('artist_id') or a.get('artist')}::{a.get('title')}"


def principal_jackets(nodes, stories=STORIES, path=PJACKETS, get=http_json, sleep=time.sleep, today=None, limit=PJ_DAILY, dumps=None):
    """校長室のおすすめアルバム（指示書 074）のジャケットの番号を find_jacket で探し、principal_jackets.json に残す。
    一度確かめたものは取り直さない。見つからなかった1枚は MISS_RETRY_DAYS たってから探し直す。1日に探すのは limit 枚まで"""
    today = today or dt.date.today().isoformat()
    dumps = read_dump() if dumps is None else dumps
    if not stories.exists():
        return {}
    s = json.loads(stories.read_text(encoding="utf-8"))
    old = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    data = {k: v for k, v in old.items() if not k.startswith("_")}
    asked = 0
    for t in s.get("talks", []):
        for a in t.get("albums", []):
            k = story_key(a)
            mine = data.get(k) or {}
            if mine.get("spotify"):
                continue  # 確かめ済み
            dump = dumps.get(k)
            if not retry_now(mine, today, dump):
                continue
            aid = a.get("artist_id") or ""
            n = nodes.get(aid) or {}
            if not aid and not (dump and dump.get("spotify")):
                # 黒板にいない人: 配布データで名前と題から作品が1つに決まったときだけ探す（指示書 090）
                why = (dump or {}).get("reason") or "黒板にいない人で、配布データでも作品が決まらない"
                data[k] = {"title": a.get("title"), "spotify": "", "reason": why, "checked_at": today, "v": METHOD}
                continue
            if asked >= limit:
                continue
            asked += 1
            try:
                r = find_jacket(n.get("qid"), n.get("mbid") or aid, {"title": a.get("title"), "release": str(a.get("year") or "")}, get, sleep, dump)
            except Exception as e:  # noqa: BLE001 1枚が止まっても、ほかは続ける
                print(f"校長室「{a.get('title')}」: 探せなかった（{e}）")
                continue
            data[k] = {"title": a.get("title"), **r, "checked_at": today, "v": METHOD, **({"dump_ids": dump["spotify"]} if dump and dump.get("spotify") and not r["spotify"] else {})}
            print(f"校長室「{a.get('title')}」: " + (f"{r['found']} で見つけた（Spotify の題「{r['checked_title']}」）" if r["spotify"] else f"見つからない（{r['reason']}）"))
    out = {"_": "校長室のおすすめアルバムのジャケット（指示書 074）。scripts/lessons.py --principal-jackets が find_jacket で探して書く。キーは artist_id（ない人は artist）と題"}
    out.update({k: v for k, v in sorted(data.items()) if v})
    path.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    found = sum(1 for v in data.values() if v.get("spotify"))
    print(f"校長室のジャケット: 番号あり {found} 枚、今日探した {asked} 枚")
    return data


def import_issue(text, parts_root=ROOT):
    """Issue の本文から parts のファイルを取り出す。「=== data/lessons/parts/<id>/01.json ===」の行に JSON が続く形"""
    blocks = re.split(r"^===\s*(\S+)\s*===\s*$", text, flags=re.M)
    wrote, errs = [], []
    for i in range(1, len(blocks) - 1, 2):
        rel_path, body = blocks[i], blocks[i + 1]
        if not PART_PATH.match(rel_path):
            errs.append(f"{rel_path}: 置けない場所（data/lessons/parts/<先生のid>/01.json か lesson.json だけ）")
            continue
        body = re.sub(r"^\s*(~~~~|```)[a-z]*\s*$", "", body.strip(), flags=re.M).strip()
        try:
            d = json.loads(body)
        except ValueError as e:
            errs.append(f"{rel_path}: JSON として読めない（{e}）")
            continue
        dest = parts_root / rel_path
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
        wrote.append(rel_path)
    if not wrote and not errs:
        errs.append("「=== data/lessons/parts/<先生のid>/01.json ===」の行が見つからない")
    return wrote, errs


def check_teachers(nodes):
    """teachers.json の先生が graph.json にいるか（いないときは画面で自動の選び方になる）"""
    if not TEACHERS.exists():
        return []
    t = json.loads(TEACHERS.read_text(encoding="utf-8"))
    return [f"teachers.json: {room} の先生 {tid} が graph.json にいない（自動で選ぶことになる）"
            for ed in ("world", "jp") for room, tid in (t.get(ed) or {}).items() if nodes and tid not in nodes]


def _read_json_or_none(p):
    try:
        d = json.loads(Path(p).read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else None
    except (OSError, ValueError):
        return None


def main():
    ap = argparse.ArgumentParser(description="特別授業の書き方を確かめる")
    ap.add_argument("--check", action="store_true", help="確かめる")
    ap.add_argument("--deep-index", action="store_true", help="深い解説の一覧（deep/<id>/index.json）を作り直す（指示書 043）")
    ap.add_argument("--check-part", nargs="+", metavar="FILE", help="届いた1枚分（data/lessons/parts/<id>/NN.json か lesson.json）を確かめる（指示書 058）")
    ap.add_argument("--assemble", action="store_true", help="届いた分から docs/data/lessons/<id>.json と index.json を作る（指示書 058）")
    ap.add_argument("--import", dest="imp", metavar="FILE", help="Issue の本文から data/lessons/parts/ のファイルを取り出す（指示書 058）")
    ap.add_argument("--jackets", action="store_true", help="spotify が空の1枚のジャケットの番号を、公開のデータから探して data/lessons/jackets.json に書く（指示書 059）")
    ap.add_argument("--principal-jackets", action="store_true", help="校長室のおすすめアルバムのジャケットの番号を探して docs/data/principal_jackets.json に書く（指示書 074）")
    ap.add_argument("files", nargs="*", help="確かめる JSON（初めは docs/data/lessons/*.json）")
    a = ap.parse_args()
    nodes = {}
    if GRAPH.exists():
        # 前の ID（別名 alt）で書いた先生・人も、その人とみなす（指示書 037）
        nodes = ids.by_id_with_alt(read_graph(GRAPH).get("nodes", []))
    if a.imp:
        wrote, errs = import_issue(Path(a.imp).read_text(encoding="utf-8"))
        for w in wrote:
            print(f"置いた: {w}")
        for f in wrote:
            for e in check_part(ROOT / f, nodes):
                errs.append(e)
        if errs:
            print("\n".join(errs))
            sys.exit(1)
        return
    if a.check_part:
        errs, notes = [], []
        for f in a.check_part:
            if Path(f).suffix == ".json" and (Path(f).exists()):
                e = check_part(f, nodes)
                print(f"{'✗' if e else '✓'} {f}" + (f"（直すところ {len(e)}件）" if e else ""))
                errs += e
                if re.fullmatch(r"\d{2}", Path(f).stem):
                    notes += wording.lesson_notes(f, _read_json_or_none)
        # 言い回しの注意（指示書 097）: 失敗にはしない
        for n in notes:
            print(n)
        print(f"見直してほしい所 {len(notes)} か所（失敗にはしません。書き方は data/stories/README.md の「きざな言い方をしない」）")
        if errs:
            print("\n".join(f"    - {e}" for e in errs))
            print(f"直すところが {len(errs)} 件あります。data/lessons/README.md と docs/data/lessons/README.md の決まりを見てください")
            sys.exit(1)
        return
    if a.jackets:
        jackets(nodes)
        return
    if a.principal_jackets:
        principal_jackets(nodes)
        return
    if a.assemble:
        assemble(nodes)
        return
    files = [Path(f) for f in a.files] or sorted(p for p in LESSONS.glob("*.json") if p.name != "index.json")
    if a.deep_index:
        for f in files:
            k = deep_index(f)
            if k is not None:
                print(f"{f.name}: 深い解説 {k} ファイルの一覧を作った")
        return
    errs, warns = [], check_teachers(nodes)
    # 職員室が「特別授業」のボタンを出すかどうかは index.json で決めるので、ファイルと合わせる
    idx = LESSONS / "index.json"
    have = {p.stem for p in LESSONS.glob("*.json") if p.name != "index.json"}
    listed = set(json.loads(idx.read_text(encoding="utf-8")).get("ids", [])) if idx.exists() else set()
    if listed != have:
        errs.append(f"index.json の ids と lessons/*.json が合わない（足りない: {sorted(have - listed)}、余分: {sorted(listed - have)}）")
    if idx.exists():
        cnt = json.loads(idx.read_text(encoding="utf-8")).get("counts")
        if cnt is not None and cnt != lesson_counts(LESSONS, sorted(listed)):
            errs.append("index.json の counts（先生ごとの1枚の数）が lessons/*.json と合わない（python scripts/lessons.py --assemble で作り直す）")
    for f in files:
        errs += check_lesson(f, nodes)
    for w in warns:
        print("注意:", w)
    if errs:
        print("\n".join(errs))
        print(f"間違いが {len(errs)} 件あります")
        sys.exit(1)
    for f in files:
        d = json.loads(f.read_text(encoding="utf-8"))
        print(f"{f.name}: {d.get('ja')} {len(d.get('albums') or [])}枚、間違いなし")


if __name__ == "__main__":
    main()
