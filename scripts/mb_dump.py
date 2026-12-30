#!/usr/bin/env python3
"""MusicBrainz の配布データ（mbdump.tar.bz2 から取り出した表）から、黒板の人の最初のリリース年を計算する（指示書 067）。

1人ずつ問い合わせると断られ続けるので、配布データを月に1回だけ読み、全員の年を一度に決める。
年の決め方は 066 と同じ: 公式の盤、種類はアルバム・シングル・EP、編集盤・ライブ・デモなどは除く、
日付が年だけの盤はその年、日付のない盤は数えない。盤はその人の名義（共演の名義も含む）のもの。

    python scripts/mb_dump.py /mnt/mb   # /mnt/mb/mbdump/<表> と SCHEMA_SEQUENCE、TIMESTAMP があるところ

結果: data/raw/mb_dump_first.json（人の MBID → 年と、その年の盤の題）。配布データそのものは置かない。
表の列の数が、確かめた版（SCHEMA_SEQUENCE）と合わないときは、間違った年を書かずに失敗で終える。
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = RAW / "mb_dump_first.json"
NEWS_OUT = RAW / "mb_dump_releases.json"  # 校内News の新譜（news_auto.py が読む）
NAMES_OUT = RAW / "mb_names.json"  # MusicBrainz の名前（build.py が読む。前は collect.py が問い合わせて書いていた）

# 列の並びは公式のスキーマ（musicbrainz-server の admin/sql/CreateTables.sql）で確かめた版だけを読む
SCHEMAS = {"31"}  # 2026-12-26 の配布で確かめた版
COLUMNS = {
    "artist": 19,
    "artist_gid_redirect": 3,
    "artist_credit_name": 5,
    "release": 14,
    "release_country": 5,
    "release_unknown_country": 4,
    "release_group": 8,
    "release_group_secondary_type_join": 3,
    "release_status": 6,
    "release_group_primary_type": 6,
    "release_group_secondary_type": 6,
}
TYPES = ("Album", "Single", "EP")
SKIP_SECONDARY = ("Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword",
                  "Audiobook", "Audio drama", "Demo")  # collect.py の MB_SKIP_SECONDARY と同じ
FLOOR = 1900  # これより前の日付は、盤の日付として信じない（066 と同じ）
# 校内News の新譜の決まり（news_auto.py と同じ）: アルバムと EP、名義の最初が黒板の人、公式の盤の最初の日付が日まである
NEWS_TYPES = ("Album", "EP")
NEWS_SKIP = SKIP_SECONDARY + ("Soundtrack", "Field recording")
NEWS_BACK = 60  # 配布の日から何日前までの新譜を残すか（紙面は30日。週1回の配布の遅れを見込む）


N = "\\N"  # COPY 形式の空


class SchemaError(Exception):
    """配布データの版や列が、確かめたものと合わない"""


def log(*a):
    print(*a, flush=True)


def rows(base: Path, table: str):
    """COPY 形式（タブ区切り、\\N が空）の表を1行ずつ。列の数が合わない行が1つでもあれば失敗で終える"""
    n = COLUMNS[table]
    with open(base / "mbdump" / table, encoding="utf-8", errors="replace") as f:
        for i, line in enumerate(f):
            c = line.rstrip("\n").split("\t")
            if len(c) != n:
                raise SchemaError(f"{table} の {i + 1} 行目の列が {len(c)}（{n} のはず）")
            yield c


def wanted_people(root: Path = ROOT) -> dict:
    """配布データで年を決める人: Wikidata で集めた人のうち MBID のある人。1900年より前に生まれた人は
    レコード以前の人なので除く（collect.py と同じ。作曲家の再発盤の年を活動の年にしないため）"""
    wd = json.loads((root / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    return {d["mb"]: d for d in wd.values() if d.get("mb") and not (d.get("birth") and d["birth"] < 1900)}


def compute(base: Path, mbids: set) -> dict:
    schema = (base / "SCHEMA_SEQUENCE").read_text().strip() if (base / "SCHEMA_SEQUENCE").exists() else ""
    if schema not in SCHEMAS:
        raise SchemaError(f"配布データの版 {schema!r} は確かめていない（{sorted(SCHEMAS)} だけ読む）")
    stamp = (base / "TIMESTAMP").read_text().strip() if (base / "TIMESTAMP").exists() else ""
    t0 = time.time()
    # 人: MBID → 中の番号。統合されて ID が変わった人は、古い MBID から今の番号へ
    aid = {}
    for c in rows(base, "artist"):
        if c[1] in mbids:
            aid[c[0]] = c[1]
    found = set(aid.values())
    moved = 0
    for c in rows(base, "artist_gid_redirect"):
        if c[0] in mbids and c[0] not in found:
            aid.setdefault(c[1], c[0])  # 今の番号の人を、黒板の古い MBID の人として数える
            moved += 1
    log(f"  人: {len(mbids)} 人のうち {len(set(aid.values()))} 人が配布データにいる（統合で ID が変わった人 {moved}）")
    # 名義: 名義の番号 → その名義に入っている黒板の人
    credit: dict[str, set] = {}
    for c in rows(base, "artist_credit_name"):
        if c[2] in aid:
            credit.setdefault(c[0], set()).add(aid[c[2]])
    official = {c[0] for c in rows(base, "release_status") if c[1] == "Official"}
    ptypes = {c[0] for c in rows(base, "release_group_primary_type") if c[1] in TYPES}
    skip = {c[0] for c in rows(base, "release_group_secondary_type") if c[1] in SKIP_SECONDARY}
    if not official or len(ptypes) != len(TYPES):
        raise SchemaError("盤の状態か種類の名前が見つからない（表の中身が変わった）")
    bad_rg = {c[0] for c in rows(base, "release_group_secondary_type_join") if c[1] in skip}
    ok_rg = {c[0] for c in rows(base, "release_group") if c[4] in ptypes and c[0] not in bad_rg}
    rel: dict[str, tuple] = {}  # 盤の番号 → (名義, 題)
    for c in rows(base, "release"):
        if c[5] in official and c[4] in ok_rg and c[3] in credit:
            rel[c[0]] = (c[3], c[2])
    log(f"  公式なアルバム・シングル・EP の盤（黒板の人の名義）: {len(rel)} 枚")
    year: dict[str, int] = {}
    for table, col in (("release_country", 2), ("release_unknown_country", 1)):
        for c in rows(base, table):
            if c[0] in rel and c[col] != "\\N":
                y = int(c[col])
                if y >= FLOOR and (c[0] not in year or y < year[c[0]]):
                    year[c[0]] = y
    best: dict[str, list] = {}
    for r, y in year.items():
        ac, title = rel[r]
        for mb in credit[ac]:
            if mb not in best or y < best[mb][0] or (y == best[mb][0] and title < best[mb][1]):
                best[mb] = [y, title]
    log(f"  年が決まった人: {len(best)} 人（{time.time() - t0:.0f} 秒）")
    return {"dump": stamp, "schema": schema, "computed": time.strftime("%Y-%m-%d"),
            "years": {k: {"y": v[0], "title": v[1]} for k, v in sorted(best.items())},
            "none": sorted(m for m in set(aid.values()) if m not in best)}


def new_releases(base: Path, mbids: set, back: int = NEWS_BACK, classical: set = frozenset()) -> dict:
    """校内News の新譜: 黒板の人が名義の最初にいる公式のアルバム・EP のうち、最初の日付（日まで分かるもの）が
    配布の日の back 日前より新しいもの。発売日が先のものも入れておき、紙面には発売日が来たものだけを出す（news_auto.py）"""
    import datetime as dt
    stamp = (base / "TIMESTAMP").read_text().strip() if (base / "TIMESTAMP").exists() else ""
    since = (dt.date.fromisoformat(stamp[:10]) - dt.timedelta(days=back)).isoformat() if stamp else "1900-01-01"
    aid, gone = {}, set()
    for c in rows(base, "artist"):
        if c[1] in mbids:
            aid[c[0]] = c[1]
            if c[7] != N or c[16] == "t":  # 終わりの年（人なら没年）がある
                gone.add(c[0])
    found = set(aid.values())
    for c in rows(base, "artist_gid_redirect"):
        if c[0] in mbids and c[0] not in found:
            aid.setdefault(c[1], c[0])
    # クラシックの教室の人で亡くなっている人（作曲家）は除く。名義の最初に作曲家が来るので、新しい録音が
    # その人の新譜になってしまう（回答2）。ほかの教室の人の、亡くなったあとの未発表作は今までどおり出す
    skip_lead = {i for i in gone if aid[i] in classical}
    lead = {c[0]: aid[c[2]] for c in rows(base, "artist_credit_name")
            if c[1] == "0" and c[2] in aid and c[2] not in skip_lead}
    official = {c[0] for c in rows(base, "release_status") if c[1] == "Official"}
    ptypes = {c[0]: c[1] for c in rows(base, "release_group_primary_type") if c[1] in NEWS_TYPES}
    skip = {c[0] for c in rows(base, "release_group_secondary_type") if c[1] in NEWS_SKIP}
    if not official or len(ptypes) != len(NEWS_TYPES):
        raise SchemaError("盤の状態か種類の名前が見つからない（表の中身が変わった）")
    bad = {c[0] for c in rows(base, "release_group_secondary_type_join") if c[1] in skip}
    rg = {c[0]: (c[1], c[2], ptypes[c[4]], lead[c[3]]) for c in rows(base, "release_group")
          if c[4] in ptypes and c[0] not in bad and c[3] in lead}
    rel = {c[0]: c[4] for c in rows(base, "release") if c[5] in official and c[4] in rg}
    first: dict[str, str] = {}  # まとまり → 公式の盤のいちばん古い日付（年・月・日がそろうものだけ比べる）
    partial: dict[str, str] = {}  # 日まで分からない盤のいちばん古い日付（それより新しい日付の盤しかないまとまりは、新譜にしない）
    for table, col in (("release_country", 2), ("release_unknown_country", 1)):
        for c in rows(base, table):
            g = rel.get(c[0])
            if not g or c[col] == N:
                continue
            y, m, d = c[col], c[col + 1], c[col + 2]
            if m != N and d != N:
                date = f"{int(y):04d}-{int(m):02d}-{int(d):02d}"
                if g not in first or date < first[g]:
                    first[g] = date
            else:
                mm = "00" if m == N else f"{int(m):02d}"
                date = f"{int(y):04d}-{mm}-00"
                if g not in partial or date < partial[g]:
                    partial[g] = date
    groups = []
    for g, date in first.items():
        if date < since or (g in partial and partial[g] < date[:8] + "00"):
            continue
        gid, title, typ, mb = rg[g]
        groups.append({"id": gid, "title": title, "type": typ, "date": date, "artist": mb})
    groups.sort(key=lambda x: (x["date"], x["id"]))
    log(f"  校内News の新譜: {len(groups)} 枚（{since} から）")
    return {"dump": stamp, "since": since, "groups": groups}


def news_people(root: Path = ROOT) -> tuple[set, set]:
    """新譜を探す人（黒板にいる人の MBID。news_auto.py が見る人と同じ）と、そのうち教室の先頭がクラシックの人。
    1900年より前に生まれた人は除く（クラシックの盤は作曲家が名義の最初に来るので、ベートーヴェンの新しい録音が
    「ベートーヴェンの新譜」になってしまう）"""
    g = root / "docs" / "data" / "graph.json"
    from ids import restore_mbid
    nodes = restore_mbid(json.loads(g.read_text(encoding="utf-8"))).get("nodes", []) if g.exists() else []
    wd = json.loads((root / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    old = {d["mb"] for d in wd.values() if d.get("mb") and d.get("birth") and d["birth"] < 1900}
    people = {n["mbid"] for n in nodes if n.get("mbid") and n["mbid"] not in old}
    classical = {n["mbid"] for n in nodes if n.get("mbid") in people and (n.get("rooms") or [""])[0] == "classical"}
    return people, classical


def names(base: Path, mbids: set, old: dict | None = None) -> dict:
    """MusicBrainz の名前（collect.py の mb_names.json と同じ形: MBID → 名前）。build.py が Wikidata の名前と比べる。
    統合で ID が変わった人は、古い MBID に今の名前を付ける。配布データにいない人は、前の名前を残す"""
    out = dict(old or {})
    for c in rows(base, "artist"):
        if c[1] in mbids:
            out[c[1]] = c[2]
    # 古い MBID → 今の番号 → 名前（今の番号の人は、上で黒板の MBID として見ていないので、もう一度読む）
    want = {c[0]: c[1] for c in rows(base, "artist_gid_redirect") if c[0] in mbids and c[0] not in out}
    if want:
        ids = set(want.values())
        idname = {c[0]: c[2] for c in rows(base, "artist") if c[0] in ids}
        for old_mb, new_id in want.items():
            if new_id in idname:
                out[old_mb] = idname[new_id]
    return out


def report(out: dict, root: Path = ROOT):
    """記録に出す: 前の年と変わる人の数、10年以上変わる人の一覧、正解データとの一致（前と後）"""
    import csv
    raw = root / "data" / "raw"
    first = json.loads((raw / "mb_releases.json").read_text(encoding="utf-8")).get("first", {}) \
        if (raw / "mb_releases.json").exists() else {}
    wd = json.loads((raw / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    name = {d["mb"]: d.get("en") or d.get("ja") or d["mb"] for d in wd.values() if d.get("mb")}
    years = {k: v["y"] for k, v in out["years"].items()}
    new = dict(first, **years)
    changed = [(m, first[m], y) for m, y in years.items() if first.get(m) and first[m] != y]
    big = sorted((c for c in changed if abs(c[1] - c[2]) >= 10), key=lambda c: -abs(c[1] - c[2]))
    log(f"  前の年がある人 {sum(1 for m in years if first.get(m))} 人のうち、年が変わる人 {len(changed)} 人"
        f"（早くなる {sum(1 for c in changed if c[2] < c[1])}、遅くなる {sum(1 for c in changed if c[2] > c[1])}）。"
        f"前の年がなかった人 {sum(1 for m in years if not first.get(m))} 人")
    log(f"  10年以上変わる人: {len(big)} 人")
    for m, a, b in big:
        log(f"    {name.get(m, m)}: {a} → {b}（{out['years'][m]['title']}）")
    truth = root / "tests" / "data" / "first_release_truth.csv"
    if truth.exists():
        with truth.open(encoding="utf-8-sig", newline="") as f:
            t = [r for r in csv.DictReader(f) if (r.get("year") or "").strip().isdigit() and (r.get("mbid") or "").strip()]
        ok = lambda m: sum(1 for r in t if m.get(r["mbid"].strip()) == int(r["year"]))
        log(f"  正解データ（MBID のある {len(t)} 人）と同じ年: 前 {ok(first)} 人 → 配布データ {ok(new)} 人")
        for r in t:
            m, y = r["mbid"].strip(), int(r["year"])
            if new.get(m) != y:
                why = "配布データに年がない" if m not in years else f"配布データ {years[m]}（{out['years'][m]['title']}）"
                log(f"    合わない: {r['artist']} 正解 {y}、{why}、前 {first.get(m)}")


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    if not argv:
        print(__doc__)
        return 2
    base = Path(argv[0])
    try:
        out = compute(base, set(wanted_people()))
    except SchemaError as e:
        log(f"配布データを読めなかった（前の結果をそのまま使う）: {e}")
        return 1
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    log(f"=> {OUT.relative_to(ROOT)}: {len(out['years'])} 人（配布 {out['dump']}、版 {out['schema']}）")
    report(out)
    try:
        people, classical = news_people()
        news = new_releases(base, people, classical=classical)
    except SchemaError as e:
        log(f"新譜を作れなかった（前のファイルをそのまま使う）: {e}")
        return 1
    NEWS_OUT.write_text(json.dumps(news, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    log(f"=> {NEWS_OUT.relative_to(ROOT)}: {len(news['groups'])} 枚（教室の先頭がクラシックの {len(classical)} 人のうち、亡くなった人の分は除いた）")
    # 名前（回答2）。毎日・毎週の問い合わせは断られて 120 / 3,724人で打ち切られていた
    wd = json.loads((RAW / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    want = {d["mb"] for d in wd.values() if d.get("mb")}
    prev = json.loads(NAMES_OUT.read_text(encoding="utf-8")).get("names", {}) if NAMES_OUT.exists() else {}
    got = names(base, want, prev)
    NAMES_OUT.write_text(json.dumps({"fetched": time.strftime("%Y-%m-%d"), "dump": out["dump"], "names": got},
                                    ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    log(f"=> {NAMES_OUT.relative_to(ROOT)}: {sum(1 for m in want if m in got)} / {len(want)} 人の名前")
    return 0


if __name__ == "__main__":
    sys.exit(main())
