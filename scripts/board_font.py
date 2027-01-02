#!/usr/bin/env python3
"""ホールの板書（docs/rockmap.js）で使う手書きの字を、使う字だけにして docs/fonts/ に置く。

字はどちらも SIL Open Font License 1.1。元の TTF は npm で取れる:
  npm i @expo-google-fonts/gochi-hand @expo-google-fonts/yusei-magic
使い方: python3 scripts/board_font.py <node_modules のフォルダ>（fonttools と brotli がいる）
docs/rockmap.js の言葉を変えたら作り直す。足りない字は、ふだんの字（Yomogi）で出る。
"""
import pathlib
import sys

from fontTools import subset

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = pathlib.Path(sys.argv[1]) / "@expo-google-fonts"
ja = {c for c in (ROOT / "docs/rockmap.js").read_text("utf-8") if ord(c) > 0x2000}
for src, out, text in [
    (SRC / "gochi-hand/400Regular/GochiHand_400Regular.ttf", "board-en.woff2", {chr(i) for i in range(0x20, 0x17F)}),
    (SRC / "yusei-magic/400Regular/YuseiMagic_400Regular.ttf", "board-ja.woff2", ja),
]:
    o = subset.Options(flavor="woff2", layout_features=["kern", "palt"])
    f = subset.load_font(str(src), o)
    s = subset.Subsetter(o)
    s.populate(text="".join(sorted(text)))
    s.subset(f)
    p = ROOT / "docs/fonts" / out
    subset.save_font(f, str(p), o)
    print(p.name, p.stat().st_size)
