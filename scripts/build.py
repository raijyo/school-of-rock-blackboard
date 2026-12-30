#!/usr/bin/env python3
"""data/raw/（自動収集）と data/external/*.csv（外部調査・手入力）をまとめて、
黒板の画面が読む docs/data/graph.json を作る。ネットワークは使わない。

  python scripts/build.py           # 作る
  python scripts/build.py --check   # CSV の書き方だけ確認する（エラーがあれば終了コード1）
"""
from __future__ import annotations

import argparse
import csv
import difflib
import json
import re
import sys
import time
import unicodedata
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import split_more as ids_split_more  # noqa: E402  最初の表示に使わない項目を分ける（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
EXTERNAL = ROOT / "data" / "external"
OUT = ROOT / "docs" / "data" / "graph.json"

# ---------------------------------------------------------------- 教室（ジャンル）
# 上から順に表示する。キーワードはジャンル名（英語・日本語）に含まれる文字列
CLASSROOMS = [
    ("rock", "ロック", ["rock", "metal", "punk", "grunge", "new wave", "shoegaz", "emo", "britpop", "post-punk",
                       "psychedel", "garage", "rockabilly", "progressive", "hardcore", "krautrock",
                       "ロック", "メタル", "パンク", "グランジ", "visual kei", "ヴィジュアル系"]),
    ("blues", "ブルース", ["blues", "ブルース"]),
    ("jazz", "ジャズ", ["jazz", "swing", "bebop", "ジャズ"]),
    ("soul", "ソウル・ファンク", ["soul", "r&b", "rhythm and blues", "funk", "motown", "gospel", "disco",
                             "ソウル", "ファンク", "ゴスペル", "ディスコ"]),
    ("hiphop", "ヒップホップ", ["hip hop", "hip-hop", "rap", "trap", "ヒップホップ", "ラップ"]),
    ("pop", "ポップ", ["pop", "kayōkyoku", "kayokyoku", "enka", "idol", "anime", "anison", "chanson", "video game music", "ポップ", "歌謡",
                       "演歌", "アイドル", "アニソン"]),
    ("electronic", "エレクトロニック", ["electronic", "techno", "house", "edm", "synth", "ambient", "dubstep",
                                  "drum and bass", "trance", "electro", "テクノ", "エレクトロ", "ハウス"]),
    ("folk", "フォーク・カントリー", ["folk", "country", "bluegrass", "americana", "singer-songwriter", "fado", "morna",
                                "tsugaru", "min'yō", "minyo",
                                "フォーク", "カントリー"]),
    ("reggae", "レゲエ・スカ", ["reggae", "ska", "dub", "レゲエ", "スカ"]),
    ("classical", "クラシック", ["classical", "opera", "baroque", "renaissance", "medieval", "church music",
                              "religious music", "sacred music", "motet", "gregorian", "クラシック", "オペラ"]),
]
ROOM_ORDER = [c[0] for c in CLASSROOMS]

# ---------------------------------------------------------------- 関係の種類
RELATIONS = {
    # CSV の relation 欄に書ける言葉 → (種類, 向き)  向き: "a>b" は artist が target に影響を与えた
    "influenced_by": ("influence", "b>a"), "影響を受けた": ("influence", "b>a"),
    "influenced": ("influence", "a>b"), "影響を与えた": ("influence", "a>b"),
    "similar": ("similar", None), "似ている": ("similar", None), "類似": ("similar", None),
    "member": ("member", None), "メンバー": ("member", None), "member_of": ("member", None),
    "other": ("other", None), "その他": ("other", None), "共演": ("other", None),
}
REQUIRED = ["artist", "target", "relation"]


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def norm(name: str) -> str:
    s = unicodedata.normalize("NFKC", name or "").lower().strip()
    s = re.sub(r"^the\s+", "", s)
    s = s.replace("&", "and")
    return re.sub(r"[\s\-‐・･.'’!,]", "", s)


# 一つの言葉に二つの教室の言葉が入っているとき（"pop rock"・"hardcore hip-hop"・"folk metal" など）は、
# 英語では後ろの言葉が本体なので、いちばん後ろで終わる言葉（同じ位置なら長い方）の教室だけに数える
GENRE_ROOM_FIX = {"new jack swing": "soul", "classical crossover": "pop", "chipmunk soul": "hiphop",
                  "neo soul": "soul", "nu jazz": "electronic", "acid jazz": "soul", "jazz rap": "hiphop",
                  "dark wave": "rock", "ethereal wave": "rock", "neoclassical dark wave": "rock",
                  "singer-songwriter": None, "synth-pop": "electronic", "synthpop": "electronic", "electropop": "electronic",
                  "techno-pop": "electronic", "テクノポップ": "electronic", "afro-cuban jazz": "jazz",
                  # インドの古典音楽は「classical」の言葉を含むが、西洋のクラシックではない（指示書 001）
                  "indian classical music": "folk", "hindustani classical music": "folk", "carnatic music": "folk",
                  "flamenco": "folk", "neue deutsche welle": "rock", "reggaeton": "pop",
                  "film score": "classical", "honky tonk": "folk", "honky-tonk": "folk",
                  # 南アフリカのポピュラー音楽などは、地域の大衆音楽としてフォーク・カントリーに数える（指示書 026。ミリアム・マケバ）。
                  # 「African popular music」は「pop」の言葉を含むが、ポップの教室にはしない
                  "world music": "folk", "african popular music": "folk", "marabi": "folk", "township music": "folk"}

# 教室を決めるときに重く数えるジャンル（指示書 001）。その人の本業をよく表す言葉なので、ほかの言葉より重くする
# （例: フラメンコのパコ・デ・ルシアは jazz・jazz fusion より flamenco、映画音楽の作曲家は film score）
# 重くするのは、その人のジャンルの並び（つながった相手と共有する順）で前の2つに入っているときだけ
# （ポップの歌手の4つめに「film score」があっても、映画音楽の作曲家にはしない）。
# Neue Deutsche Welle は共有する人が少なく軽く数えられるので、重さを大きめにしてある（ニナ・ハーゲン）
GENRE_WEIGHT = {"flamenco": 2.5, "film score": 2, "contemporary classical music": 1.5, "neue deutsche welle": 4,
                "video game music": 1.5}  # ゲーム音楽の作曲家はポップのまま（近藤浩治がジャズに入っていた）

# ジャンルの言葉の規則で直せない人だけ、QID で教室を決める（指示書 001・026）
ROOM_BY_QID = {"Q313537": "classical",  # Alan Silvestri（Wikidata のジャンルが blues・jazz だけ）
               "Q57833": "classical",   # Klaus Badelt（ジャンルが空）
               # Gregory Porter（ジャンルが blues・soul・vocal jazz の順で、vocal jazz が3つめ。指示書 026）。
               # vocal jazz を重くする形は、重くするのが前の2つだけなので効かない。どの位置でも2倍にしてみても
               # ジャズにならなかった（vocal jazz を共有する相手がいず、軽く数えられる）ので、この表にした
               "Q3116385": "jazz",
               }
# 映画のサウンドトラック（「Motion Picture」「Score」など）が代表作の6割以上で、ジャンルが空の人は、映画音楽の作曲家としてクラシックへ
FILM_ALBUM = re.compile(r"motion picture|film score|original score|\(film\)|soundtrack", re.I)
GAME_ALBUM = re.compile(r"game|anime", re.I)


def genre_rooms(g: str) -> dict[str, float]:
    """ジャンル名 → {教室: 重み}。後ろの言葉（本体）の教室が 1、前の言葉（"blues rock" の blues など）の教室は 0.6"""
    gl = unicodedata.normalize("NFKC", g).lower().strip()
    if gl in GENRE_ROOM_FIX:
        r = GENRE_ROOM_FIX[gl]
        return {r: 1.0} if r else {}
    hits = []  # (終わりの位置, 長さ, 始まり, 教室)
    for room, _, keys in CLASSROOMS:
        for k in keys:
            i = gl.rfind(k)
            if i >= 0:
                hits.append((i + len(k), len(k), i, room))
    if not hits:
        return {}
    head = max(hits)
    out = {head[3]: 1.0}
    for end, _, start, room in hits:
        if room not in out and end <= head[2]:  # 本体より前にある、重ならない言葉だけ
            out[room] = 0.6
    return out


def room_of_genre(g: str) -> str | None:
    w = genre_rooms(g)
    return max(w, key=w.get) if w else None


def rooms_for(genres: list[str], weights: dict[str, float] | None = None) -> list[str]:
    counts = {}
    for i, g in enumerate(genres):
        k = GENRE_WEIGHT.get(unicodedata.normalize("NFKC", g).lower().strip(), 1) if i < 2 else 1
        for room, v in genre_rooms(g).items():
            counts[room] = counts.get(room, 0) + v * k * (weights.get(g, 1) if weights else 1)
    return sorted(counts, key=lambda r: (-counts[r], ROOM_ORDER.index(r)))


def load(name, default):
    p = RAW / name
    return json.loads(p.read_text(encoding="utf-8")) if p.exists() else default


