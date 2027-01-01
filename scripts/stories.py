#!/usr/bin/env python3
"""アーティストの「深い解説」（指示書 044）の道具。

  python scripts/stories.py --check [--changed ファイル一覧] [--scope]   書いた解説を確かめる
  python scripts/stories.py --batches                                  全員を10人ずつの束に分ける（前の束は変えない）
  python scripts/stories.py --index                                    docs/data/stories/index.json を作り直す（言い回しの注意の表 data/stories/wording.md も）
  python scripts/stories.py --stats                                    書いた人数・残り・飛ばした数
  python scripts/stories.py --next 30                                  次に書く人（まだ書いていない、飛ばしていない人を束の順に）
  python scripts/stories.py --import Issueの本文.txt                   Issue で届いた解説を1人1ファイルに分けて置く
  python scripts/stories.py --sources --changed ファイル一覧           変わった解説の出典を開いて「見てほしい所」を出す（失敗にはしない。指示書 057）
  python scripts/stories.py --wording                                  言い回しの注意の数を data/stories/wording.md に書き直す（指示書 097）
  python scripts/stories.py --wording-words                            人のような動作の主語と動詞を、今ある解説から数えて出す（一覧を見直すとき）

解説の形と書き方は data/stories/README.md。画面は docs/app.js の「深い解説」。
"""
import argparse
import csv
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ids  # noqa: E402  前の ID を別名（alt）として扱う（指示書 037）
import wording  # noqa: E402  言い回しの「見直してほしい所」（指示書 097）
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
TEACHERS = ROOT / "docs" / "data" / "teachers.json"
STORIES = ROOT / "docs" / "data" / "stories"
INDEX = STORIES / "index.json"
BATCHES = ROOT / "data" / "stories" / "batches"
FIRST = ROOT / "data" / "stories" / "first.txt"
SKIPPED = ROOT / "data" / "stories" / "skipped"
WORDING = ROOT / "data" / "stories" / "wording.md"
PER_BATCH = 10
# 見本の5人（Duet が書いた。束には入れない）
SAMPLES = [
    "06fb1c8b-566e-4cb2-985b-b467c90781d4",  # Jimi Hendrix
    "2944824d-4c26-476f-a981-be849081942f",  # Nina Simone
    "5700dcd4-c139-4f31-aa3e-6382b9af9032",  # Kraftwerk
    "a7f7df4a-77d8-4f12-8acd-5c60c93f4de8",  # 坂本龍一
    "3936e586-2f74-427e-93a3-24b4d0ae2767",  # Hermann Szobel
]
LENGTH = {"A": (1500, 2500), "B": (800, 1500), "C": (200, 800)}
MIN_SOURCES = {"A": 3, "B": 2, "C": 1}
BANNED = ["名曲", "天才", "伝説的", "圧倒的", "唯一無二", "過言ではない", "魂の"]
LEFTOVER = re.compile(r"[〇○]{2}|（年）|TODO|（[^（）]*(?:出典で|確かめて?[）、]|として書く|要確認|要出典)[^（）]*）")  # 書きかけのメモの消し忘れ
FIELDS = ["id", "name", "tier", "title", "first_album", "first_year", "checked_at", "sources"]
COLS = ["id", "name", "ja", "qid", "year", "genres", "albums", "influenced_by", "influenced", "rooms", "tier", "wiki"]
WIKI = re.compile(r"wikipedia\.org", re.I)


# ---------------------------------------------------------------- グラフ
def load_graph():
    g = read_graph(GRAPH)
    if g.get("format") == 2:  # 形 2（指示書 004）を元の形に戻す
        ids = [n["id"] for n in g["nodes"]]
        types = g["edge_types"]
        g["edges"] = [{"s": ids[r[0]], "t": ids[r[1]], "type": types[r[2]]} for r in g["edges"]]
    return g


