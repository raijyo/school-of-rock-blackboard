"""scripts/mystery.py の確かめる仕組みの確認（指示書 042）。  python -m unittest tests/test_mystery.py"""
import copy
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))
import mystery  # noqa: E402


class MysteryCheck(unittest.TestCase):
    def setUp(self):
        self.d = json.loads(mystery.MYSTERY.read_text(encoding="utf-8"))
        self.g = json.loads(mystery.GRAPH.read_text(encoding="utf-8"))

    def test_current_data_passes(self):
        self.assertEqual(mystery.check(self.d, self.g), [])

    def test_wrong_year(self):
        d = copy.deepcopy(self.d)
        d["puzzles"]["lock"]["answer"] = "1899"
        self.assertTrue(any("引き出し" in e for e in mystery.check(d, self.g)))

    def test_frames_two_orders(self):
        # 線を1本足して、並べ方が2通りになったら止まる
        g = copy.deepcopy(self.g)
        ids = [n["id"] for n in g["nodes"]]
        o = self.d["puzzles"]["frames"]["order"]
        k = g["edge_types"].index("influence")
        for a, b in [(o[1], o[0]), (o[0], o[2]), (o[2], o[1])]:
            g["edges"].append([ids.index(a), ids.index(b), k, 0.5, [], 0])
        self.assertTrue(any("通りあります" in e for e in mystery.check(self.d, g)))

    def test_two_common_influencers(self):
        g = copy.deepcopy(self.g)
        ids = [n["id"] for n in g["nodes"]]
        k = g["edge_types"].index("influence")
        other = self.d["puzzles"]["lock"]["person"]
        for t in self.d["puzzles"]["name"]["three"]:
            g["edges"].append([ids.index(other), ids.index(t), k, 0.5, [], 0])
        self.assertTrue(any("共通する人" in e for e in mystery.check(self.d, g)))

    def test_long_doc(self):
        d = copy.deepcopy(self.d)
        d["docs"]["diary1"]["text"] = "あ" * 101
        self.assertTrue(any("101 字" in e for e in mystery.check(d, self.g)))

    # ---- 指示書 061: 案内を減らす
    def test_hint_with_answer(self):
        d = copy.deepcopy(self.d)
        d["puzzles"]["lock"]["hints"][1] = "答えは " + d["puzzles"]["lock"]["answer"]
        self.assertTrue(any("ヒント2 に答え" in e for e in mystery.check(d, self.g)))

    def test_three_hints_are_too_many(self):
        d = copy.deepcopy(self.d)
        d["puzzles"]["box"]["hints"].append("もう1段")
        self.assertTrue(any("ヒントは2段" in e for e in mystery.check(d, self.g)))

    def test_item_hint_with_place(self):
        d = copy.deepcopy(self.d)
        d["items"][0]["hint"] = "音楽室の箱で使えそう"
        self.assertTrue(any("一言に場所" in e for e in mystery.check(d, self.g)))

    def test_diary_names_place(self):
        d = copy.deepcopy(self.d)
        d["docs"]["diary1"]["text"] += "職員室を探しなさい。"
        self.assertTrue(any("日誌 1" in e for e in mystery.check(d, self.g)))

    def test_clue_missing_words(self):
        # 手掛かりから答えにつながる言葉が消えたら止まる（手掛かりだけで解けなくなる）
        d = copy.deepcopy(self.d)
        d["docs"]["drawer-note"]["text"] = "番号を合わせよ。"
        self.assertTrue(any("lock: 手掛かりの文" in e for e in mystery.check(d, self.g)))

    def test_doc_without_where(self):
        d = copy.deepcopy(self.d)
        del d["docs"]["clipping"]["where"]
        self.assertTrue(any("where" in e for e in mystery.check(d, self.g)))



class PrincipalCheck(unittest.TestCase):
    """校長室（指示書 063）の言葉の確かめ。作り物のデータで試す"""

    def setUp(self):
        self.p = json.loads(mystery.PRINCIPAL.read_text(encoding="utf-8"))
        self.g = json.loads(mystery.GRAPH.read_text(encoding="utf-8"))
        self.fake = {"id": self.g["nodes"][0]["id"], "ja": "作り物の言葉", "en": "A made-up line.", "src": {"name": "作り物", "url": "https://example.com/x"}}

    def test_current_data_passes(self):
        self.assertEqual(mystery.check_principal(self.p, self.g), [])

    def test_only_two_portraits(self):
        # Duet が入れるのは指示書の2人だけ（ほかの人の言葉は集めない）
        self.assertEqual(len(self.p["portraits"]), 2)

    def test_portrait_without_source_stops(self):
        p = copy.deepcopy(self.p)
        q = dict(self.fake)
        q["src"] = {"name": "", "url": ""}
        p["portraits"].append(q)
        self.assertTrue(any("出典" in e for e in mystery.check_principal(p, self.g)))

    def test_long_quote_stops(self):
        p = copy.deepcopy(self.p)
        q = dict(self.fake)
        q["en"] = "One. Two. Three."
        p["portraits"].append(q)
        self.assertTrue(any("2文まで" in e for e in mystery.check_principal(p, self.g)))

    def test_unknown_person_stops(self):
        p = copy.deepcopy(self.p)
        q = dict(self.fake)
        q["id"] = "not-on-the-board"
        p["portraits"].append(q)
        self.assertTrue(any("graph.json" in e for e in mystery.check_principal(p, self.g)))

    def test_principal_lines(self):
        p = copy.deepcopy(self.p)
        p["lines"]["mood"] = "それは正解だ。"
        p["thanks"].append("一。二。三。")
        errs = mystery.check_principal(p, self.g)
        self.assertTrue(any("正解" in e for e in errs))
        self.assertTrue(any("2文まで" in e for e in errs))

    def test_fake_portrait_passes(self):
        p = copy.deepcopy(self.p)
        p["portraits"].append(dict(self.fake))
        self.assertEqual(mystery.check_principal(p, self.g), [])