class Graph:
    def __init__(self):
        self.nodes: dict[str, dict] = {}
        self.index: dict[str, str] = {}  # 正規化名 / QID / MBID → node id
        self.edges: dict[tuple, dict] = {}

    # -- nodes
    def add_node(self, nid, **kw):
        n = self.nodes.setdefault(nid, {"id": nid, "genres": []})
        for k, v in kw.items():
            if v in (None, "", []):
                continue
            if k == "genres":
                n["genres"] = sorted(set(n["genres"]) | set(v))
            elif k not in n:
                n[k] = v
        for key in (n.get("name"), n.get("ja")):
            if key:
                self.index.setdefault(norm(key), nid)
        for key in (n.get("qid"), n.get("mbid")):
            if key:
                self.index.setdefault(key, nid)
        return n

    def find(self, name=None, mbid=None):
        if mbid and mbid in self.index:
            return self.index[mbid]
        if name and norm(name) in self.index:
            return self.index[norm(name)]
        return None

    # -- edges
    def add_edge(self, kind, s, t, w, source, directed=False, note=None):
        if s == t:
            return
        key = (kind, s, t) if directed else (kind, *sorted((s, t)))
        e = self.edges.get(key)
        if e is None:
            e = self.edges[key] = {"s": key[1], "t": key[2], "type": kind, "w": round(w, 3), "src": []}
            if directed:
                e["dir"] = 1
        else:
            # 別の出典でも確認できたら少し太くする
            if source not in e["src"]:
                e["w"] = round(min(1.0, max(e["w"], w) + 0.1), 3)
        if source not in e["src"]:
            e["src"].append(source)
        if note:
            e.setdefault("notes", []).append(note)


# ---------------------------------------------------------------- 取り込み
# 配布データから計算した年（指示書 067、mb_dump.py）を黒板に出すか。1回目は計算だけにして、
# 前の年と10年以上変わる人を見てから True にする
MB_DUMP_USE = True  # 回答1（2026-12-28）で黒板に出す


def first_release_years() -> dict:
    """MBID → 最初のリリース年。配布データの年があればそれを使い、なければ今までの年（盤が0枚の人も今の年のまま）"""
    first = dict(load("mb_releases.json", {}).get("first", {}))
    if MB_DUMP_USE:
        for mb, v in load("mb_dump_first.json", {}).get("years", {}).items():
            first[mb] = v["y"]
    return first


def excluded(d: dict, q: str, exclude: set) -> bool:
    """data/exclude.txt の人か。名前（英語・日本語）か、QID（同じ名前の別人を巻き込まないとき）で見る"""
    return any(norm(x or "") in exclude for x in (d.get("en"), d.get("ja"), q))