# ---------------------------------------------------------------- 1人分のファイル
def parse_story(text):
    """--- で囲んだ頭と、本文に分ける。頭は key: value と sources の並びだけを読む（YAML の一部だけ）"""
    out = {"_errors": []}
    m = re.match(r"\A---\n(.*?)\n---\n?(.*)\Z", text, re.S)
    if not m:
        out["_errors"].append("ファイルの最初と、頭の終わりに「---」の行がありません")
        out["body"] = text
        return out
    head, body = m.group(1), m.group(2)
    key = None
    for line in head.split("\n"):
        if not line.strip():
            continue
        km = re.match(r"^([a-z_]+):\s*(.*)$", line)
        if km:
            key = km.group(1)
            val = km.group(2).strip()
            if key == "sources":
                out["sources"] = []
            else:
                out[key] = val.strip("\"'")
            continue
        sm = re.match(r"^\s+-\s*(.+)$", line)
        if sm and key == "sources":
            parts = [p.strip() for p in sm.group(1).split("|")]
            if len(parts) >= 3:
                out["sources"].append({"lang": parts[0], "title": " | ".join(parts[1:-1]), "url": parts[-1]})
            else:
                out["_errors"].append(f"出典の行の形が違います（「言語 | 題、媒体 | URL」）: {sm.group(1)[:60]}")
            continue
        out["_errors"].append(f"頭の行が読めません: {line[:60]}")
    out["body"] = body
    return out


def body_text(body):
    """字数を数える本文: 見出しを除き、[名前](id:…) は名前だけ、空白を除く"""
    lines = [l for l in body.split("\n") if not l.startswith("#")]
    t = "\n".join(lines)
    t = re.sub(r"\[([^\]]*)\]\(id:[^)]*\)", r"\1", t)
    return re.sub(r"\s", "", t)


def paragraphs(body):
    return [p.strip() for p in re.split(r"\n\s*\n", body) if p.strip() and not p.strip().startswith("#")]


def sentences(p):
    return [s for s in re.split(r"(?<=[。！？])", re.sub(r"\[([^\]]*)\]\(id:[^)]*\)", r"\1", p)) if s.strip()]


def lead(body, n=90):
    ps = paragraphs(body)
    if not ps:
        return ""
    t = re.sub(r"\[([^\]]*)\]\(id:[^)]*\)", r"\1", ps[0]).replace("\n", "")
    return t if len(t) <= n else t[: n - 1] + "…"


def rel(p):
    try:
        return p.relative_to(ROOT)
    except ValueError:
        return p


def story_files():
    return sorted(p for p in STORIES.glob("*.md"))


# ---------------------------------------------------------------- 確かめる
def title_len(title):
    """題の長さ。英数字と空白は幅が半分なので 0.5 字に数える（題に曲名を入れられるように）。"""
    return sum(0.5 if ord(c) < 0x250 else 1 for c in title)


