#!/usr/bin/env python3
"""顔の絵の場所が、更新のたびに動かないかを確かめる（指示書 132）。ネットにはつながない。

作業用の場所に今のデータを写し、毎日の更新をまねて scripts/thumbs.py --offline を何回か動かす。
  - 最初に、まねのために何人か（写真のある人）の写真を外しておく（その人たちは「あとから来る人」）
  - 更新ごとに、あとから来る人を 20 人足し、今いる人を 3 人外し、人気の数字を少し動かす（毎日の更新で起きること）
  - 毎回、変わった絵の枚数・場所が動いた人の数・前の回の絵が残っているか・顔が正しい人のものか（50人）を数える
  - 同じデータでもう1回作って、絵を1枚も書き直さないことも見る

  python3 scripts/thumbs_check.py                      # 今の scripts/thumbs.py を確かめる（だめなら 1 で終わる）
  python3 scripts/thumbs_check.py --script OLD.py --no-fail  # 前の形と比べる（数えるだけ）
Pillow が必要: pip install pillow
"""
from __future__ import annotations

import argparse
import hashlib
import json
import random
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageStat

ROOT = Path(__file__).resolve().parent.parent
ADD, DROP, STEPS, POOL = 20, 3, 6, 140


def sha(p: Path) -> str:
    return hashlib.sha1(p.read_bytes()).hexdigest()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--script", default=str(ROOT / "scripts" / "thumbs.py"))
    ap.add_argument("--no-fail", action="store_true")
    ap.add_argument("--seed", type=int, default=132)
    ap.add_argument("--out", default="")
    a = ap.parse_args()
    rnd = random.Random(a.seed)
    tmp = Path(tempfile.mkdtemp(prefix="thumbs-check-"))
    try:
        shutil.copytree(ROOT / "scripts", tmp / "scripts")
        shutil.copy(a.script, tmp / "scripts" / "thumbs.py")
        (tmp / "data" / "raw").mkdir(parents=True)
        (tmp / "data" / "external").mkdir(parents=True)
        (tmp / "data" / "thumbs").symlink_to(ROOT / "data" / "thumbs")
        if (ROOT / "data" / "external" / "photos").exists():
            (tmp / "data" / "external" / "photos").symlink_to(ROOT / "data" / "external" / "photos")
        (tmp / "docs" / "data").mkdir(parents=True)
        for f in ["graph.json", "graph_more.json", "teachers.json", "faces.json"]:
            if (ROOT / "docs" / "data" / f).exists():
                shutil.copy(ROOT / "docs" / "data" / f, tmp / "docs" / "data" / f)
        shutil.copytree(ROOT / "docs" / "img", tmp / "docs" / "img", ignore=shutil.ignore_patterns("*.png", "*.svg", "*.webp"))
        wd_all = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8"))
        graph0 = json.loads((ROOT / "docs" / "data" / "graph.json").read_text(encoding="utf-8"))
        nodes = graph0["nodes"]
        with_photo = [n for n in nodes if n.get("qid") and (wd_all.get("artists", {}).get(n["qid"]) or {}).get("image")
                      and (ROOT / "data" / "thumbs" / f"{n['qid']}.jpg").exists()]
        pool = rnd.sample(with_photo, POOL)  # あとから来る人
        later = [n["qid"] for n in pool]
        gone: set[str] = set(later)
        pops = {n["id"]: n.get("pop") or 0 for n in nodes}

        def run(step):
            wd = json.loads(json.dumps(wd_all))
            for q in gone:
                if q in wd.get("artists", {}):
                    wd["artists"][q] = {k: v for k, v in wd["artists"][q].items() if k != "image"}
            (tmp / "data" / "raw" / "wikidata.json").write_text(json.dumps(wd, ensure_ascii=False), encoding="utf-8")
            g = json.loads(json.dumps(graph0))
            r2 = random.Random(a.seed * 100 + step)
            for n in g["nodes"]:
                n["pop"] = pops[n["id"]] * (1 + r2.uniform(-0.2, 0.2)) if pops[n["id"]] else n.get("pop")
            (tmp / "docs" / "data" / "graph.json").write_text(json.dumps(g, ensure_ascii=False), encoding="utf-8")
            p = subprocess.run([sys.executable, str(tmp / "scripts" / "thumbs.py"), "--offline"], cwd=tmp, capture_output=True, text=True)
            if p.returncode:
                print(p.stderr)
                raise SystemExit("thumbs.py が止まった")
            fj = json.loads((tmp / "docs" / "data" / "faces.json").read_text(encoding="utf-8"))
            files = {f.name: sha(f) for f in (tmp / "docs" / "img").glob("*.jpg") if f.name.startswith(("faces-", "room-"))}
            return fj, files

        def sheet_files(fj, files):
            """絵の番号 → (ファイル名, 中身)。前の形（names なし）は faces-<n>.jpg"""
            names = fj.get("names") or {**{str(i): f"faces-{i}.jpg" for i in range(fj["sheets"])},
                                         **{f"r:{k.replace('|', '-')}": f"room-{k.replace('|', '-')}.jpg" for k in fj["rooms"]}}
            return {k: (v, files.get(v)) for k, v in names.items()}

        def face_ok(fj, nid):
            s, i = fj["faces"][nid]
            name = (fj.get("names") or {}).get(str(s), f"faces-{s}.jpg")
            T, C = fj["tile"], fj["cols"]
            im = Image.open(tmp / "docs" / "img" / name).convert("RGB").crop(((i % C) * T, (i // C) * T, (i % C + 1) * T, (i // C + 1) * T))
            q = next(n for n in nodes if n["id"] == nid).get("qid")
            ref = Image.open(ROOT / "data" / "thumbs" / f"{q}.jpg").convert("RGB")
            return sum(ImageStat.Stat(ImageChops.difference(im, ref)).mean) / 3

        # 準備: あとから来る人を外した形で2回（1回目は前の faces.json からの引き継ぎ）
        run(0)
        prev, pfiles = run(0)
        report = []
        bad = []
        for step in range(1, STEPS + 1):
            add = later[:ADD]
            later = later[ADD:]
            gone -= set(add)
            here = [n for n in with_photo if n["qid"] not in gone and n["id"] in prev["faces"]]
            drop = [n["qid"] for n in rnd.sample(here, DROP)]
            gone |= set(drop)
            fj, files = run(step)
            a_, b_ = sheet_files(prev, pfiles), sheet_files(fj, files)
            big = [k for k in b_ if not k.startswith("r:")]
            changed = [k for k in big if a_.get(k, (None, None))[1] != b_[k][1]]
            rooms_changed = [k for k in b_ if k.startswith("r:") and a_.get(k, (None, None))[1] != b_[k][1]]
            stay = [nid for nid in fj["faces"] if nid in prev["faces"]]
            moved = [nid for nid in stay if fj["faces"][nid] != prev["faces"][nid]]
            # 前の回の画面を開いたままの人: 前の faces.json が指す絵が、前と同じ中身で残っているか
            kept = all((tmp / "docs" / "img" / v).exists() and sha(tmp / "docs" / "img" / v) == h for v, h in a_.values() if h) if prev.get("names") else None
            sample = rnd.sample(sorted(fj["faces"]), 50)
            qs = {n["id"] for n in with_photo}
            diffs = [face_ok(fj, nid) for nid in sample if nid in qs]
            wrong = [d for d in diffs if d > 12]
            # 読み直す量: 前の形は faces.json が変わると全部の絵の版番号が変わる。新しい形は名前（中身）が変わった絵だけ
            size = lambda names: sum((tmp / "docs" / "img" / b_[k][0]).stat().st_size for k in names)
            all_v = prev.get("names") is None and fj != prev
            r = {"step": step, "added": len(add), "dropped": DROP, "sheets": len(big), "changed": len(changed), "changed_ids": changed,
                 "rooms": len([k for k in b_ if k.startswith("r:")]), "rooms_changed": len(rooms_changed), "rooms_changed_ids": rooms_changed,
                 "moved": len(moved), "stay": len(stay), "prev_kept": kept, "faces_checked": len(diffs), "faces_wrong": len(wrong),
                 "max_diff": round(max(diffs), 1) if diffs else None,
                 "reload_all_mb": round(size(b_.keys()) / 1048576, 2), "reload_changed_mb": round(size(changed + rooms_changed) / 1048576, 2),
                 "reload_by_version": all_v}
            report.append(r)
            print(json.dumps(r, ensure_ascii=False))
            if len(changed) > 2:
                bad.append(f"{step}回目: 変わった絵 {len(changed)} 枚（2枚まで）")
            if moved:
                bad.append(f"{step}回目: 場所が動いた人 {len(moved)}")
            if wrong:
                bad.append(f"{step}回目: 別の人の顔 {len(wrong)}")
            if kept is False:
                bad.append(f"{step}回目: 前の回の絵が残っていない")
            prev, pfiles = fj, files
        # 同じデータでもう1回: 絵を書き直さない
        before = {f.name: f.stat().st_mtime_ns for f in (tmp / "docs" / "img").glob("*.jpg")}
        again, _ = run(STEPS)
        after = {f.name: f.stat().st_mtime_ns for f in (tmp / "docs" / "img").glob("*.jpg")}
        rewritten = [k for k in after if before.get(k) != after[k]]
        print(json.dumps({"same_input_rewritten": len(rewritten), "same_faces_json": again == prev}, ensure_ascii=False))
        if rewritten or again != prev:
            bad.append(f"同じデータで書き直した絵 {len(rewritten)}")
        # 場所の記録がなくなっても（送れなかった回のあとなど）、faces.json から同じ場所で作り直せる
        rec = tmp / "data" / "faces_slots.json"
        if rec.exists():
            rec.unlink()
            lost, _ = run(STEPS)
            moved = [nid for nid in lost["faces"] if lost["faces"][nid] != prev["faces"].get(nid)]
            print(json.dumps({"without_record_moved": len(moved), "without_record_same_names": lost.get("names") == prev.get("names")}, ensure_ascii=False))
            if moved:
                bad.append(f"記録なしで作り直すと場所が動いた人 {len(moved)}")
        if a.out:
            Path(a.out).write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding="utf-8")
        for b in bad:
            print("NG", b)
        if bad and not a.no_fail:
            sys.exit(1)
        print("OK" if not bad else "（数えただけ）")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
