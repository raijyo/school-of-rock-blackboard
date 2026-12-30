#!/usr/bin/env python3
"""音楽室のギタリストの「記事に出てくる機材」を、Wikipedia の本文から拾う。

raijyo さん 2026-12-30「利用機材も拾ってこれたら楽しくない？」。Equipboard には公開の API も転載の許可もないので、
中身は写さず、その人のページへのリンクだけを付ける（ページがあるかは、公開のサイトマップ1つで確かめる）。

  入力: docs/data/graph.json（inst に guitar がある人）、data/raw/wikidata.json（日本語版と英語版の記事）
  キャッシュ: data/gear_cache.json（VERSION が同じなら 90 日は取り直さない）
  出力: docs/data/gear.json  { "<id>": {"g": [[機材, 種類], ...], "u": [出典], "e": Equipboard の名前} }

拾い方: 機材の節（使用機材・Equipment など）に出てくる機種と、本文で「使用・愛用・played」などと同じ文に出てくる機種。
標準ライブラリだけで動く。クラウドの作業環境からは Wikipedia に届かないので、GitHub Actions で動かす。
"""
from __future__ import annotations

import gzip
import json
import re
import time
import unicodedata
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from about import USER_AGENT, extract_url, fetch_body, log

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
WIKIDATA = ROOT / "data" / "raw" / "wikidata.json"
CACHE = ROOT / "data" / "gear_cache.json"
OUT = ROOT / "docs" / "data" / "gear.json"
SITEMAP = "https://equipboard.com/sitemap.xml.gz"
VERSION = 1
MAX_AGE = 90 * 86400
MAX_ITEMS = 10