def check_one(path, g, others):
    """1人分を確かめて、直すことの一覧を返す"""
    errs = []
    text = path.read_text(encoding="utf-8")
    s = parse_story(text)
    errs += s["_errors"]
    sid = path.stem
    nodes = ids.by_id_with_alt(g["nodes"])  # 前の ID（別名）の名前のファイルも、その人の解説（指示書 037）
    for f in FIELDS:
        if f not in s and f != "first_album" and f != "first_year":
            errs.append(f"頭に「{f}:」がありません")
    if s.get("id") and s["id"] != sid:
        errs.append(f"ファイル名（{sid}）と id（{s.get('id')}）が違います")
    n = nodes.get(sid)
    if not n:
        errs.append(f"id {sid} の人が graph.json にいません（束の CSV の id をそのまま使ってください）")
    tier = s.get("tier", "")
    if tier not in LENGTH:
        errs.append(f"tier は A・B・C のどれかにしてください（今は「{tier}」）")
        tier = "C"
    title = s.get("title", "")
    if not title:
        errs.append("title（その人だけの題）がありません")
    elif title_len(title) > 24:
        errs.append(f"title が長すぎます（{title_len(title):g}字。20字くらいまで。英数字は半分に数える）")
    body = s.get("body", "")
    chars = len(body_text(body))
    lo, hi = LENGTH[tier]
    if not lo <= chars <= hi:
        errs.append(f"本文の字数が {chars} 字です。区分 {tier} は {lo}〜{hi} 字（見出しと空白は数えない）")
    if not re.search(r"^## ", body, re.M):
        errs.append("「## 章の題」の見出しが1つもありません")
    # 出典
    srcs = s.get("sources") or []
    if len(srcs) < MIN_SOURCES[tier]:
        errs.append(f"出典が {len(srcs)} つです。区分 {tier} は {MIN_SOURCES[tier]} つ以上")
    for x in srcs:
        if not re.match(r"^https://[^\s|]+$", x["url"]):
            errs.append(f"出典の URL は https:// で始まる1つの URL にしてください: {x['url'][:60]}")
    if tier == "A" and srcs and all(WIKI.search(x["url"]) for x in srcs):
        errs.append("区分 A は、ウィキペディア以外の出典を1つ以上入れてください")
    if n and not n.get("jp") and srcs:
        foreign = sum(1 for x in srcs if x["lang"].lower() not in ("ja", "jp"))
        if foreign * 2 < len(srcs):
            errs.append(f"日本以外の人は、出典の半分以上を英語か本人の国の言葉にしてください（今は {foreign}/{len(srcs)}）")
    # 書き方
    for w in BANNED:
        if w in body or w in title:
            errs.append(f"使わない言葉「{w}」があります。何の音が、どこで、なぜ胸を打つのかを具体的に書いてください")
    for m in LEFTOVER.finditer(f"{title}\n{body}"):
        errs.append(f"書きかけのメモ「{m.group(0)}」が残っています。書き上げるか、消してください")
    if re.search(r"<[a-zA-Z/!]", body):
        errs.append("HTML のタグ（< で始まるもの）は使えません。ただの文字として出ます")
    for m in re.finditer(r"\[[^\]]*\]\(([^)]*)\)", body):
        if not m.group(1).startswith("id:"):
            errs.append(f"本文のリンクは [名前](id:その人のid) だけです: ({m.group(1)[:50]})")
        elif m.group(1)[3:] not in nodes:
            errs.append(f"[名前](id:…) の id が graph.json にいません: {m.group(1)[3:][:40]}")
    for p in paragraphs(body):
        k = len(body_text(p))
        if k > 200:
            errs.append(f"段落が長すぎます（{k}字。4行くらい、200字までにしてください）: 「{body_text(p)[:20]}…」")
            break
    # ほかの人との重なり（同じ始まり・同じ締め・30字以上同じ文）
    ss = [x for p in paragraphs(body) for x in sentences(p)]
    if ss:
        first, last = ss[0].strip(), ss[-1].strip()
        for oid, o in others.items():
            if oid == sid:
                continue
            if first and first == o["first"]:
                errs.append(f"始まりの文が {oid} と同じです")
            if last and last == o["last"]:
                errs.append(f"締めの文が {oid} と同じです")
            same = [x for x in ss if len(x) >= 30 and x.strip() in o["set"]]
            if same:
                errs.append(f"{oid} と同じ文があります: 「{same[0][:30]}…」")
    return errs, {"tier": tier, "chars": chars, "title": title, "sources": len(srcs)}


def sentence_table():
    out = {}
    for p in story_files():
        s = parse_story(p.read_text(encoding="utf-8"))
        ss = [x.strip() for q in paragraphs(s.get("body", "")) for x in sentences(q)]
        out[p.stem] = {"first": ss[0] if ss else "", "last": ss[-1] if ss else "", "set": {x for x in ss if len(x) >= 30}}
    return out


def batch_ids():
    ids = set()
    for f in sorted(BATCHES.glob("*.csv")):
        with f.open(encoding="utf-8") as fh:
            ids |= {r["id"] for r in csv.DictReader(fh)}
    return ids