class Mystery2Check(unittest.TestCase):
    """謎解き 第2章（指示書 065）のデータの確かめ。graph.json を作り変えて、知らせることを試す"""

    def setUp(self):
        self.d = json.loads(mystery.MYSTERY2.read_text(encoding="utf-8"))
        self.g = json.loads(mystery.GRAPH.read_text(encoding="utf-8"))
        self.idx = {n["id"]: i for i, n in enumerate(self.g["nodes"])}
        kinds = self.g.get("edge_types") or ["influence"]
        self.k = kinds.index("influence") if "influence" in kinds else 0

    def edge(self, a, b):
        return [self.idx[a], self.idx[b], self.k]

    def test_current_data_passes(self):
        self.assertEqual(mystery.check_mystery2(self.d, self.g), [])

    def test_open_after_part_two(self):
        # 2回に分けて入れた。2回目で、だれでも始められるようにした（指示書 065）
        self.assertTrue(self.d["open"])

    def test_tape_order_change_is_caught(self):
        d = copy.deepcopy(self.d)
        P = d["puzzles"]["phone"]
        P["answer"] = P["answer"][::-1]
        self.assertTrue(any("電話" in e for e in mystery.check_mystery2(d, self.g)))

    def test_second_locker_answer_is_caught(self):
        g = copy.deepcopy(self.g)
        lk = self.d["puzzles"]["locker"]
        other = next(n["id"] for n in g["nodes"] if n["id"] != lk["answer"] and n["id"] not in lk["three"])
        g["edges"] += [self.edge(t, other) for t in lk["three"]]
        self.assertTrue(any("ロッカー" in e for e in mystery.check_mystery2(self.d, g)))

    def test_second_reversed_wire_is_caught(self):
        g = copy.deepcopy(self.g)
        a, b = self.d["puzzles"]["panel"]["wires"][0]
        keep = [e for e in g["edges"] if not (e[0] == self.idx[a] and e[1] == self.idx[b])]
        g["edges"] = keep + [self.edge(b, a)]
        self.assertTrue(any("配電盤" in e for e in mystery.check_mystery2(self.d, g)))

    def test_broadcast_without_path_is_caught(self):
        g = copy.deepcopy(self.g)
        r = self.idx[self.d["puzzles"]["broadcast"]["right"]]
        g["edges"] = [e for e in g["edges"] if e[1] != r]
        self.assertTrue(any("放送" in e for e in mystery.check_mystery2(self.d, g)))

    def test_hints_have_two_levels(self):
        for pid, P in self.d["puzzles"].items():
            self.assertEqual(len(P["hints"]), 2, pid)


if __name__ == "__main__":
    unittest.main()


class Talk(unittest.TestCase):
    """指示書 071: 校長の長い話と名言の解説の確かめ"""

    Q = [{"text": "Play it like you mean it."}]

    def test_ok(self):
        t = {"hello": {"noon": ["やあ。"]}, "after": ["いいね。"], "chats": [{"id": "a", "lines": ["一つ目。", "二つ目。"]}],
             "comments": [{"artist_id": "x", "text": "Play it like you mean it.", "say": ["本気で弾け、ということだ。"]}]}
        self.assertEqual(mystery.check_talk(t, self.Q), [])

    def test_finds_problems(self):
        t = {"hello": {}, "after": [""], "chats": [{"id": "a", "lines": ["あ" * 101]}],
             "comments": [{"artist_id": "x", "text": "No such quote.", "say": ["それは正解だ。", "一。二。三。四。五。"]}]}
        errs = "\n".join(mystery.check_talk(t, self.Q))
        for w in ("空の文", "100字まで", "quotes.json", "正解", "4文まで"):
            self.assertIn(w, errs)

    def test_real_data(self):
        t = json.loads(mystery.PRINCIPAL_TALK.read_text(encoding="utf-8"))
        q = json.loads(mystery.QUOTES.read_text(encoding="utf-8"))
        self.assertEqual(mystery.check_talk(t, q), [])


class Stories(unittest.TestCase):
    """指示書 074: 校長室の話とおすすめアルバム（principal_stories.json）の形の確かめ"""

    def setUp(self):
        self.s = json.loads(mystery.STORIES.read_text(encoding="utf-8"))
        self.g = json.loads(mystery.GRAPH.read_text(encoding="utf-8"))
        self.m = json.loads(mystery.PRINCIPAL.read_text(encoding="utf-8"))["moods"]

    def test_real_data(self):
        self.assertEqual(mystery.check_stories(self.s, self.g, self.m), [])

    def test_finds_problems(self):
        s = copy.deepcopy(self.s)
        s["talks"][1]["id"] = s["talks"][0]["id"]
        s["talks"][0]["place"] = "kitchen"
        a = s["talks"][0]["albums"][0]
        a["moods"] = ["ねむい"]
        a["artist_id"] = "no-such-person"
        a["say"] = ["あ" * 91]
        del s["talks"][2]["title"]
        s["hello"]["mood_say"]["ねむい"] = "おやすみ。"
        errs = "\n".join(mystery.check_stories(s, self.g, self.m))
        for w in ("id が重なって", "place「kitchen」", "気分「ねむい」", "graph.json にいません", "90字まで", "title がありません", "mood_say: 「ねむい」"):
            self.assertIn(w, errs)

    def test_empty_artist_id_is_ok(self):
        s = copy.deepcopy(self.s)
        s["talks"][0]["albums"][0]["artist_id"] = ""
        self.assertEqual(mystery.check_stories(s, self.g, self.m), [])