# 画面に出す名前, 種類（guitar / amp / effect）, 本文での書き方
MODELS = [(n, k, re.compile(p, re.I)) for n, k, p in [
    ("フェンダー・ストラトキャスター", "guitar", r"stratocaster|ストラトキャスター|\bstrats?\b"),
    ("フェンダー・テレキャスター", "guitar", r"telecaster|テレキャスター"),
    ("フェンダー・ジャズマスター", "guitar", r"jazzmaster|ジャズマスター"),
    ("フェンダー・ジャガー", "guitar", r"fender jaguar|フェンダー・?ジャガー"),
    ("フェンダー・ムスタング", "guitar", r"fender mustang|フェンダー・?ムスタング"),
    ("ギブソン・レスポール", "guitar", r"gibson les paul|les paul (?:standard|custom|junior|special|deluxe|goldtop|model|guitar)|レスポール|ギブソン・?レス・ポール|レス・ポール(?:・|モデル|を(?:使用|愛用|弾))"),
    ("ギブソン・SG", "guitar", r"gibson sg\b|ギブソン・?\s?SG(?![A-Za-z])"),
    ("ギブソン・フライングV", "guitar", r"flying v\b|フライング・?V"),
    ("ギブソン・エクスプローラー", "guitar", r"gibson explorer|ギブソン・?エクスプローラー"),
    ("ギブソン・ファイヤーバード", "guitar", r"gibson firebird|ギブソン・?ファイ[ヤア]ーバード"),
    ("ギブソン・ES-335", "guitar", r"\bES-?335"),
    ("ギブソン・ES-355", "guitar", r"\bES-?355"),
    ("ギブソン・ES-345", "guitar", r"\bES-?345"),
    ("ギブソン・ES-175", "guitar", r"\bES-?175"),
    ("ギブソン・ES-150", "guitar", r"\bES-?150"),
    ("ギブソン・L-5", "guitar", r"(?:gibson|ギブソン)[・ ]?L-?5"),
    ("ギブソン・EDS-1275（ダブルネック）", "guitar", r"EDS-?1275"),
    ("ギブソン・J-45", "guitar", r"\bJ-45"),
    ("ギブソン・J-200", "guitar", r"\bS?J-200"),
    ("ギブソン・ハミングバード", "guitar", r"gibson hummingbird|ハミングバード"),
    ("エピフォン・カジノ", "guitar", r"epiphone casino|エピフォン・?カジノ"),
    ("グレッチ・6120", "guitar", r"gretsch.{0,20}6120|グレッチ.{0,10}6120"),
    ("グレッチ・ホワイトファルコン", "guitar", r"white falcon|ホワイト・?ファルコン"),
    ("リッケンバッカー", "guitar", r"rickenbacker|リッケンバッカー"),
    ("アイバニーズ", "guitar", r"ibanez(?! tube)|アイバニーズ"),
    ("ポール・リード・スミス（PRS）", "guitar", r"paul reed smith|\bPRS\b|ポール・?リード・?スミス"),
    ("ESP", "guitar", r"\bESP\b"),
    ("ジャクソン", "guitar", r"jackson (?:guitars|rhoads|soloist|dinky|king v)|ジャクソン・?(?:ギター|ランディV)"),
    ("シャーベル", "guitar", r"charvel|シャーベル"),
    ("ミュージックマン", "guitar", r"music ?man (?!.{0,6}bass)|ミュージックマン"),
    ("ヤマハ・SG", "guitar", r"yamaha sg|ヤマハ・?\s?SG"),
    ("ヤマハ・パシフィカ", "guitar", r"yamaha pacifica|パシフィカ"),
    ("グレコ", "guitar", r"\bgreco\b(?= guitar)|グレコ(?!ローマン)"),
    ("フェルナンデス", "guitar", r"fernandes (?:guitar|electric)|フェルナンデス(?:製|の|・)"),
    ("ダンエレクトロ", "guitar", r"danelectro|ダンエレクトロ"),
    ("スタインバーガー", "guitar", r"steinberger|スタインバーガー"),
    ("B.C.リッチ", "guitar", r"b\.? ?c\.? rich\b|B\.?C\.?リッチ"),
    ("ディーン", "guitar", r"dean (?:guitars|ml\b)|ディーン・?ギター"),
    ("マーティン・D-28", "guitar", r"\bD-28\b"),
    ("マーティン・D-45", "guitar", r"\bD-45\b"),
    ("マーティン・D-18", "guitar", r"\bD-18\b"),
    ("テイラー", "guitar", r"taylor guitars?|テイラー・?ギター"),
    ("オベーション", "guitar", r"ovation (?:guitar|adamas|acoustic|balladeer)|オベーション"),
    ("マーシャル", "amp", r"marshall (?:amp|stack|head|super|plexi|jcm|jtm|cab|major|\d)|marshalls?(?= amps?)|マーシャル(?:・?アンプ|製|の(?:アンプ|スタック)|・?(?:JCM|JTM|スタック))"),
    ("フェンダー・ツイン・リバーブ", "amp", r"twin reverb|ツイン・?リバーブ|ツイン・?リヴァーブ"),
    ("フェンダー・デラックス・リバーブ", "amp", r"deluxe reverb|デラックス・?リ[バヴ]ァ?ーブ"),
    ("フェンダー・ベースマン", "amp", r"bassman|ベースマン"),
    ("VOX AC30", "amp", r"\bAC-?30\b"),
    ("メサ・ブギー", "amp", r"mesa[/ -]?boogie|メサ[・/]?ブギー"),
    ("ハイワット", "amp", r"hiwatt|ハイワット"),
    ("オレンジ", "amp", r"orange (?:amp|head|cab)|オレンジ・?アンプ"),
    ("ローランド・ジャズコーラス", "amp", r"jazz chorus|ジャズ・?コーラス|\bJC-120"),
    ("ピーヴィー・5150", "amp", r"\b5150 (?:amp|head|combo)|peavey 5150"),
    ("ダンブル", "amp", r"\bdumble\b|ダンブル(?!ドア)"),
    ("ファズ・フェイス", "effect", r"fuzz face|ファズ・?フェイス"),
    ("ビッグ・マフ", "effect", r"big muff|ビッグ・?マフ"),
    ("ワウペダル", "effect", r"wah[- ]?wah|wah pedal|cry ?baby (?:pedal|wah)|ワウ・?ペダル|ワウワウ"),
    ("チューブ・スクリーマー", "effect", r"tube ?screamer|チューブ・?スクリーマー|\bTS-?(?:9|808)\b"),
    ("ユニヴァイブ", "effect", r"uni-?vibe|ユニ・?[バヴ]ァ?イブ"),
    ("トーク・ボックス", "effect", r"talk ?box|トーク・?ボックス|トーキング・?モジュレーター"),
    ("エコープレックス", "effect", r"echoplex|エコープレックス"),
    ("ワーミー", "effect", r"whammy pedal|digitech whammy|ワーミー"),
    ("E-Bow", "effect", r"\be-?bow\b"),
    ("ケンタウロス", "effect", r"klon centaur|ケンタウロス"),
    ("フロイド・ローズ", "effect", r"floyd rose|フロイド・?ローズ"),
]]
GEAR_SECTION = re.compile(r"使用機材|使用ギター|使用楽器|愛用|機材|equipment|\bgear\b|guitars?\b|instruments?|\brig\b|amplif|effects", re.I)
SKIP_SECTION = re.compile(r"脚注|注釈|出典|参考|関連|外部|作品|ディスコグラフィ|アルバム|シングル|references|notes|external|discography|see also|sources|bibliography|filmography|awards|受賞", re.I)
USE = re.compile(r"使用|愛用|使い|使っ|弾[いくき]|手にし|トレードマーク|シグネ[チー]|モデル|\bplay(?:s|ed|ing)?\b|\bus(?:e|es|ed|ing)\b|signature|trademark|favou?rite|main guitar|known for", re.I)