def check(changed=None, scope=False):
    g = load_graph()
    others = sentence_table()
    files = story_files()
    if changed is not None:
        want = {Path(c).stem for c in changed if re.match(r"^docs/data/stories/[^/]+\.md$", c)}
        files = [p for p in files if p.stem in want]
    bad = 0
    if scope and changed is not None:
        # 生成AIのプルリクエスト（stories/ のブランチ）: 変えてよいのは、束の人のファイルと skipped だけ
        ok_ids = batch_ids()
        for c in changed:
            if re.match(r"^docs/data/stories/[^/]+\.md$", c):
                if Path(c).stem not in ok_ids:
                    print(f"✗ {c}: この人は束の CSV にいません。束の CSV の id のファイルだけを足してください")
                    bad += 1
            elif re.match(r"^data/stories/skipped/\d{3}\.csv$", c):
                continue
            else:
                print(f"✗ {c}: このファイルは変えられません。変えてよいのは docs/data/stories/ID.md と data/stories/skipped/番号.csv だけです")
                bad += 1
    stats = []
    for p in files:
        errs, info = check_one(p, g, others)
        stats.append((p.stem, info))
        if errs:
            bad += 1
            print(f"✗ {rel(p)}（{info['chars']}字・区分 {info['tier']}・出典 {info['sources']}）")
            for e in errs:
                print(f"    - {e}")
        else:
            print(f"✓ {rel(p)}（{info['chars']}字・区分 {info['tier']}・出典 {info['sources']}）")
    for f in sorted(SKIPPED.glob("*.csv")) if SKIPPED.exists() else []:
        with f.open(encoding="utf-8") as fh:
            head = fh.readline().strip()
        if not head.startswith("id,"):
            print(f"✗ {rel(f)}: 1行目は「id,name,理由,調べたURL,日付」にしてください")
            bad += 1
    print(f"確かめた解説 {len(files)} 人、直すところがあるもの {bad}")
    # 言い回しの注意（指示書 097）: 失敗にはしない。確かめた人の分だけ出す
    print_wording({p.stem for p in files}, g)
    return 1 if bad else 0


# ---------------------------------------------------------------- 言い回しの注意（指示書 097）。失敗にはしない
def story_titles(s):
    out = [("題", s.get("title", ""))]
    out += [("見出し", re.sub(r"^#+\s*", "", l)) for l in s.get("body", "").split("\n") if re.match(r"^#{1,4}\s+\S", l)]
    return out


def wording_notes(g=None):
    """全員の注意: id → (名前, [(決まり, 文, 理由)], 行の並び)。束の決まり文句は、同じ束の人どうしで数える"""
    g = g or load_graph()
    names = {x for n in g["nodes"] for x in (n.get("name"), n.get("ja")) if x and len(x) >= 2}
    names |= {x.split("・")[-1] for x in list(names) if "・" in x and len(x.split("・")[-1]) >= 3}  # 姓だけ（「バッハ」など）
    files = story_files()
    texts, parsed = {}, {}
    for p in files:
        s = parse_story(p.read_text(encoding="utf-8"))
        parsed[p.stem] = s
        texts[p.stem] = [x for q in paragraphs(s.get("body", "")) for x in wording.split_sentences(q)]
    grams = {k: wording.ngrams("".join(v)) for k, v in texts.items()}
    batch_of = {}
    for f in sorted(BATCHES.glob("*.csv")):
        with f.open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                batch_of[r["id"]] = f.stem
    counts = {}
    for k, b in batch_of.items():
        if k in grams:
            counts.setdefault(b, Counter()).update(grams[k])
    out = {}
    for p in files:
        k, s = p.stem, parsed[p.stem]
        ss = texts[k]
        notes = wording.repeat_notes(ss) + wording.person_notes(ss)
        if k in batch_of:
            notes += wording.shared_notes(ss, counts[batch_of[k]], grams[k])
        notes += wording.title_notes(story_titles(s), names)
        out[k] = (s.get("name", k), notes, p.read_text(encoding="utf-8").split("\n"))
    return out


def print_wording(want=None, g=None):
    allw = wording_notes(g)
    n = 0
    for k, (_, notes, lines) in allw.items():
        if want is not None and k not in want:
            continue
        for line in wording.report(f"docs/data/stories/{k}.md", notes, lines):
            print(line)
            n += 1
    print(f"見直してほしい所 {n} か所（失敗にはしません。書き方は data/stories/README.md の「きざな言い方をしない」）")


def write_wording():
    allw = wording_notes()
    rows = []
    for k, (name, notes, _) in allw.items():
        c = Counter(r for r, _, _ in notes)
        rows.append((len(notes), name, k, c))
    rows.sort(key=lambda r: (-r[0], r[1].lower(), r[2]))
    total = Counter()
    for r in rows:
        total.update(r[3])
    head = ["# 解説の言い回しの注意（指示書 097）", "",
            "`python scripts/stories.py --wording` で作り直す（手で書き換えない）。注意は失敗ではなく、書く係が見直すための目印。決まりは scripts/wording.py の頭に書いてある。", "",
            f"解説 {len(rows)} 人、注意 {sum(r[0] for r in rows)} か所（" + "、".join(f"{wording.RULES[x]} {total[x]}" for x in wording.RULES) + "）", "",
            "| 人 | 合計 | " + " | ".join(wording.RULES.values()) + " |", "|---|---:|" + "---:|" * len(wording.RULES)]
    body = [f"| [{n.replace('|', '／')}](../../docs/data/stories/{k}.md) | {t} | " + " | ".join(str(c[x]) for x in wording.RULES) + " |" for t, n, k, c in rows]
    WORDING.write_text("\n".join(head + body) + "\n", encoding="utf-8")
    print(f"{rel(WORDING)} を書いた（{len(rows)} 人）")


