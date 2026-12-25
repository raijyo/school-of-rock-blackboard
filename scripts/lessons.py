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
from pathlib import Path
from urllib.parse import urlparse
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ids  # noqa: E402  前の ID を別名（alt）として扱う（指示書 037）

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


def check_lesson(path, nodes):
    errs = []
    err = errs.append
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"{path.name}: JSON として読めない（{e}）"]
    if path.stem != d.get("id"):
        err(f"{path.name}: ファイル名と id が違う（{d.get('id')}）")
    if nodes and d.get("id") not in nodes:
        err(f"{path.name}: id が graph.json にいない")
    for k in ("name", "ja", "scope", "note", "checked_at"):
        if not d.get(k):
            err(f"{path.name}: {k} が空")
    if not date_ok(d.get("checked_at")):
        err(f"{path.name}: checked_at が YYYY-MM-DD ではない")
    albums = d.get("albums") or []
    if not albums:
        err(f"{path.name}: albums が空")
    prev = ""
    notes_seen = {}
    for i, a in enumerate(albums, 1):
        w = f"{path.name} {i}枚目（{a.get('title') or '題名なし'}）"
        for k in ("title", "title_ja", "release", "label", "period", "change", "about"):
            if not str(a.get(k) or "").strip():
                err(f"{w}: {k} が空")
        r = a.get("release", "")
        if not date_ok(r):
            err(f"{w}: release が YYYY-MM-DD の正しい日付ではない（{r!r}）")
        elif r < prev:
            err(f"{w}: 発売日が前の1枚より前（{r} < {prev}）。発売順に並べる")
        else:
            prev = r
        tracks = a.get("tracks") or []
        lo, hi = (DEEP_MIN, DEEP_MAX) if tracks else (MIN_CHARS, MAX_CHARS)
        n = sum(len(a.get(k) or "") for k in TEXT_PARTS)
        if not lo <= n <= hi:
            err(f"{w}: 解説が {n} 字（{lo}〜{hi}字にする）")
        if "spotify" in a and not re.fullmatch(r"[0-9A-Za-z]{22}", a.get("spotify") or ""):
            err(f"{w}: spotify はアルバムの ID（22文字の英数字）だけを書く（{a.get('spotify')!r}）")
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
    s = d.get("summary") or {}
    if not (s.get("title") and s.get("text")):
        err(f"{path.name}: まとめ（summary の title と text）が空")
    if not s.get("sources") or not all(url_ok(u) for u in s.get("sources")):
        err(f"{path.name}: まとめの出典がない")
    for o in d.get("others") or []:
        if not o.get("title") or not isinstance(o.get("year"), int):
            err(f"{path.name}: others は title と year（数字）を書く（{o}）")
    if d.get("others") and not d.get("others_sources"):
        err(f"{path.name}: others の出典（others_sources）がない")
    errs.extend(check_deep(path, d, nodes))
    return errs


def check_tracks(w, a, tracks, nodes, notes_seen):
    """全曲紹介（指示書 018）。曲順に、A面1曲目から並べる"""
    errs = []
    if not tracks:
        return errs
    expect_side, expect_no = "A", 1
    for t in tracks:
        tw = f"{w} {t.get('side')}{t.get('no')}「{t.get('title') or '曲名なし'}」"
        for k in TRACK_KEYS:
            if not str(t.get(k) or "").strip():
                errs.append(f"{tw}: {k} が空")
        side, no = t.get("side"), t.get("no")
        if side != expect_side and side == chr(ord(expect_side) + 1) and no == 1:
            expect_side, expect_no = side, 1
        if (side, no) != (expect_side, expect_no):
            errs.append(f"{tw}: 曲順が飛んでいる（{expect_side}面{expect_no}曲目のはず）")
        expect_side, expect_no = side or expect_side, (no or 0) + 1
        if not re.fullmatch(r"\d{1,2}:\d{2}", str(t.get("length") or "")):
            errs.append(f"{tw}: length は 2:52 の形で書く")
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


def check_teachers(nodes):
    """teachers.json の先生が graph.json にいるか（いないときは画面で自動の選び方になる）"""
    if not TEACHERS.exists():
        return []
    t = json.loads(TEACHERS.read_text(encoding="utf-8"))
    return [f"teachers.json: {room} の先生 {tid} が graph.json にいない（自動で選ぶことになる）"
            for ed in ("world", "jp") for room, tid in (t.get(ed) or {}).items() if nodes and tid not in nodes]


def main():
    ap = argparse.ArgumentParser(description="特別授業の書き方を確かめる")
    ap.add_argument("--check", action="store_true", help="確かめる")
    ap.add_argument("--deep-index", action="store_true", help="深い解説の一覧（deep/<id>/index.json）を作り直す（指示書 043）")
    ap.add_argument("files", nargs="*", help="確かめる JSON（初めは docs/data/lessons/*.json）")
    a = ap.parse_args()
    nodes = {}
    if GRAPH.exists():
        # 前の ID（別名 alt）で書いた先生・人も、その人とみなす（指示書 037）
        nodes = ids.by_id_with_alt(json.loads(GRAPH.read_text(encoding="utf-8")).get("nodes", []))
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