def gear_in(body: str) -> dict:
    """本文 → {機材: 点}。機材の節に出てくれば 3 点、本文で使ったと書いてある文なら 1 点"""
    score: dict[str, int] = {}
    parts = re.split(r"^={2,}\s*(.+?)\s*={2,}\s*$", body or "", flags=re.M)
    for i in range(0, len(parts), 2):
        title = parts[i - 1] if i else ""
        if SKIP_SECTION.search(title):
            continue
        section = bool(GEAR_SECTION.search(title))
        for s in re.split(r"(?<=[。.!?])\s*|\n", parts[i]):
            if not s or not (section or USE.search(s)):
                continue
            for name, _, pat in MODELS:
                if pat.search(s):
                    score[name] = score.get(name, 0) + (3 if section else 1)
    return score


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"['’.]", "", s)).strip("-")


def equipboard_names() -> set:
    """Equipboard が公開しているサイトマップから、アーティストのページの名前だけを読む。読めなければ空（リンクを付けない）"""
    try:
        def get(url):
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=60) as r:
                b = r.read(80_000_000)
            return (gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b).decode("utf-8", "replace")
        text = get(SITEMAP)
        out = set(re.findall(r"equipboard\.com/pros/([^/<\s]+)<", text))
        for sub in re.findall(r"<loc>\s*(https://(?:[\w-]+\.)*equipboard\.com/[^<\s]+\.xml(?:\.gz)?)\s*</loc>", text)[:40]:
            time.sleep(2)
            out |= set(re.findall(r"equipboard\.com/pros/([^/<\s]+)<", get(sub)))
        log(f"Equipboard のサイトマップ: アーティスト {len(out)} 人")
        return out
    except Exception as e:  # noqa: BLE001
        log(f"Equipboard のサイトマップは読めなかった: {e}")
        return set()


def main():
    g = json.loads(GRAPH.read_text(encoding="utf-8"))
    arts = json.loads(WIKIDATA.read_text(encoding="utf-8")).get("artists", {})
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    old = cache.get("people", {}) if cache.get("version") == VERSION else {}
    now = int(time.time())
    people = [n for n in g["nodes"] if "guitar" in (n.get("inst") or [])]

    def look(n):
        was = old.get(n["id"])
        if was and now - was["at"] < MAX_AGE:
            return n["id"], was
        d = arts.get(n.get("qid") or (n.get("music") or {}).get("qid") or "") or {}
        urls = [u for u in (d.get("jawiki"), d.get("enwiki")) if u] or [u for u in (n.get("wiki"),) if u]
        score, used = {}, []
        for u in urls:
            api = extract_url(u)
            body = fetch_body(api) if api else ""
            if body is None:
                return n["id"], was  # 取れなかった回は前のまま
            got = gear_in(body)
            if got:
                used.append(u)
            for k, v in got.items():
                score[k] = score.get(k, 0) + v
        return n["id"], {"at": now, "g": sorted(score, key=lambda k: (-score[k], k))[:MAX_ITEMS], "u": used}

    with ThreadPoolExecutor(4) as ex:
        res = {i: r for i, r in ex.map(look, people) if r}
    kind = {name: k for name, k, _ in MODELS}
    names = equipboard_names() or set(cache.get("equipboard", []))
    out, linked = {}, {}
    for n in people:
        r = res.get(n["id"], {})
        row = {}
        if r.get("g"):
            row = {"g": [[x, kind[x]] for x in r["g"] if x in kind], "u": r["u"]}
        s = slug(n["name"])
        if s in names:
            row["e"] = s
            linked[s] = 1
        if row:
            out[n["id"]] = row
    CACHE.write_text(json.dumps({"version": VERSION, "equipboard": sorted(linked), "people": res}, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    log(f"機材: {len(people)} 人のうち {sum(1 for r in out.values() if r.get('g'))} 人、Equipboard のページ {len(linked)} 人")


if __name__ == "__main__":
    main()