# ---------------------------------------------------------------- 束
def listed_player(n):
    """手で選んだ名手（data/canon_players.csv）か。Wikidata から自動で足したギタリスト（inst_auto）は、解説の順番を先にしない"""
    return bool(n.get("inst")) and not n.get("inst_auto")


def tier_of(n, teachers):
    if n["id"] in teachers or listed_player(n) or n.get("canon") or (n.get("pop") or 0) >= 50:
        return "A"
    if n.get("wiki") and (n.get("pop") or 0) >= 8:
        return "B"
    return "C"


def ordered_people(g):
    """順番: 先生 → 各教室と日本の学校の重要な人を、教室を回りながら1人ずつ → 名手 → 残りを重要度の順に"""
    t = json.loads(TEACHERS.read_text(encoding="utf-8")).get("world", {})
    teachers = [v for v in t.values() if isinstance(v, str)]
    nodes = [n for n in g["nodes"] if n["id"] not in SAMPLES]
    by = {n["id"]: n for n in nodes}
    imp = lambda n: ((1 if n.get("canon") else 0), n.get("pop") or 0, n.get("deg") or 0, n["id"])
    out, seen = [], set()

    def take(n):
        if n and n["id"] not in seen:
            seen.add(n["id"])
            out.append(n)

    for tid in teachers:
        take(by.get(tid))
    rooms = [r["id"] for r in g["rooms"]]
    lanes = [sorted([n for n in nodes if n["rooms"] and n["rooms"][0] == r and not n.get("music_only")], key=imp, reverse=True) for r in rooms]
    lanes.append(sorted([n for n in nodes if n.get("jp") and not n.get("music_only")], key=imp, reverse=True))
    # 教室を回りながら、重要度の上位を1人ずつ（各教室の上位3分の1まで）
    k = 0
    while True:
        moved = False
        for lane in lanes:
            if k < max(1, len(lane) // 3) and k < len(lane):
                take(lane[k])
                moved = True
        if not moved:
            break
        k += 1
    for n in sorted([n for n in nodes if listed_player(n)], key=imp, reverse=True):
        take(n)
    for n in sorted(nodes, key=imp, reverse=True):
        take(n)
    return out, set(teachers)


def row_of(n, g, by, teachers, rel):
    # 本文にそのまま写せるリンクの形で出す（id を別に調べなくてよいように）
    names = lambda ids: " / ".join(f"[{by[i].get('ja') or by[i]['name']}](id:{i})" for i in ids[:8] if i in by)
    al = "; ".join(f"{a.get('t')} ({a.get('y')})" if a.get("y") else str(a.get("t")) for a in (n.get("albums") or [])[:5] if a.get("t"))
    return {"id": n["id"], "name": n["name"], "ja": n.get("ja") or "", "qid": n.get("qid") or "", "year": n.get("since") or n.get("year") or "",
            "genres": " / ".join(n.get("genres") or []), "albums": al, "influenced_by": names(rel["in"].get(n["id"], [])),
            "influenced": names(rel["out"].get(n["id"], [])), "rooms": " / ".join(n.get("rooms") or []), "tier": tier_of(n, teachers), "wiki": n.get("wiki") or ""}


def batches():
    g = load_graph()
    BATCHES.mkdir(parents=True, exist_ok=True)
    people, teachers = ordered_people(g)
    by = {n["id"]: n for n in g["nodes"]}
    rel = {"in": {}, "out": {}}
    for e in g["edges"]:
        if e["type"] == "influence":
            rel["in"].setdefault(e["t"], []).append(e["s"])
            rel["out"].setdefault(e["s"], []).append(e["t"])
    done = batch_ids()
    files = sorted(BATCHES.glob("*.csv"))
    nxt = int(files[-1].stem) + 1 if files else 1
    # リクエストした人（graph.json の asked）は、新しい束の先頭に入れる
    rest = sorted([n for n in people if n["id"] not in done], key=lambda n: 0 if n.get("asked") else 1)
    made = 0
    for i in range(0, len(rest), PER_BATCH):
        part = rest[i : i + PER_BATCH]
        path = BATCHES / f"{nxt:03d}.csv"
        with path.open("w", encoding="utf-8", newline="") as fh:
            w = csv.DictWriter(fh, fieldnames=COLS)
            w.writeheader()
            for n in part:
                w.writerow(row_of(n, g, by, teachers, rel))
        nxt += 1
        made += 1
    print(f"束: 前からあった {len(files)} 束はそのまま、新しく {made} 束（{len(rest)} 人）を足しました")
    first(by)


def first(by):
    """先に書く束: リクエストした人で、まだ解説がない人のいる束の番号を first.txt に書く（書く人がいちばんに見る）"""
    written, skipped = written_and_skipped()
    have = written | skipped
    want = []
    for f in sorted(BATCHES.glob("*.csv")):
        with f.open(encoding="utf-8", newline="") as fh:
            if any(by.get(r["id"], {}).get("asked") and r["id"] not in have for r in csv.DictReader(fh)):
                want.append(f.stem)
    FIRST.write_text("".join(f"{x}\n" for x in want), encoding="utf-8")
    print(f"先に書く束: {'、'.join(want) or 'なし'}")


# ---------------------------------------------------------------- 一覧と数
def added_dates():
    """それぞれの解説がリポジトリに最初に入った日（git の記録。指示書 096）。記録が読めなければ空"""
    try:
        out = subprocess.run(["git", "log", "--diff-filter=A", "--format=%x00%ad", "--date=short", "--name-only", "--", "docs/data/stories/"],
                             cwd=ROOT, capture_output=True, text=True, check=True, timeout=60).stdout
    except (OSError, subprocess.SubprocessError):
        return {}
    got, day = {}, None
    for line in out.split("\n"):
        if line.startswith("\x00"):
            day = line[1:].strip()
        elif line.strip().endswith(".md") and day:
            got[Path(line.strip()).stem] = day  # 新しい順に出るので、最後に書いた日が最初に入った日
    return got


def today_jst():
    import datetime as dt
    return (dt.datetime.now(dt.timezone.utc) + dt.timedelta(hours=9)).date().isoformat()


def index():
    g = load_graph()
    by = {n["id"]: n for n in g["nodes"]}
    # 入った日: 前の index.json にあればそのまま、なければ git の記録、まだ記録にない（今取り込んでいる）ものは今日。git が読めないときは checked_at（指示書 096）
    old = json.loads(INDEX.read_text(encoding="utf-8")).get("people", {}) if INDEX.exists() else {}
    git = added_dates()
    people = {}
    for p in story_files():
        s = parse_story(p.read_text(encoding="utf-8"))
        if s["_errors"]:
            continue
        n = by.get(p.stem, {})
        added = (old.get(p.stem) or {}).get("added") or git.get(p.stem) or (today_jst() if git else s.get("checked_at", ""))
        people[p.stem] = {"name": s.get("name") or n.get("name", ""), "qid": n.get("qid", ""), "title": s.get("title", ""),
                          "lead": lead(s.get("body", "")), "chars": len(body_text(s.get("body", ""))), "added": added}
    data = {"_": "深い解説がある人（指示書 044。scripts/stories.py --index で作る）。id で見つからなければ qid か名前で探す", "people": people}
    INDEX.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"index.json: {len(people)} 人")
    write_newest(people, by)
    write_wording()  # 解説が増えたら、言い回しの注意の表も作り直す（指示書 097）