def load_exclude():
    p = ROOT / "data" / "exclude.txt"
    if not p.exists():
        return set()
    return {norm(ln) for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")}


# 黒板の「地域で分ける」の地域。国は ISO の2文字（scripts/countries.py が Wikidata から集める）
EUROPE = set("""AD AL AT BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GR HR HU IS IT LI LT LU LV MC MD ME MK MT NL NO
PL PT RO RS RU SE SI SK SM UA VA XK GL""".split())
ASIA_OCEANIA = set("""JP KR KP CN TW HK MO MN IN PK BD LK NP ID PH TH VN MY SG KH LA MM IL TR IR IQ SA AE LB SY JO KZ
UZ AZ GE AM AU NZ FJ PG""".split())


def area_of(country: str | None) -> str | None:
    if not country:
        return None
    if country in ("US", "CA"):
        return "na"
    if country in ("GB", "IE"):
        return "uk"
    if country in EUROPE:
        return "eu"
    if country in ASIA_OCEANIA:
        return "as"
    return "la"  # 中南米・カリブ・アフリカなど


def load_canon():
    """定番リスト（data/canon*.txt）の名前。ズームアウトしても残し、教室の中心にしやすくする"""
    names = set()
    for f in ("canon.txt", "canon_rooms.txt", "canon_jp.txt"):
        p = ROOT / "data" / f
        if p.exists():
            names |= {norm(ln) for ln in p.read_text(encoding="utf-8").splitlines()
                      if ln.strip() and not ln.startswith("#")}
    return names


# 表示名の手直し
# - 英語版 Wikipedia の記事名に付く「(band)」「(musician)」などの区別用の括弧は外す（例: Muse (band) → Muse）
# - Wikidata の英語名にときどき入る打ち間違いは、記事名とほとんど同じなら記事名に合わせる（例: Billie Eillish → Billie Eilish）
DISAMBIG = re.compile(r"\s+\((?:[^()]*\b(?:band|musician|rapper|singer|group|composer|duo|DJ|producer|guitarist|pianist|artist|entertainer)\b[^()]*)\)$", re.I)


def name_key(x: str) -> str:
    """名前を比べるための形。アクセント・記号・大文字小文字・先頭の The・空白の違いは見ない"""
    x = unicodedata.normalize("NFKD", re.sub(r"^the\s+", "", x.casefold()).replace("&", "and").replace("+", "and").replace("$", "s"))
    x = "".join(c for c in x if c.isalnum())  # 空白・点も見ない（H.P. と H. P.）
    return x.replace("ou", "o").replace("uu", "u")  # ローマ字の長音（ō と ou）


def display_name(label: str | None, enwiki: str | None) -> str | None:
    title = urllib.parse.unquote(enwiki.rsplit("/", 1)[-1]).replace("_", " ") if enwiki else None
    title = DISAMBIG.sub("", title) if title else None
    if not label:
        return title
    label = DISAMBIG.sub("", label)
    # アクセント・記号・大文字小文字・先頭の The の違いは打ち間違いとみなさない（元の名前を残す）
    a, b = name_key(label), name_key(title) if title else ""
    if title and a != b and difflib.SequenceMatcher(None, a, b).ratio() >= 0.9:
        return title
    return label


# ---------------------------------------------------------------- 名前を確かめる（指示書 026）
# Wikidata の英語名は、いたずらや途中の編集で壊れることがある（テレマンが「Georiiijiivynr7hcg Philipp Teleiinn」、
# Miley Cyrus が「Miley」になっていた）。手元にある別の名前と比べ、別の名前2つ以上が一致していて、
# Wikidata だけが大きく違うときは、一致しているほうを使う。比べる名前は次の3つ。
#   enwiki      英語版ウィキペディアの記事名（Wikidata のラベルとは別に、記事の移動に合わせて変わる）
#   musicbrainz MusicBrainz の名前（data/raw/mb_names.json。なければメンバー関係と ListenBrainz に出てくる名前。
#               ListenBrainz の名前は MusicBrainz から来ているので、2つを合わせて1つに数える）
#   previous    前の回の名前（docs/data/graph.json）
# - 表記の違い（大文字小文字・記号・先頭の The・アクセント）と、ほとんど同じ名前（打ち間違いほどの違い）は
#   「大きく違う」に数えない。ラテン文字でない名前（宇多田ヒカル、Пётр Чайковский など）は比べない
# - 正しい改名を戻さないよう、今の記事名か MusicBrainz の名前のどちらかが Wikidata と同じなら、Wikidata のままにする
#   （前の回の名前は、改名の前の名前なので、Wikidata の味方には数えない）。別の名前どうしが割れたときも Wikidata のまま
# - data/name_fix.csv に QID で書いた人は、その名前にする（上で直らない人だけ。Miley Cyrus）
# - 日本語名（Wikidata の日本語ラベル）がメンバーや別の人の名前になっている人は、data/ja_fix.csv に QID で書いた名前にする
NAME_SOURCES = {"enwiki": "英語版ウィキペディアの記事名", "musicbrainz": "MusicBrainz", "previous": "前の回"}
NAME_PREFER = ["enwiki", "previous", "musicbrainz"]  # 置き換えるときに使う名前の順（前の回は、画面に出ていた書き方）


def latin_name(x: str) -> bool:
    """文字がラテン文字だけの名前か（数字・記号は見ない）"""
    letters = [c for c in unicodedata.normalize("NFKD", x) if c.isalpha()]
    return bool(letters) and all("LATIN" in unicodedata.name(c, "") for c in letters)


def wiki_title(enwiki: str | None) -> str | None:
    """英語版ウィキペディアの URL → 記事名（区別用の括弧「(band)」「(conductor)」などは外す）"""
    if not enwiki:
        return None
    title = urllib.parse.unquote(enwiki.rsplit("/", 1)[-1]).replace("_", " ")
    return re.sub(r"\s+\([^()]*\)$", "", title) or title


def same_name(a: str, b: str) -> bool:
    """表記の違いか、打ち間違いほどの違いしかない"""
    x, y = name_key(a), name_key(b)
    return x == y or difflib.SequenceMatcher(None, x, y).ratio() >= 0.9


def looks_broken(x: str) -> bool:
    """名前が壊れた形か（いたずらや途中の編集）: 文字の間に数字が挟まる（r7h）、同じ文字が3つ以上続く（iii）。
    この形のないときは、別の名前と違っても改名や別名の書き方かもしれないので置き換えない（指示書 026）"""
    t = unicodedata.normalize("NFKD", x)
    return bool(re.search(r"[^\W\d_]\d+[^\W\d_]", t) or re.search(r"([^\W\d_])\1\1", t, re.I))


def check_name(wd: str | None, others: dict) -> tuple[str | None, dict | None]:
    """Wikidata の英語名と、別の名前（{"enwiki": ..., "musicbrainz": ..., "previous": ...}）を比べる。
    返り値: (使う名前, 記録)。記録は、Wikidata が別の名前2つ以上と大きく違うときだけ
    {"replaced": 置き換えたか, "by": 一致した出どころ, "name": 一致した名前, "why": 置き換えなかった理由}"""
    if not wd or not latin_name(wd):
        return wd, None
    comp = {k: v for k, v in others.items() if v and latin_name(v)}
    differ = {k: v for k, v in comp.items() if not same_name(wd, v)}
    # 違う名前を、同じ名前どうしでまとめる
    groups: list[list[str]] = []
    for k in sorted(differ, key=NAME_PREFER.index):
        for grp in groups:
            if same_name(differ[grp[0]], differ[k]):
                grp.append(k)
                break
        else:
            groups.append([k])
    groups.sort(key=len, reverse=True)
    if not groups or len(groups[0]) < 2:
        return wd, None
    best = groups[0]
    name = differ[best[0]]  # NAME_PREFER の順で先のもの
    rec = {"replaced": False, "by": best, "name": name, "why": None}
    with_wd = [k for k in comp if k != "previous" and k not in differ]
    if with_wd:
        rec["why"] = "、".join(NAME_SOURCES[k] for k in with_wd) + " が Wikidata と同じ（改名かもしれない）"
    elif len(groups) > 1 and len(groups[1]) == len(best):
        rec["why"] = "別の名前どうしが割れている"
    elif not looks_broken(wd):
        rec["why"] = "Wikidata の名前に壊れた形がない（改名や別の書き方かもしれない）"
    else:
        rec["replaced"] = True
        return name, rec
    return wd, rec


def read_name_fix(path: Path | None = None) -> dict:
    """data/name_fix.csv（qid,name,note。# で始まる行は説明）→ {QID: 名前}"""
    path = path or ROOT / "data" / "name_fix.csv"
    if not path.exists():
        return {}
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return {r["qid"].strip(): r["name"].strip() for r in csv.DictReader(lines)
            if (r.get("qid") or "").strip() and (r.get("name") or "").strip()}


def read_ja_fix(path: Path | None = None) -> dict:
    """data/ja_fix.csv（qid,ja,note。# で始まる行は説明）→ {QID: 日本語名}。
    Wikidata の日本語ラベルが、メンバーや別の人・会社の名前になっている人だけを書く（指示書 056）"""
    path = path or ROOT / "data" / "ja_fix.csv"
    if not path.exists():
        return {}
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return {r["qid"].strip(): r["ja"].strip() for r in csv.DictReader(lines)
            if (r.get("qid") or "").strip() and (r.get("ja") or "").strip()}


class NameGuard:
    """名前を確かめるための材料と、確かめた結果（data/name_check.md に書く）"""

    def __init__(self, mb_names=None, previous=None, fixes=None, ja_fixes=None):
        self.mb_names = dict(mb_names or {})   # MBID → MusicBrainz の名前
        self.previous = dict(previous or {})   # QID → 前の回の名前
        self.fixes = dict(fixes or {})         # QID → data/name_fix.csv の名前
        self.ja_fixes = dict(ja_fixes or {})   # QID → data/ja_fix.csv の日本語名
        self.ja_log: dict[str, dict] = {}      # QID → {"wd": Wikidata の日本語ラベル, "ja": 表の名前}
        self.log: dict[str, dict] = {}         # QID → 記録
        self.seen: set[str] = set()            # 比べた人の QID
        self.seen_mb: set[str] = set()         # そのうち MusicBrainz の名前があった人

    @classmethod
    def load(cls):
        """data/raw/ と前の回の graph.json から作る（graph.json を書き直す前に呼ぶ）"""
        mb_names = {}
        lb = load("listenbrainz.json", {}).get("similar", {})
        counts: dict[str, dict[str, int]] = {}
        for sims in lb.values():
            for x in sims:
                if x.get("mbid") and x.get("name"):
                    c = counts.setdefault(x["mbid"], {})
                    c[x["name"]] = c.get(x["name"], 0) + 1
        mb_names.update({m: max(c, key=lambda k: (c[k], k)) for m, c in counts.items()})
        for ms in load("musicbrainz.json", {}).get("members", {}).values():
            mb_names.update({m["mbid"]: m["name"] for m in ms if m.get("mbid") and m.get("name")})
        mb_names.update({m: n for m, n in load("mb_names.json", {}).get("names", {}).items() if n})
        previous = {}
        if OUT.exists():
            try:
                for n in json.loads(OUT.read_text(encoding="utf-8")).get("nodes", []):
                    q = n.get("qid") or (n.get("music") or {}).get("qid")
                    if q and n.get("name"):
                        previous.setdefault(q, n["name"])
            except (OSError, ValueError) as e:
                log(f"前の回の graph.json を読めない（前の回の名前は使わない）: {e}")
        return cls(mb_names, previous, read_name_fix(), read_ja_fix())

    def ja(self, q: str, d: dict) -> str | None:
        """その人の日本語名（Wikidata の日本語ラベル。data/ja_fix.csv に書いた人は、その名前）"""
        if q in self.ja_fixes:
            self.ja_log[q] = {"wd": d.get("ja"), "ja": self.ja_fixes[q]}
            return self.ja_fixes[q]
        return d.get("ja")

    def name(self, q: str, d: dict) -> str | None:
        """その人の英語名（Wikidata のラベル）を確かめて返す"""
        wd = d.get("en")
        self.seen.add(q)
        if self.mb_names.get(d.get("mb")):
            self.seen_mb.add(q)
        if q in self.fixes:
            self.log[q] = {"fix": True, "wd": wd, "name": self.fixes[q]}
            return self.fixes[q]
        others = {"enwiki": wiki_title(d.get("enwiki")), "musicbrainz": self.mb_names.get(d.get("mb")),
                  "previous": self.previous.get(q)}
        name, rec = check_name(wd, others)
        if rec:
            self.log[q] = dict(rec, wd=wd, others=others)
        return name

    def write(self, path: Path | None = None):
        path = path or ROOT / "data" / "name_check.md"
        def line(q, r):
            srcs = "、".join(f"{NAME_SOURCES[k]}「{r['others'][k]}」" for k in r["by"])
            return f"- {r['name'] if r['replaced'] else r['wd']}（{q}）: Wikidata「{r['wd']}」、{srcs}"
        rep = sorted((line(q, r) for q, r in self.log.items() if not r.get("fix") and r["replaced"]), key=str.casefold)
        kept = sorted((line(q, r) + f" → {r['why']}" for q, r in self.log.items()
                       if not r.get("fix") and not r["replaced"]), key=str.casefold)
        fix = sorted((f"- {r['name']}（{q}）: Wikidata「{r['wd']}」" + ("（Wikidata が同じになったので、表から消してよい）"
                      if r["wd"] == r["name"] else "") for q, r in self.log.items() if r.get("fix")), key=str.casefold)
        lines = ["# 名前の確かめ（scripts/build.py が作る。指示書 026）", "",
                 "Wikidata の英語名を、英語版ウィキペディアの記事名・MusicBrainz の名前・前の回の名前と比べた結果。"
                 "別の名前2つ以上が一致していて、Wikidata だけが大きく違うときは、一致しているほうを使う。", "",
                 f"- 比べた人: {len(self.seen)}人（MusicBrainz の名前があった人 {len(self.seen_mb)}人）", "",
                 f"## 置き換えた名前（{len(rep)}人）", "", *(rep or ["- （いない）"]), "",
                 f"## 迷って置き換えなかった名前（{len(kept)}人）", "", *(kept or ["- （いない）"]), "",
                 f"## data/name_fix.csv で決めた名前（{len(fix)}人）", "", *(fix or ["- （いない）"])]
        jafix = sorted((f"- {r['ja']}（{q}）: Wikidata の日本語ラベル「{r['wd'] or 'なし'}」"
                        + ("（Wikidata が同じになったので、表から消してよい）" if r["wd"] == r["ja"] else "")
                        for q, r in self.ja_log.items()), key=str.casefold)
        lines += ["", f"## data/ja_fix.csv で決めた日本語名（{len(jafix)}人）", "", *(jafix or ["- （いない）"])]
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
        log(f"名前の確かめ: 置き換え {len(rep)}、迷って置き換えなかった {len(kept)}、表で決めた {len(fix)}")


def decide_since(q, d, albums, first_release, wd_first, bands_of_person, wd_groups, group_mb, qid_of_mb, start_of):
    """年表に置く年と、その年の種類（release / active / formed / guess）を決める。

    raijyo さんの方針は「最初のディスクが出た年が活動開始」。次の順に決める（特定の人の名前や ID では決めない）。
    1. 最初の公式リリースの年。MusicBrainz（編集盤・ライブなどを除いた公式のアルバム・シングル・EP）と、
       Wikidata の作品（演奏者がその人のアルバム・シングル・EP の発売日。編集盤・ライブ・リミックス・映像は除く）の
       2つから取る。食い違うときの選び方は下の choose（ふつうは MusicBrainz）。
       ただし、生まれて10年より前の年は、別人か間違いとして使わない
       （結成年は Wikidata の値がずれていることがあるので、ここでは使わない）
    2. 個人は、在籍したバンドの最初のリリースも含める（MusicBrainz のメンバー関係と Wikidata の所属グループ）。
       本人の活動開始より前に出ていたバンドは、あとから加入したバンドなので使わない
    3. リリースの年が活動開始年より後のときは、録音が登録されていないだけのことがあるので、次のときだけ使う
       - 2つの出どころの年が1年以内でそろっている
       - 片方だけのときは、本人と在籍バンドの分を取り終えていて、活動開始が1950年以降で、10年以内。
         ただし所属グループをまだ調べていない個人は、バンド時代が抜けているかもしれないので5年以内
       - 活動開始年が分からないときは、1920年以降に生まれ、生年+35 までに出ている
    4. 分からない人、1900年より前に生まれた人（レコード以前）は 活動開始年 → 結成年 → 生年+20
    """
    birth = d.get("birth")
    human = bool(d.get("human"))
    active = d.get("active")
    formed = None if human else d.get("start")
    # 10歳より前の活動開始年は子役など音楽以外のことが多いので目安にしない（レコード以前の神童は除く）
    old_since = active or formed
    known = old_since if old_since and (not birth or birth < 1900 or old_since > birth + 10) else None

    def ok_year(y):
        if not y:
            return False
        if birth and y < birth + 10:  # 生まれる前や10歳より前は別人・間違い
            return False
        return y <= time.gmtime().tm_year

    album_years = [a["y"] for a in albums if ok_year(a["y"])]

    def band_ok(y):  # 本人の活動開始より前に出ていたバンドは、あとから加入したバンド
        # 活動開始が分からないときは、本人の盤と同じく生まれて10年から数える（子どものころにグループで出た人。指示書 067）
        return y >= known - 1 if known else (not birth or y >= birth + 10)

    # 在籍したバンド（MusicBrainz と Wikidata の両方から。QID と MBID の両方で引けるようにする）
    bands = []
    for b in bands_of_person.get(d.get("mb"), []):
        bands.append((qid_of_mb.get(b), b))
    for g in wd_groups.get(q, []):
        if all(g != x for x, _ in bands):
            bands.append((g, group_mb.get(g)))
    # 本人と在籍したバンドのそれぞれで、2つの出どころから1つの年を選び、そのうちいちばん古い年を使う。
    # 1つの人やバンドで2つが食い違うときは MusicBrainz を使う（Wikidata の作品には、カバー曲の元の曲の日付やデモが混じる）。
    # ただし MusicBrainz の年が活動開始から10年以上あと（抜けや再発の年）のときは、Wikidata の早いほうを使う
    def choose(mb, wd, start):
        # 活動開始の3年以上前の MusicBrainz の年は、私家録音や別人の盤のことが多い（Bob Dylan の 1956 など）。
        # Wikidata に活動開始のころからの年があれば、そちらを使う
        if mb and wd and start and mb <= start - 3 and wd >= start - 1:
            mb = None
        if mb and wd and abs(mb - wd) > 1:
            return (wd if (start and mb - start > 10 and wd < mb) else mb), False
        # 1年だけ違うときも MusicBrainz を使う（Wikidata の早いほうは、録音やデモの年のことが多い）
        return (mb or wd), bool(mb and wd)

    # Wikidata の年は、活動開始（グループは結成）の2年前より古ければ使わない（Pearl Jam の 1961 など、元の曲の日付）
    def wd_ok(y, start):
        return ok_year(y) and (not start or y >= start - 2)

    picks = []  # (年, 2つの出どころがそろっているか)
    if not (birth and birth < 1900):
        own_mb, own_wd = first_release.get(d.get("mb")), wd_first.get(q)
        own = choose(own_mb if ok_year(own_mb) else None, own_wd if wd_ok(own_wd, known) else None, known)
        # すでに盤を出していたバンドにあとから入った個人（バンドの MusicBrainz の年が活動開始の1年前より早い）は、
        # 本人の盤が活動開始より10年を超えて後なら、その年を使わない（グループ時代より後のソロの年になるため。指示書 067）
        joined_later = human and known and any(
            first_release.get(bm) and first_release[bm] < known - 1 for _, bm in bands)
        if not (joined_later and own[0] and own[0] - known > 10):
            picks.append(own)
        for bq, bm in bands:
            y_mb = first_release.get(bm) if bm else None
            y_wd = wd_first.get(bq) if bq else None
            picks.append(choose(y_mb if ok_year(y_mb) and band_ok(y_mb) else None,
                                y_wd if wd_ok(y_wd, start_of.get(bq)) and band_ok(y_wd) else None, start_of.get(bq)))
    picks = [p for p in picks if p[0]]
    disc = min(p[0] for p in picks) if picks else None
    agreed = any(p[0] == disc and p[1] for p in picks)
    guess = known or (birth + 20 if birth else None)
    if disc and guess and disc > guess and not agreed:
        # 本人か在籍バンドの分がまだどちらの出どころでも取れていないときは、従来より後ろへは動かさない
        fetched = lambda mb, wq: (mb in first_release) or (wq in wd_first)
        complete = fetched(d.get("mb"), q) and all(fetched(bm, bq) for bq, bm in bands)
        if not complete:
            use = False
        elif known:
            # 個人で、在籍したバンドがまだ分からない（Wikidata の所属グループを調べていない）ときは、
            # バンド時代が抜けているかもしれないので5年まで
            limit = 10 if (not human or bands or q in wd_first) else 5
            use = known >= 1950 and disc - known <= limit
        else:
            use = bool(birth) and birth >= 1920 and disc <= birth + 35
        if not use:
            disc = None
    if disc:
        since, since_by = disc, "release"
    elif active:
        since, since_by = active, "active"
    elif formed:
        since, since_by = formed, "formed"
    elif birth:
        since, since_by = birth + 20, "guess"
    else:
        since, since_by = None, None
    # Wikidata の代表アルバムが、決めた年より古いときはそちらを使う（その人の作品の発売年なのでリリースの年）
    if album_years and not (birth and birth < 1900) and (not since or min(album_years) < since):
        since, since_by = min(album_years), "release"
    # 生年+20 で決めた年が来年以降になる若い人は、今年にする（年表が未来まで伸びないように）
    if since and since > time.gmtime().tm_year:
        since = time.gmtime().tm_year
    return since, since_by


def add_wikidata(g: Graph, school: bool = True, names: NameGuard | None = None):
    """school=True のときは、音楽室のためだけに集めた名手（player_only）を、集める前と同じ扱いにする
    （ほかの人とのつながりで出てくる分だけ残し、名手のために増えた線は入れない。指示書 010）。
    names は名前を確かめる材料（指示書 026。なければ data/raw/ と前の回の graph.json から作る）"""
    names = names or NameGuard.load()
    wd = load("wikidata.json", {})
    exclude = load_exclude()
    alias = jp_room_aliases()
    arts = {q: dict(d) for q, d in wd.get("artists", {}).items() if not excluded(d, q, exclude)}
    if school:
        # 名手のためだけに集めた人（collect.py の music_only）は入れず、ほかの理由でもいる名手（player_only）は、集める前と同じ扱い
        arts = {q: d for q, d in arts.items() if not d.get("music_only")}
        for d in arts.values():
            if d.get("player_only"):
                d["core"] = False
                d.pop("sitelinks", None)
    countries = load("countries.json", {})
    first_release = first_release_years()  # MBID → 最初のリリース年（collect.py と mb_dump.py が取る）
    mb_albums = load("mb_releases.json", {}).get("albums", {})  # MBID → アルバム（Wikidata に1枚もない人の分）
    by_hand = read_albums()
    wdr = load("wd_releases.json", {})
    wd_first = wdr.get("first", {})  # QID → Wikidata の作品のいちばん古い発売年（collect.py が取る）
    wd_groups = wdr.get("groups", {})  # QID → 在籍したグループの QID（Wikidata の所属グループ）
    group_mb = wdr.get("group_mb", {})  # グループの QID → MBID
    qid_of_mb = {d.get("mb"): q for q, d in arts.items() if d.get("mb")}
    qid_of_mb.update({m: g for g, m in group_mb.items() if m not in qid_of_mb})
    start_of = {q: d.get("active") or d.get("start") for q, d in arts.items()}  # 活動開始（なければ結成）
    bands_of_person = {}  # メンバーの MBID → 在籍したバンドの MBID
    for band, members in load("musicbrainz.json", {}).get("members", {}).items():
        for m in members:
            if m.get("mbid"):
                bands_of_person.setdefault(m["mbid"], []).append(band)
    skipped = 0
    for q, d in arts.items():
        # 影響関係でつながっただけの、ほとんど知られていない人も「掘り出し」として載せる。
        # ただし年代がまったく分からない人は年表に置けないので載せない
        if not d.get("core") and d.get("sl") is not None and d["sl"] < 15 and \
                not (d.get("active") or d.get("start") or d.get("birth") or first_release.get(d.get("mb")) or
                     any(a.get("year") for a in d.get("albums", []))):
            skipped += 1
            continue
        wd_label = d.get("en")
        d["en"] = display_name(names.name(q, d), d.get("enwiki"))
        d["ja"] = names.ja(q, d)  # 日本語ラベルが別の人の名前の人は data/ja_fix.csv で直す（指示書 056）
        nid = d.get("mb") or q
        wiki = d.get("jawiki") or d.get("enwiki")
        albums = [{"t": a.get("en") or a.get("ja"), "y": a.get("year")}
                  for a in d.get("albums", []) if a.get("en") or a.get("ja")]
        since, since_by = decide_since(q, d, albums, first_release, wd_first, bands_of_person, wd_groups,
                                       group_mb, qid_of_mb, start_of)
        # alt: その人のほかの MusicBrainz の ID（別名。指示書 037）。画面は別名の URL や ♥ も同じ人として扱う
        g.add_node(nid, name=d.get("en") or d.get("ja") or q, ja=d.get("ja"), qid=q, mbid=d.get("mb"),
                   alt=[a for a in d.get("alt") or [] if a != nid],
                   genres=d.get("genres", []), year=d.get("start") or d.get("birth"), since=since, since_by=since_by,
                   albums=albums_for(q, d, by_hand, mb_albums),
                   human=bool(d.get("human")), wiki=wiki, core=bool(d.get("core")), pop=d.get("sitelinks") or d.get("sl"),
                   jp=1 if d.get("japan") else None, jp_row=d.get("jp_row"),
                   area=area_of(countries.get(q) or ("JP" if d.get("japan") else None)))
        for x in alias.get(d.get("jp_row"), ()):  # 名簿に書いた別の書き方でも探せるように（外部調査 CSV の名前と合わせる）
            g.index.setdefault(norm(x), nid)
        # 名前を置き換えた人も、Wikidata の名前で探せるようにする（外部調査 CSV・定番リストなどが元の名前で書いてあるとき。指示書 026）
        if wd_label and d.get("en") and norm(wd_label) != norm(d["en"]):
            g.index.setdefault(norm(wd_label), nid)
            g.nodes[nid].setdefault("_aka", []).append(wd_label)
    n = 0
    for e in wd.get("influences", []):
        a, b = arts.get(e["from"]), arts.get(e["to"])
        if not a or not b or (a.get("mb") or e["from"]) not in g.nodes or (b.get("mb") or e["to"]) not in g.nodes:
            continue
        # 名手を集めたために増えた線（collect.py の music_only）は、学校には入れない
        if school and e.get("music_only"):
            continue
        g.add_edge("influence", a.get("mb") or e["from"], b.get("mb") or e["to"], 0.8,
                   {"label": "Wikidata", "url": f"https://www.wikidata.org/wiki/{e['to']}#P737"}, directed=True)
        n += 1
    log(f"Wikidata: {len(arts) - skipped} artists ({skipped} obscure without year skipped), {n} influence edges")


def add_listenbrainz(g: Graph, skip: set | None = None):
    lb = load("listenbrainz.json", {})
    n = 0
    for mbid, sims in lb.get("similar", {}).items():
        if mbid not in g.nodes or not sims or (skip and mbid in skip):
            continue
        top = max(float(s["score"]) for s in sims) or 1
        for s in sims:
            t = g.find(mbid=s.get("mbid"))
            if not t:
                continue
            w = 0.3 + 0.6 * float(s["score"]) / top
            g.add_edge("similar", mbid, t, w, {"label": "ListenBrainz",
                                               "url": f"https://listenbrainz.org/artist/{mbid}/"})
            n += 1
    log(f"ListenBrainz: {n} similar edges")


def add_musicbrainz(g: Graph, skip: set | None = None):
    mb = load("musicbrainz.json", {})
    bands_of: dict[str, list] = {}
    names = {}
    for band, members in mb.get("members", {}).items():
        if band not in g.nodes or (skip and band in skip):
            continue
        for m in members:
            if m.get("mbid"):
                bands_of.setdefault(m["mbid"], []).append((band, m))
                names[m["mbid"]] = m.get("name")
    # Wikidata 側の MBID が古い（MusicBrainz で統合された）と、同じ人が2人に分かれる（Sting、Bunny Wailer など）。
    # メンバーとして MusicBrainz に出てこない ID を持つ、同じ名前の Wikidata の人がいればその人にまとめる
    member_ids = {m.get("mbid") for ms in mb.get("members", {}).values() for m in ms}
    same_name = {}
    for nid, a in g.nodes.items():
        if a.get("human") and a.get("qid") and nid not in member_ids:
            same_name.setdefault((a.get("name") or "").lower(), []).append(nid)
    # 「Hiro」のように同じ名前の別人が何人もメンバーにいる名前はまとめない
    member_names = {}
    for ms in mb.get("members", {}).values():
        for m in ms:
            if m.get("mbid"):
                member_names.setdefault((m.get("name") or "").lower(), set()).add(m["mbid"])
    merged = {}
    for person in list(bands_of):
        if person in g.nodes:
            continue
        cand = same_name.get((names.get(person) or "").lower(), [])
        if len(cand) == 1 and len(member_names.get((names.get(person) or "").lower(), ())) == 1:
            merged[person] = cand[0]
    for old, new in merged.items():
        bands_of.setdefault(new, []).extend(bands_of.pop(old))
    n = 0
    for person, bands in bands_of.items():
        # 黒板に載っている人か、2つ以上のバンドをつなぐ人だけ載せる（線が多すぎないように）
        if person not in g.nodes and len(bands) < 2:
            continue
        if person not in g.nodes:
            g.add_node(person, name=names[person], mbid=person, human=True,
                       genres=sorted({x for b, _ in bands for x in g.nodes[b]["genres"]}))
        for band, m in bands:
            w = 1.0 if m.get("original") else 0.85
            years = "〜".join(x[:4] for x in (m.get("begin"), m.get("end")) if x) or None
            g.add_edge("member", person, band, w,
                       {"label": "MusicBrainz", "url": f"https://musicbrainz.org/artist/{band}"},
                       note=f"在籍 {years}" if years else None)
            n += 1
    log(f"MusicBrainz: {n} member edges（同じ人にまとめた {len(merged)} 人）")


def read_external(check_only=False):
    """data/external/*.csv を読む。エラーは (ファイル, 行, 内容) で返す。"""
    rows, errors = [], []
    for path in sorted(EXTERNAL.glob("*.csv")):
        if path.name.startswith("_"):  # _template.csv などは読まない
            continue
        with path.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            missing = [c for c in REQUIRED if c not in (reader.fieldnames or [])]
            if missing:
                errors.append((path.name, 1, f"列がありません: {', '.join(missing)}"))
                continue
            for i, r in enumerate(reader, start=2):
                r = {k.strip(): (v or "").strip() for k, v in r.items() if k}
                if not any(r.values()):
                    continue
                if not r["artist"] or not r["target"]:
                    errors.append((path.name, i, "artist と target は必須です"))
                    continue
                if r["relation"] not in RELATIONS:
                    errors.append((path.name, i, f"relation「{r['relation']}」は使えません。"
                                                 f"使える言葉: {', '.join(RELATIONS)}"))
                    continue
                st = r.get("strength") or "3"
                if not st.isdigit() or not 1 <= int(st) <= 5:
                    errors.append((path.name, i, f"strength は 1〜5 の数字です（{st}）"))
                    continue
                # 「スピッツ (バンド)」のような Wikipedia の括弧書きは外して、既存の人と突き合うようにする
                for side in ("artist", "target"):
                    r[side] = re.sub(r"\s*[（(][^)）]*[)）]\s*$", "", r[side]) or r[side]
                r["_file"], r["_line"] = path.name, i
                rows.append(r)
    return rows, errors


def add_external(g: Graph, rows):
    added_nodes = 0
    for r in rows:
        ids = []
        for side in ("artist", "target"):
            nid = g.find(r[side], r.get(f"{side}_mbid") or None)
            if not nid:
                nid = r.get(f"{side}_mbid") or "x:" + norm(r[side])
                genre = r.get(f"{side}_genre")
                g.add_node(nid, name=r[side], mbid=r.get(f"{side}_mbid") or None,
                           genres=[x.strip() for x in re.split(r"[;/、,]", genre) if x.strip()] if genre else [])
                added_nodes += 1
            elif r.get(f"{side}_genre"):
                g.add_node(nid, genres=[x.strip() for x in re.split(r"[;/、,]", r[f"{side}_genre"]) if x.strip()])
            ids.append(nid)
        kind, direction = RELATIONS[r["relation"]]
        a, b = ids
        if direction == "b>a":
            a, b = b, a
        w = 0.2 * int(r.get("strength") or 3)
        url = r.get("source_url") or ""
        label = re.sub(r"^https?://(www\.)?", "", url).split("/")[0] or r["_file"]
        g.add_edge(kind, a, b, w, {"label": label, "url": url} if url else {"label": r["_file"]},
                   directed=direction is not None, note=r.get("note") or None)
    log(f"external: {len(rows)} rows, {added_nodes} new artists")


# ---------------------------------------------------------------- 仕上げ
def read_albums(path: Path | None = None) -> dict:
    """data/albums.csv（qid,title,year,source_url）→ {QID: [{"t", "y"}]}。
    Wikidata にも MusicBrainz にも代表アルバムがない人の分を、出典で確かめて手で書く。書いた順に全部出す"""
    path = path or ROOT / "data" / "albums.csv"
    out: dict[str, list] = {}
    if path.exists():
        with path.open(encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                out.setdefault(r["qid"], []).append({"t": r["title"], "y": int(r["year"])})
    return out


def albums_for(q: str, d: dict, by_hand: dict, mb_albums: dict) -> list[dict]:
    """代表アルバム: 手で書いた表 → Wikidata → MusicBrainz（Wikidata に1枚もない人だけ。古い順）"""
    if q in by_hand:
        return by_hand[q]
    wd = [{"t": a.get("en") or a.get("ja"), "y": a.get("year")} for a in d.get("albums", []) if a.get("en") or a.get("ja")]
    return (wd or mb_albums.get(d.get("mb")) or [])[:4]


def requested_qids() -> set[str]:
    """リクエストで受け付けた人の QID（指示書 015）"""
    from artist_requests import accepted  # noqa: PLC0415
    return {r["qid"] for r in accepted()}


JAPANESE = re.compile(r"[ぁ-ゟ一-鿿々]")  # ひらがな・漢字（カタカナだけの名前は、海外の人の読みと区別できない）


def name_list(fname: str) -> set[str]:
    """data/ の名前の一覧（1行に1人。# の行は説明）"""
    p = ROOT / "data" / fname
    if not p.exists():
        return set()
    return {norm(ln) for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")}


def jp_room_table() -> dict[str, list[str]]:
    """日本の学校の教室の名簿（data/jp_rooms.csv）→ {名前: 教室の並び}"""
    p = ROOT / "data" / "jp_rooms.csv"
    if not p.exists():
        return {}
    lines = [ln for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    out = {}
    for r in csv.DictReader(lines):
        rooms = [x.strip() for x in r["rooms"].split(";") if x.strip()]
        for name in r["name"].split("|"):
            out[norm(name)] = rooms
    return out


def jp_room_aliases() -> dict[str, list[str]]:
    """名簿の行の名前（先頭）→ その行に書いた名前全部"""
    p = ROOT / "data" / "jp_rooms.csv"
    if not p.exists():
        return {}
    lines = [ln for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return {r["name"].split("|")[0]: r["name"].split("|") for r in csv.DictReader(lines)}


def jp_room_since() -> dict[str, int]:
    """名簿の since 欄（年が分からない人のための見当の年）→ {名前: 年}"""
    p = ROOT / "data" / "jp_rooms.csv"
    if not p.exists():
        return {}
    lines = [ln for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return {norm(x): int(r["since"]) for r in csv.DictReader(lines) if (r.get("since") or "").strip() for x in r["name"].split("|")}


def jp_rooms_of(n: dict, table: dict[str, list[str]]) -> list[str] | None:
    """その人の名簿の行の教室。名簿にいなければ None"""
    for x in (n.get("jp_row"), n.get("ja"), n.get("name"), *n.get("_aka", [])):
        if x and norm(x) in table:
            return table[norm(x)]
    return None


def set_jp_rooms(nodes, table: dict[str, list[str]]):
    """日本の人の教室（raijyo さん 2026-12-29「ソウルやファンクにももクロがいるのは絶対おかしい」）。
    Wikidata には「J-pop・contemporary R&B・disco」のように、要素を並べただけのジャンルが多い。
    名簿の人は名簿の教室に。ほかの人は、いちばん合う教室1つと、ポップ・ロックにだけ入れる"""
    for n in nodes:
        if not n.get("jp"):
            continue
        rooms = n.get("_jprooms")
        if rooms:
            n["rooms"] = list(rooms)
            n.pop("guessRoom", None)
        else:
            n["rooms"] = n["rooms"][:1] + [r for r in n["rooms"][1:] if r in ("pop", "rock")]


def mark_japanese(nodes, edges, names: set[str] | None = None):
    """国が Wikidata に書かれていない日本の人（NUMBER GIRL・奥田民生・AKB48 のメンバーなど）にも、日本の印を付ける。
    印がないと、世界の学校の教室に出てしまう（raijyo さん 2026-12-26「世界のポップの教室に akb48 とかはおかしい」）。
    - つながりの相手が全員日本の人で、日本のグループのメンバーである人
    - 影響・似ている線の相手の半分以上が日本の人で、さらに、相手が2人以上いる・日本語版 Wikipedia に記事がある・
      名前にひらがなか漢字がある、のどれかに合う人
    - data/jp_names.txt に書いた人
    印を付けた人のつながりで決まる人もいるので、増えなくなるまで繰り返す"""
    names = name_list("jp_names.txt") if names is None else names
    jp = {n["id"] for n in nodes if n.get("jp")}
    near, bands = {}, {}
    for e in edges:
        for a, b in ((e["s"], e["t"]), (e["t"], e["s"])):
            (bands if e["type"] == "member" else near).setdefault(a, set()).add(b)
    found = []
    while True:
        new = []
        for n in nodes:
            i = n["id"]
            if i in jp or n.get("area"):
                continue
            m, b = near.get(i, set()), bands.get(i, set())
            k = len(m & jp)
            if (norm(n.get("name") or "") in names or (b and b <= jp and m <= jp) or
                    (k and k * 2 >= len(m) and (k >= 2 or "//ja.wikipedia.org" in (n.get("wiki") or "") or
                                                JAPANESE.search(n.get("name") or "")))):
                new.append(n)
        if not new:
            break
        for n in new:
            n["jp"], n["area"] = 1, area_of("JP")
            jp.add(n["id"])
        found += new
    log(f"国が分からない日本の人に印を付けた: {len(found)}")
    return found


def mark_abroad(nodes, edges, names: set[str] | None = None):
    """海外で活動する日本の人（世界の学校に残す人）に abroad の印を付ける。
    海外のバンドのメンバー（ダモ鈴木 = Can など）と、data/jp_abroad.txt に書いた人（スティーヴ・アオキ など）"""
    names = name_list("jp_abroad.txt") if names is None else names
    by_id = {n["id"]: n for n in nodes}
    for e in edges:
        if e["type"] != "member":
            continue
        for me, band in ((e["s"], e["t"]), (e["t"], e["s"])):
            m, b = by_id.get(me), by_id.get(band)
            if m and b and m.get("jp") and m.get("human") and not b.get("human") and b.get("area") and not b.get("jp"):
                m["abroad"] = 1
    for n in nodes:
        if n.get("jp") and norm(n.get("name") or "") in names:
            n["abroad"] = 1


def finish(g: Graph, keep: set | None = None):
    canon = load_canon()
    deg = {}
    for e in g.edges.values():
        for x in (e["s"], e["t"]):
            deg[x] = deg.get(x, 0) + 1
    # 線が1本もない人は載せない。ただし keep の人（音楽室の名手。指示書 010）と、
    # raijyo さんがリクエストした人（data/requests.csv）は、線がなくても年表に置く
    asked = requested_qids()
    # 日本の学校の名簿（data/jp_rooms.csv）の人も、線がなくても年表に置く
    table, about_year = jp_room_table(), jp_room_since()
    for n in g.nodes.values():
        # 「x:」の人は、つながりの表（data/external）にだけ名前があり、Wikidata で見つからなかった人。名簿と同じ名前なら日本の人とみなす
        r = jp_rooms_of(n, table) if n.get("jp") or not n.get("area") and (
            n["id"].startswith("x:") or JAPANESE.search((n.get("ja") or "") + (n.get("name") or ""))) else None
        if r:
            n["_jprooms"] = r
            y = next((about_year[norm(x)] for x in (n.get("jp_row"), n.get("ja"), n.get("name")) if x and norm(x) in about_year), None)
            if y and not n.get("since"):
                n["since"], n["since_by"] = y, "guess"
            n["jp"], n["area"] = 1, area_of("JP")
    keep = set(keep or ()) | {n["id"] for n in g.nodes.values() if n.get("qid") in asked or (n.get("core") and n.get("_jprooms"))}
    nodes = [n for n in g.nodes.values() if deg.get(n["id"]) or n["id"] in keep]
    by_id = {n["id"]: n for n in nodes}
    nbr = {}
    for e in g.edges.values():
        nbr.setdefault(e["s"], []).append(e["t"])
        nbr.setdefault(e["t"], []).append(e["s"])
    # ジャンルの並べ替え: つながっている相手（似ている人・影響関係・メンバー）にも付いているジャンルを前に。
    # Wikidata には「ジョン・リー・フッカー＝アフロ・キューバン・ジャズ」のような外れたジャンルが混じるので、
    # 誰とも共有していない珍しいジャンルは後ろに回し、教室を決めるときも軽く数える
    gfreq = {}
    for n in nodes:
        for x in n["genres"]:
            gfreq[x] = gfreq.get(x, 0) + 1
    for n in nodes:
        support = {x: 0 for x in n["genres"]}
        for m in nbr.get(n["id"], []):
            mg = by_id.get(m, {}).get("genres") or []
            for x in mg:
                if x in support:
                    support[x] += 1
        n["genres"] = sorted(n["genres"], key=lambda x: (-support[x], -gfreq.get(x, 0), x))
        weights = {x: 1.0 if support[x] or gfreq.get(x, 0) >= 8 else 0.3 for x in n["genres"]}
        n["_w"] = weights
    for n in nodes:
        n["rooms"] = rooms_for(n["genres"], n["_w"])
        fixed = ROOM_BY_QID.get(n.get("qid"))
        if fixed:
            n["rooms"] = [fixed] + [r for r in n["rooms"] if r != fixed]
        elif not n["genres"]:
            al = [a.get("t") or "" for a in n.get("albums") or []]
            film = [t for t in al if FILM_ALBUM.search(t) and not GAME_ALBUM.search(t)]
            if len(film) >= 3 and len(film) >= 0.6 * len(al):
                n["rooms"] = ["classical"]
        if n.get("name"):
            n["name"] = DISAMBIG.sub("", n["name"])
    # ジャンルが分からない人は、つながっている相手の教室を借りる。それでもなければロック
    # ジャンルが書いてあるのに音楽のものが一つもない人（画家・俳優など）は外す
    # ジャンルが分からず、聴き手の似ている関係もバンドのメンバー関係もない人（作家・浮世絵師など）も外す
    music_link = set()
    for e in g.edges.values():
        if e["type"] in ("similar", "member"):
            music_link.add(e["s"])
            music_link.add(e["t"])
    # data/exclude.txt の人は、どこから入ってきても外す（Wikidata 以外の、外部調査や ListenBrainz から入った人も。指示書 001）
    ex = load_exclude()
    gone = {n["id"] for n in nodes if norm(n.get("name") or "") in ex or norm(n.get("ja") or "") in ex
            or norm(n.get("qid") or "") in ex}
    if gone:
        nodes = [n for n in nodes if n["id"] not in gone]
        for i in gone:
            by_id.pop(i, None)
        print(f"data/exclude.txt で外した人（Wikidata 以外から入った分）: {len(gone)}")
    # keep の人（音楽室の名手）は、ジャンルが分からなくても外さない（教室は下の決め方で借りる。指示書 037）
    drop = {n["id"] for n in nodes if not n["rooms"] and not (keep and n["id"] in keep) and
            ((n["genres"] and not n.get("core")) or n["id"] not in music_link)}
    if drop:
        nodes = [n for n in nodes if n["id"] not in drop]
        for i in drop:
            by_id.pop(i, None)
        print(f"音楽家ではなさそうな人を除外: {len(drop)}")
    for n in nodes:
        if not n["rooms"]:
            votes = {}
            for m in nbr.get(n["id"], []):
                for r in by_id.get(m, {}).get("rooms", [])[:1]:
                    votes[r] = votes.get(r, 0) + 1
            n["rooms"] = [max(votes, key=votes.get)] if votes else ["rock"]
            n["guessRoom"] = 1
        n["deg"] = deg.get(n["id"], 0)
        if n.get("qid") in asked:
            n["asked"] = 1  # 画面側（日本の学校の絞り込み）でも、線がないからと外さないための印
        if any(norm(x or "") in canon for x in [n.get("name"), n.get("ja"), *n.get("_aka", [])]):
            n["canon"] = 1
        n.pop("core", None)
        n.pop("_aka", None)
        n.pop("_w", None)
        if not n.get("human"):
            n.pop("human", None)
        if not n.get("jp"):
            n.pop("jp", None)
        if not n.get("area"):
            n.pop("area", None)
        n["genres"] = n["genres"][:8]
    edges = [e for e in g.edges.values() if e["s"] in by_id and e["t"] in by_id]
    mark_japanese(nodes, edges)
    mark_abroad(nodes, edges)
    set_jp_rooms(nodes, table)
    for n in nodes:
        if n.pop("_jprooms", None):
            n.pop("abroad", None) if norm(n.get("name") or "") not in name_list("jp_abroad.txt") else None
        n.pop("jp_row", None)
    # 印: aa = アーティスト's アーティスト（3組以上に影響を与え、知名度＝言語版の数が 50 以下で、
    #          影響を与えた数が言語版の数の 1 割以上。有名なわりに挙げられる数が少ない人は外す）
    #     gem = 掘り出し（言語版の数が 15 未満の、まだあまり知られていない人）
    infl_out = {}
    for e in edges:
        if e["type"] == "influence":
            infl_out[e["s"]] = infl_out.get(e["s"], 0) + 1
    aa = gem = 0
    for n in nodes:
        pop = n.get("pop")
        if pop is None:  # 知名度が分からない人（外部調査だけで出てきた人など）には印を付けない
            continue
        out = infl_out.get(n["id"], 0)
        if out >= 3 and pop <= 50 and out * 10 >= pop:
            n["aa"] = 1
            aa += 1
        if pop < 15:
            n["gem"] = 1
            gem += 1
    log(f"アーティスト's アーティスト: {aa} / 掘り出し: {gem}")
    counts = {r: 0 for r in ROOM_ORDER}
    for n in nodes:
        for r in n["rooms"]:
            counts[r] += 1
    rooms = [{"id": rid, "name": name, "count": counts[rid]} for rid, name, _ in CLASSROOMS]
    return nodes, edges, rooms


# ---------------------------------------------------------------- 音楽室の名手（指示書 010）
INSTRUMENTS = ["guitar", "bass", "drums", "keys", "vocal", "wind"]
# Wikidata の楽器（P1303）の英語名に、この言葉が入っていれば、その楽器とみなす（食い違いの一覧に使う）
INST_WORDS = {
    "guitar": ["guitar"],
    "bass": ["bass guitar", "double bass", "electric bass", "bass"],
    "drums": ["drum", "percussion", "timbales", "conga"],
    "keys": ["piano", "keyboard", "organ", "synthesizer", "harpsichord", "clavinet"],
    "vocal": ["voice", "vocals", "singing"],
    "wind": ["saxophone", "trumpet", "trombone", "clarinet", "flute", "harmonica", "cornet", "horn", "flugelhorn", "oboe", "bassoon"],
}


def load_player_rows():
    """data/canon_players.csv の行（楽器が決まりの言葉のものだけ）。qid 欄は、名前では見つからない人や、
    同じ名前の別人がいる人のために書く（指示書 037）"""
    p = ROOT / "data" / "canon_players.csv"
    out = []
    if not p.exists():
        return out
    with p.open(encoding="utf-8") as f:
        for r in csv.DictReader(f):
            name, inst = (r.get("artist") or "").strip(), (r.get("instrument") or "").strip()
            if name and inst in INSTRUMENTS:
                out.append({"name": name, "inst": inst, "qid": (r.get("qid") or "").strip()})
    return out


def guitar_skip() -> set:
    """自動で足すギタリストから外す人の QID（data/guitar_skip.csv。ベース奏者や歌手が本業の人）。学校にはそのまま残る"""
    p = ROOT / "data" / "guitar_skip.csv"
    if not p.exists():
        return set()
    with p.open(encoding="utf-8") as f:
        return {(r.get("qid") or "").strip() for r in csv.DictReader(f)} - {""}


def player_only_ids() -> set:
    """音楽室のためだけに増えた人の node id（collect.py が music_only の印を付ける）"""
    arts = load("wikidata.json", {}).get("artists", {})
    return {d.get("mb") or q for q, d in arts.items() if d.get("music_only")}


def node_qid(n):
    return n.get("qid") or (n.get("music") or {}).get("qid")


def match_players(nodes, rows):
    """名手の行を黒板の人に結び付ける。qid 欄がある行は、その QID の人に。QID のある人で見つからなければ、
    QID のない人（MusicBrainz のメンバー関係だけで出てきた人）を名前で探す。qid 欄が空の行は名前（英語・日本語）で探す。
    返り値: 行の番号 → 結び付いた人の一覧"""
    by_qid, by_name = {}, {}
    for n in nodes:
        if node_qid(n):
            by_qid.setdefault(node_qid(n), []).append(n)
        for key in {norm(n.get("name") or ""), norm(n.get("ja") or "")}:
            if key:
                by_name.setdefault(key, []).append(n)
    hit = {}
    for i, r in enumerate(rows):
        if r["qid"]:
            got = by_qid.get(r["qid"]) or [n for n in by_name.get(norm(r["name"]), []) if not node_qid(n)]
        else:
            got = by_name.get(norm(r["name"]), [])
        if got:
            hit[i] = got
    return hit


def player_reason(r, arts, exclude):
    """黒板にいない名手の理由（data/players_check.md に書く）"""
    if r["qid"]:
        d = arts.get(r["qid"])
        if not d:
            return f"qid 欄の {r['qid']} が、集めたデータにない（Wikidata に MusicBrainz の ID がないか、まだ集めていない）"
    else:
        key = norm(r["name"])
        ds = [d for d in arts.values() if key in (norm(d.get("en") or ""), norm(d.get("ja") or ""))]
        if not ds:
            return ("Wikidata で、この名前（英語・日本語）と MusicBrainz の ID を両方持つ人が見つからない"
                    "（名前の書き方が違うか、MusicBrainz の ID がない）。qid 欄に QID を書くと、その番号で探す")
        d = ds[0]
    if excluded(d, d.get("qid") or "", exclude):
        return "data/exclude.txt で外している"
    if not d.get("mb"):
        return "Wikidata に MusicBrainz の ID がない"
    return "集めたデータにはいるが、黒板のデータを作る途中で外れた（scripts/build.py の finish を確かめる）"


def mark_players(nodes):
    """名手に inst（楽器）を付け、音楽室に出ない人（理由つき）と、年が分からず年表に置けない人、
    Wikidata の楽器と食い違う人を data/players_check.md に書く"""
    rows = load_player_rows()
    if not rows:
        return
    hit = match_players(nodes, rows)
    for i, got in hit.items():
        for n in got:
            n["inst"] = sorted(set(n.get("inst") or []) | {rows[i]["inst"]}, key=INSTRUMENTS.index)
    inst = load("instruments.json", {}).get("instruments", {})
    arts = load("wikidata.json", {}).get("artists", {})
    # 一覧の人とは別に、Wikidata から自動で足した名手（collect.py の auto_inst）。一覧にいない人には inst_auto の印を付ける
    auto, skip = 0, guitar_skip()
    for n in nodes:
        if node_qid(n) in skip:
            continue
        more = set((arts.get(node_qid(n) or "") or {}).get("auto_inst") or []) - set(n.get("inst") or [])
        if more:
            if not n.get("inst"):
                n["inst_auto"] = 1
            n["inst"] = sorted(set(n.get("inst") or []) | more, key=INSTRUMENTS.index)
            auto += 1
    exclude = load_exclude()
    lines = ["# 音楽室の名手の点検（scripts/build.py が作る）", "",
             "data/canon_players.csv の名手のうち、音楽室に出ない人（理由つき）、年が分からず年表に置けない人、"
             "Wikidata の楽器（P1303）と食い違う人。", ""]
    counts = {i: sum(1 for n in nodes if i in (n.get("inst") or [])) for i in INSTRUMENTS}
    # 人ごと（同じ名前の行は1人）に数える。音楽室の年表に置けるのは、年（since）がある人
    people = {}
    for i, r in enumerate(rows):
        people.setdefault(r["qid"] or norm(r["name"]), []).append(i)
    since = lambda n: n.get("since") or (n.get("music") or {}).get("since")
    shown, no_year, missing = 0, [], []
    for key, idx in people.items():
        got = [n for i in idx for n in hit.get(i, [])]
        r = rows[idx[0]]
        if not got:
            missing.append(f"- {r['name']}: {player_reason(r, arts, exclude)}")
        elif any(since(n) for n in got):
            shown += 1
        elif not any(node_qid(n) for n in got):
            no_year.append(f"- {r['name']}: Wikidata で見つからず、MusicBrainz のバンドのメンバーとしてだけ出ているので、年が分からない。"
                           "qid 欄に QID を書くと、その番号で探す")
        else:
            no_year.append(f"- {r['name']}: 生年・活動開始年・結成年・最初のリリースの年が、どれも分からない")
    lines.append(f"- 音楽室の年表に出る名手: {shown} / {len(people)}人")
    lines.append(f"- Wikidata から自動で足した名手（説明がギタリストの人）: {auto}人。外したい人は data/guitar_skip.csv に書く（学校には残る）")
    lines.append("- 楽器ごとの人数: " + "、".join(f"{i} {c}" for i, c in counts.items()))
    lines += ["", f"## 音楽室に出ない人（{len(missing)}人）", "", *(sorted(missing) or ["- （いない）"])]
    lines += ["", f"## 音楽室にいるが、年が分からず年表に置けない人（{len(no_year)}人）", "", *(sorted(no_year) or ["- （いない）"])]
    diff = []
    for n in nodes:
        got = inst.get(node_qid(n) or "")
        if not n.get("inst") or not got:
            continue
        for i in n["inst"]:
            if not any(w in g.lower() for g in got for w in INST_WORDS[i]):
                diff.append(f"- {n['name']}: 名手の一覧では {i}、Wikidata の楽器は {'、'.join(got)}")
    lines += ["", f"## Wikidata の楽器と食い違う人（{len(diff)}人）", "",
              *(diff or ["- （Wikidata の楽器がまだ集まっていないか、食い違いはない）"])]
    (ROOT / "data" / "players_check.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    log(f"音楽室の名手: 年表に出る {shown} / {len(people)}人、" + "、".join(f"{i} {c}" for i, c in counts.items()) +
        f"（いない人 {len(missing)}、年が分からない人 {len(no_year)}）")


# ---------------------------------------------------------------- graph.json を小さくする（指示書 004）
# 形 2: つながりを [元の人の番号, 先の人の番号, 種類の番号, 重さ, [出典の番号], 向き, ほかの欄] の並びにする。
#   番号は nodes の並びの位置、種類は edge_types の位置、出典は srcs（[label, url] の一覧）の位置。
#   ほかの欄（notes、music_only など）があるときだけ 7つめに入れる。docs/app.js の expandGraph が元の形に戻す
EDGE_TYPES = ["influence", "similar", "member", "other"]
EDGE_BASE = {"s", "t", "type", "w", "src", "dir"}


# 音楽室だけで使う欄（学校ではバンドのメンバーとしてだけ出ている名手の、年など。指示書 037。docs/app.js の musicData が重ねる）
MUSIC_FIELDS = ["since", "since_by", "year", "qid", "ja", "wiki", "albums", "pop", "area"]


def compact_edges(nodes, edges):
    idx = {n["id"]: i for i, n in enumerate(nodes)}
    types = list(EDGE_TYPES)
    srcs, sidx, rows = [], {}, []
    for e in edges:
        if e["type"] not in types:
            types.append(e["type"])
        ss = []
        for x in e.get("src", []):
            key = (x.get("label"), x.get("url"))
            if key not in sidx:
                sidx[key] = len(srcs)
                srcs.append([key[0], key[1]])
            ss.append(sidx[key])
        row = [idx[e["s"]], idx[e["t"]], types.index(e["type"]), e["w"], ss, 1 if e.get("dir") else 0]
        extra = {k: v for k, v in e.items() if k not in EDGE_BASE}
        if extra:
            row.append(extra)
        rows.append(row)
    return {"format": 2, "edge_types": types, "srcs": srcs, "edges": rows}


def expand_edges(g):
    """形 2 の graph.json のつながりを、元の形（{s, t, type, w, src, dir, ...}）に戻す（確かめる用）"""
    if g.get("format") != 2:
        return g["edges"]
    ids = [n["id"] for n in g["nodes"]]
    out = []
    for row in g["edges"]:
        e = {"s": ids[row[0]], "t": ids[row[1]], "type": g["edge_types"][row[2]], "w": row[3],
             "src": [{"label": g["srcs"][i][0], "url": g["srcs"][i][1]} for i in row[4]]}
        if row[5]:
            e["dir"] = 1
        if len(row) > 6:
            e.update(row[6])
        out.append(e)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="CSV の確認だけする")
    args = ap.parse_args()

    rows, errors = read_external()
    for f, line, msg in errors:
        print(f"::error file=data/external/{f},line={line}::{msg}" if args.check else f"[CSV] {f}:{line} {msg}")
    if args.check:
        print(f"{len(rows)} 行 OK, {len(errors)} 件のエラー")
        sys.exit(1 if errors else 0)

    # 世界と日本の学校（音楽室のためだけに集めた名手は、集める前と同じ扱い）
    only = player_only_ids()
    names = NameGuard.load()  # 前の回の名前を使うので、graph.json を書き直す前に読む（指示書 026）
    g = Graph()
    add_wikidata(g, school=True, names=names)
    add_listenbrainz(g, skip=only)
    add_musicbrainz(g, skip=only)
    add_external(g, rows)
    nodes, edges, rooms = finish(g)
    # 音楽室（指示書 010）: 名手も入れて作り直し、増えた人と線にだけ music_only の印を付けて足す。
    # 学校の人と線は、上で作ったものをそのまま使う（人数・つながり・並びを変えない）
    if only or any(d.get("player_only") for d in load("wikidata.json", {}).get("artists", {}).values()):
        g2 = Graph()
        add_wikidata(g2, school=False, names=names)
        add_listenbrainz(g2)
        add_musicbrainz(g2)
        add_external(g2, rows)
        players = {d.get("mb") or q for q, d in load("wikidata.json", {}).get("artists", {}).items() if d.get("player")}
        nodes2, edges2, _ = finish(g2, keep=players)
        have = {n["id"] for n in nodes}
        # 学校にもいる名手のうち、学校ではバンドのメンバーとしてだけ出ていて年が分からない人には、
        # 音楽室の年表に置くための年などを music に入れる。学校で使う欄は変えない（指示書 037）
        by2 = {n["id"]: n for n in nodes2}
        for n in nodes:
            m = by2.get(n["id"])
            if not m or n["id"] not in players:
                continue
            if not n.get("alt") and m.get("alt"):
                n["alt"] = m["alt"]
            if not n.get("since") and m.get("since"):
                n["music"] = {k: m[k] for k in MUSIC_FIELDS if m.get(k) not in (None, "", []) and k not in n}
        extra = [dict(n, music_only=1) for n in nodes2 if n["id"] not in have]
        ids = have | {n["id"] for n in extra}
        known = {(e["s"], e["t"], e["type"]) for e in edges}
        more = [dict(e, music_only=1) for e in edges2
                if (e["s"], e["t"], e["type"]) not in known and e["s"] in ids and e["t"] in ids]
        log(f"音楽室だけの人: {len(extra)}、線: {len(more)}")
        nodes += extra
        edges += more
    mark_players(nodes)
    names.write()
    nodes.sort(key=lambda n: (-(n.get("pop") or 0), -n["deg"], n["name"]))
    raw_dates = {k: load(f"{k}.json", {}).get("fetched") for k in ("wikidata", "listenbrainz", "musicbrainz")}
    out = {
        "generated": time.strftime("%Y-%m-%d"),
        "sources": {k: v for k, v in raw_dates.items() if v},
        "rooms": rooms,
        # mbid は id と同じなら書かない（読む側は ids.restore_mbid と docs/app.js の expandGraph で戻す）
        "nodes": [{k: v for k, v in n.items() if k != "mbid" or v != n["id"]} for n in nodes],
        **compact_edges(nodes, edges),
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    # 黒板の最初の表示に使わない項目は graph_more.json へ（指示書 077。読む側は ids.read_graph と docs/app.js の loadMore で足す）
    more, more_path = ids_split_more(out), OUT.with_name("graph_more.json")
    more_path.write_text(json.dumps(more, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    log(f"=> {more_path.name}: {more_path.stat().st_size // 1024} KB")
    log(f"=> {OUT.relative_to(ROOT)}: {len(nodes)} artists, {len(edges)} edges "
        f"({OUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