def write_newest(people, by):
    """廊下の図書室のドアの横に「新しく入った本」を出すための、学校ごとのいちばん新しい日（指示書 096）。
    廊下は index.json を読まないので、廊下がもう読んでいる teachers.json に書く（数十字だけ増える）"""
    newest = {"world": "", "jp": ""}
    for k, x in people.items():
        n = by.get(k, {})
        ed = "jp" if n.get("jp") and not n.get("abroad") else "world"
        newest[ed] = max(newest[ed], x.get("added") or "")
    d = json.loads(TEACHERS.read_text(encoding="utf-8"))
    if d.get("stories_new") == newest:
        return
    d["stories_new"] = newest
    TEACHERS.write_text(json.dumps(d, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"teachers.json: 新しく入った本の日 {newest}")


def written_and_skipped():
    written = {p.stem for p in story_files()}
    skipped = set()
    if SKIPPED.exists():
        for f in SKIPPED.glob("*.csv"):
            with f.open(encoding="utf-8") as fh:
                skipped |= {r["id"] for r in csv.DictReader(fh) if r.get("id")}
    return written, skipped


def stats():
    g = load_graph()
    written, skipped = written_and_skipped()
    total = len(g["nodes"])
    print(f"書いた人 {len(written)}、飛ばした人 {len(skipped)}、残り {total - len(written | skipped)}（全部で {total} 人）")


def next_people(k):
    written, skipped = written_and_skipped()
    for f in sorted(BATCHES.glob("*.csv")):
        with f.open(encoding="utf-8") as fh:
            for r in csv.DictReader(fh):
                if r["id"] in written or r["id"] in skipped:
                    continue
                print(f"{f.stem}\t{r['id']}\t{r['name']}\t{r['tier']}")
                k -= 1
                if k <= 0:
                    return


# ---------------------------------------------------------------- Issue から取り込む
def import_issue(path):
    text = Path(path).read_text(encoding="utf-8")
    m = re.search(r"^~~~~+\s*\n(.*?)\n~~~~+\s*$", text, re.S | re.M)
    if not m:
        print("✗ 本文を囲む「~~~~」の行が見つかりません")
        return 1
    parts = re.split(r"^=== (.+?) ===\s*$", m.group(1), flags=re.M)
    bad = 0
    nodes = set(ids.by_id_with_alt(load_graph()["nodes"]))  # 前の ID（別名）も（指示書 037）
    for name, content in zip(parts[1::2], parts[2::2]):
        name = name.strip()
        content = content.strip() + "\n"
        if name == "skipped":
            num = re.search(r"束(\d{3})", text)
            dest = SKIPPED / f"{num.group(1) if num else 'issue'}.csv"
            SKIPPED.mkdir(parents=True, exist_ok=True)
            body = content if content.startswith("id,") else "id,name,理由,調べたURL,日付\n" + content
            dest.write_text(body, encoding="utf-8")
            print(f"✓ {rel(dest)}")
            continue
        sid = name[:-3] if name.endswith(".md") else name
        s = parse_story(content)
        if s["_errors"] or sid not in nodes or s.get("id") != sid:
            print(f"✗ {name}: 形が崩れているので置きません（{'; '.join(s['_errors']) or 'id が違うか、graph.json にいない'}）")
            bad += 1
            continue
        (STORIES / f"{sid}.md").write_text(content, encoding="utf-8")
        print(f"✓ docs/data/stories/{sid}.md")
    return 1 if bad else 0


# ---------------------------------------------------------------- 出典の確かめ（指示書 057）
USER_AGENT = "school-of-rock-blackboard/1.0 (https://github.com/raijyo/school-of-rock-blackboard)"


def fetch_text(url):
    """出典のページを開いて、タグを除いた文字だけを返す。開けなければ例外"""
    import html
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html,*/*"})
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read(3_000_000).decode(r.headers.get_content_charset() or "utf-8", "replace")
    raw = re.sub(r"(?is)<(script|style)[^>]*>.*?</\1>", " ", raw)
    return html.unescape(re.sub(r"<[^>]+>", " ", raw))


def name_variants(s, n):
    out = set()
    for x in (s.get("name", ""), (n or {}).get("name", ""), (n or {}).get("ja", "")):
        x = (x or "").strip()
        if x:
            out.add(x)
            if x.lower().startswith("the "):
                out.add(x[4:])
    return out


def source_notes(s, n, pages):
    """1人分の「見てほしい所」。pages は {URL: ページの文字、開けなかったら None}"""
    notes = []
    srcs = s.get("sources") or []
    for src in srcs:
        if pages.get(src["url"]) is None:
            notes.append(f"開けなかった出典: {src['url']}")
    names = name_variants(s, n)
    for src in srcs:
        t = pages.get(src["url"])
        if t and not any(x.lower() in t.lower() for x in names):
            notes.append(f"名前（{'／'.join(sorted(names))}）がページにない出典: {src['url']}")
    texts = [t for t in pages.values() if t]
    years = sorted(set(re.findall(r"(?<![0-9])(1[6-9][0-9]{2}|20[0-4][0-9])(?![0-9])", body_text(s.get("body", "")))))
    if texts:
        miss = [y for y in years if not any(y in t for t in texts)]
        if miss:
            notes.append(f"どの出典にもない年: {'、'.join(miss)}")
    return notes


def check_sources(changed, fetch=fetch_text, sleep=None):
    """変わった解説の出典を開いて、開けないもの・名前がないもの・本文の年がどの出典にもないものを出す。
    相手の都合で開けないこともあるので、失敗にはしない（いつも 0 で終わる）"""
    import time
    sleep = sleep or time.sleep
    g = load_graph()
    nodes = {x["id"]: x for x in g["nodes"]}
    want = [c for c in changed if re.match(r"^docs/data/stories/[^/]+\.md$", c)]
    if not want:
        print("出典を確かめる解説はない")
        return 0
    print("## 出典の確かめ（見てほしい所。失敗にはしない）")
    for c in want:
        p = ROOT / c
        if not p.exists():
            continue
        s = parse_story(p.read_text(encoding="utf-8"))
        pages = {}
        for src in s.get("sources") or []:
            try:
                pages[src["url"]] = fetch(src["url"])
            except Exception:  # noqa: BLE001 開けない理由は相手の都合のこともある
                pages[src["url"]] = None
            sleep(1)
        notes = source_notes(s, nodes.get(p.stem), pages)
        print(f"- {c}（{s.get('name', '')}）: {'見てほしい所なし' if not notes else ''}")
        for x in notes:
            print(f"    - {x}")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--changed", help="変えたファイルの一覧（1行に1つ）。プルリクエストの確認で使う")
    ap.add_argument("--scope", action="store_true", help="変えてよいファイルだけかも確かめる（生成AIのプルリクエスト）")
    ap.add_argument("--batches", action="store_true")
    ap.add_argument("--index", action="store_true")
    ap.add_argument("--stats", action="store_true")
    ap.add_argument("--next", type=int)
    ap.add_argument("--import", dest="imp")
    ap.add_argument("--sources", action="store_true", help="変わった解説の出典を開いて「見てほしい所」を出す（--changed と使う）")
    ap.add_argument("--wording", action="store_true", help="言い回しの注意の数を data/stories/wording.md に書き直す（指示書 097）")
    ap.add_argument("--wording-words", action="store_true", help="人のような動作の主語と動詞を数えて出す")
    a = ap.parse_args()
    if a.sources:
        changed = Path(a.changed).read_text(encoding="utf-8").split() if a.changed else []
        return check_sources(changed)
    if a.wording:
        write_wording()
        return 0
    if a.wording_words:
        for n, (s, w), ex in wording.count_words(parse_story(p.read_text(encoding="utf-8")).get("body", "") for p in story_files())[:120]:
            print(f"{n:3} {s}が/は {w}… 例: {ex}")
        return 0
    STORIES.mkdir(parents=True, exist_ok=True)
    if a.batches:
        batches()
    if a.imp:
        r = import_issue(a.imp)
        index()
        return r
    if a.index:
        index()
    if a.stats:
        stats()
    if a.next:
        next_people(a.next)
    if a.check:
        changed = Path(a.changed).read_text(encoding="utf-8").split() if a.changed else None
        bad = check(changed, a.scope)
        # 取り込んだあとの入れ忘れ（生成AIのプルリクエストは index.json に触らない決まりなので見ない）
        if changed is None:
            people = json.loads(INDEX.read_text(encoding="utf-8")).get("people", {}) if INDEX.exists() else {}
            miss = [p.name for p in story_files() if p.stem not in people]
            if miss:
                print(f"✗ index.json に入っていない解説 {len(miss)} 人: {' '.join(miss[:10])}（python scripts/stories.py --index で直す）")
                bad = 1
        return bad
    return 0


if __name__ == "__main__":
    sys.exit(main())
