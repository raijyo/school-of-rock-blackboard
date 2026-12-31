#!/usr/bin/env python3
"""解説と特別授業の文の「見直してほしい所」を出す（指示書 097）。

失敗にはしない。書く係（Muse・Antigravity）が出す前に自分で気づけるよう、ファイル・行・文・理由を日本語で出す。
書き方の決まりは data/stories/README.md の「きざな言い方をしない」。

決まり（どれも Python の標準の機能だけで見る。外のサービスや生成AIは使わない）
  repeat   1人の文の中で3回以上出る言い回し（「ではなく」「とは、〜である」「だから」で始まる文、「のだ。」で終わる文）
  shared   同じ束の10人のうち4人以上に出る、10字以上の同じ並び（人や曲の名前・数字だけの並びは数えない）
  person   音・楽器・体の一部が主語で、人のような動作をする文（「声が走る」「肩が動き始める」「低音が語る」など）
  title    題と見出しに、曲名・作品名・楽器・人の名前・年のどれも入っていないもの

stories.py --check、lessons.py --check-part から呼ぶ。stories.py --wording で data/stories/wording.md（1人ごとの数）を作り直す。
stories.py --wording-words で、主語と動詞の一覧を今ある解説から数え直して出す（一覧を見直すとき）。
"""
import re
from collections import Counter, defaultdict

RULES = {
    "repeat": "同じ言い回しの繰り返し",
    "shared": "束のほかの人と同じ決まり文句",
    "person": "音・楽器・体に人のような動作",
    "title": "題・見出しが中身を言っていない",
}

# ---------------------------------------------------------------- repeat: 1人の文の中で3回以上
REPEAT_MIN = 3
PHRASES = [
    # (名前, 文に当てる正規表現)
    ("「ではなく」", re.compile(r"ではなく")),
    ("「〜とは、〜である／だ」", re.compile(r"とは、.*(?:である|だ)。$")),
    ("「だから」で始まる文", re.compile(r"^だから")),
    ("「〜のだ。」「〜のである。」で終わる文", re.compile(r"の(?:だ|である)。$")),
]

# ---------------------------------------------------------------- person: 主語と動詞の一覧
# 今ある117人の解説で「主語＋が/は＋動詞」を数えて、人のような動作に当たるものだけを残した（stories.py --wording-words で数え直せる）。
# 音・楽器（人のように走る・語る・泣く・眠る・踊るなど）
SOUND = ["音色", "低音", "高音", "和音", "旋律", "メロディー", "メロディ", "リズム", "ビート", "ギター", "ベース", "ドラム",
         "ピアノ", "オルガン", "鍵盤", "サックス", "トランペット", "ストリングス", "ホーン", "コーラス", "伴奏", "響き", "音", "弦"]
VOICE = ["歌声", "叫び", "声"]  # 声が「歌う」「叫ぶ」のはそのままの意味なので、それ以外の動作だけを見る
SOUND_VERBS = r"走[るりっらろれ]|語[るりっらろれ]|物語[るりっ]|泣[くきいかけ]|笑[うういわえ]|踊[るりっらろ]|囁|ささや|眠[るらりれ]|目覚め|叫[ぶびんば]|吠え|祈[るりっ]|呼吸[すし]|息づ|暴れ|はしゃ|ため息|微笑|ほほえ"
SING = r"|歌い(?!やす|にく|手|出|上げ)|歌[うっわ]"  # 楽器や旋律が「歌う」。「うなる」は低音やギターのふつうの言い方なので見ない
# 聴く人の体（自分で勝手に動く）
BODY = ["肩", "体", "身体", "足", "腰", "胸", "耳"]
BODY_VERBS = r"(?:勝手に|先に|自然と|自然に|思わず)?(?:動き|揺れ|笑|うなず|反応|踊り|跳ね)"
_ONE = r"(?<![\u4e00-\u9fff\u30a0-\u30ff])"  # 1字の主語は、前に漢字・カタカナが付いた言葉（録音・母音・団体など）では見ない


def _subj_re(words):
    words = sorted(words, key=len, reverse=True)
    return "(?:" + "|".join((_ONE + re.escape(w)) if len(w) == 1 else re.escape(w) for w in words) + ")"


PERSON = [
    re.compile(_subj_re(SOUND) + r"(?:が|は|も)、?[^。、「」]{0,6}?(?:" + SOUND_VERBS + SING + ")"),
    re.compile(_subj_re(VOICE) + r"(?:が|は|も)、?[^。、「」]{0,6}?(?:" + SOUND_VERBS.replace("|叫[ぶびんば]", "") + ")"),
    re.compile(_subj_re(BODY) + r"(?:が|は|も)、?[^。、「」]{0,4}?" + BODY_VERBS),
]

# ---------------------------------------------------------------- title: 中身を言う言葉
INSTRUMENTS = ["ギター", "ベース", "ドラム", "ピアノ", "オルガン", "鍵盤", "キーボード", "シンセ", "サックス", "トランペット", "トロンボーン",
               "バイオリン", "ヴァイオリン", "チェロ", "弦", "管", "打楽器", "ハーモニカ", "バンジョー", "マンドリン", "ターンテーブル",
               "サンプラー", "歌", "声", "ラップ", "コーラス", "オーケストラ", "楽団", "三味線", "尺八", "琴", "シタール",
               # 作品の種類（「夜想曲とマズルカ」のような見出しは中身を言っている）
               "交響曲", "協奏曲", "夜想曲", "前奏曲", "練習曲", "組曲", "ソナタ", "オペラ", "歌劇", "ミサ", "マズルカ", "ワルツ", "舞曲", "ポロネーズ", "バラード", "セレナード"]
TITLE_OK = re.compile(r"[「」『』0-9０-９A-Za-z]|年|世紀")

# ---------------------------------------------------------------- shared: 束の決まり文句
SHARED_LEN = 10
SHARED_MIN = 4
_NAMEISH = re.compile(r"[\u30a0-\u30ffA-Za-z0-9０-９・ー\.\-' ]")


def _nameish(s):
    """人や曲の名前・数字が大半の並び（「ローリング・ストーンズ」など）は決まり文句として数えない"""
    return sum(1 for c in s if _NAMEISH.match(c)) >= len(s) * 0.6 or any(c in s for c in "「」『』（）()")


def ngrams(text, n=SHARED_LEN):
    t = re.sub(r"\s", "", text)
    return {t[i:i + n] for i in range(len(t) - n + 1) if not _nameish(t[i:i + n])}


# ---------------------------------------------------------------- 1人分
def strip_links(s):
    return re.sub(r"\[([^\]]*)\]\((?:id|listen):[^)]*\)", r"\1", s)


def split_sentences(text):
    return [s.strip() for s in re.split(r"(?<=[。！？])", strip_links(text).replace("\n", "")) if s.strip()]


def repeat_notes(sents):
    out = []
    for name, rx in PHRASES:
        hit = [s for s in sents if rx.search(s)]
        n = sum(len(rx.findall(s)) if name == "「ではなく」" else 1 for s in hit)
        if n >= REPEAT_MIN:
            out += [("repeat", s, f"{name}がこの文章に{n}回（多くて2回まで）") for s in hit]
    return out


def person_notes(sents):
    out = []
    for s in sents:
        for rx in PERSON:
            m = rx.search(s)
            if m:
                out.append(("person", s, f"「{m.group(0)}」: 音や楽器、聴く人の体が、人のように動く書き方。何が鳴るのか、どう弾くのかをそのまま書く"))
                break
    return out


def title_notes(titles, names):
    """titles: [(種類, 文)]。names: 人・曲の名前の集まり（2字以上）"""
    out = []
    for kind, t in titles:
        t0 = strip_links(t).strip()
        if not t0 or TITLE_OK.search(t0) or any(w in t0 for w in INSTRUMENTS):
            continue
        if any(t0[i:j] in names for i in range(len(t0)) for j in range(i + 2, min(len(t0), i + 30) + 1)):
            continue
        out.append(("title", t0, f"{kind}に、曲名・作品名・楽器・人の名前・年のどれも入っていない。中身をそのまま言う"))
    return out


def shared_notes(sents, counts, own):
    """counts: 並び → 何人に出たか。own: この人の並び"""
    common = {g for g in own if counts.get(g, 0) >= SHARED_MIN}
    out = []
    for s in sents:
        t = re.sub(r"\s", "", s)
        hits = [i for i in range(len(t) - SHARED_LEN + 1) if t[i:i + SHARED_LEN] in common]
        if not hits:
            continue
        # つながった並びを1つにまとめ、いちばん長いものを理由に出す
        runs, a, b = [], hits[0], hits[0]
        for i in hits[1:]:
            if i <= b + 1:
                b = i
            else:
                runs.append((a, b)); a = b = i
        runs.append((a, b))
        a, b = max(runs, key=lambda r: r[1] - r[0])
        frag = t[a:b + SHARED_LEN]
        n = max(counts[t[i:i + SHARED_LEN]] for i in range(a, b + 1))
        out.append(("shared", s, f"「{frag}」が、同じ束の{n}人の文に出る決まり文句"))
    return out


def find_line(lines, s):
    """文が始まる行（1から）。見つからなければ0"""
    key = re.sub(r"\s", "", s)[:12]
    for i, l in enumerate(lines, 1):
        if key and key in re.sub(r"\s", "", strip_links(l)):
            return i
    return 0


def report(where, notes, lines):
    """注意を1行ずつの文にする"""
    out = []
    for rule, s, why in notes:
        ln = find_line(lines, s)
        out.append(f"△ {where}{f':{ln}' if ln else ''}: 「{s if len(s) <= 70 else s[:69] + '…'}」 — {RULES[rule]}: {why}")
    return out


def count_words(texts):
    """--wording-words: 主語＋が/は＋8字以内の言葉 を数えて多い順に返す（一覧を見直すため）"""
    subj = _subj_re(SOUND + BODY)
    rx = re.compile("(" + subj + r")(?:が|は)、?([^。、「」]{1,8})")
    c, ex = Counter(), defaultdict(str)
    for t in texts:
        for s in split_sentences(t):
            for m in rx.finditer(s):
                k = (m.group(1), m.group(2)[:4])
                c[k] += 1
                ex[k] = ex[k] or s[:60]
    return [(n, k, ex[k]) for k, n in c.most_common()]


# ---------------------------------------------------------------- 特別授業の1枚分（lessons.py --check-part）
LESSON_KEYS = {"period", "change", "about", "comment", "note"}


def lesson_texts(d):
    """1枚分の JSON から、文として読む所（時代・変化・中身・ひとこと・曲の説明）を集める"""
    out = []
    if isinstance(d, dict):
        for k, v in d.items():
            if k in LESSON_KEYS and isinstance(v, str):
                out.append(v)
            elif isinstance(v, (dict, list)):
                out += lesson_texts(v)
    elif isinstance(d, list):
        for v in d:
            out += lesson_texts(v)
    return out


def lesson_notes(path, read_json):
    """data/lessons/parts/<先生>/NN.json の注意（繰り返しと、人のような動作）。
    束の決まり文句は見ない: 1人の先生の10枚は「〜枚目のシングルとして発売され」のような事実の書き方が同じになるのがふつうで、注意が外れるため"""
    from pathlib import Path
    path = Path(path)
    d = read_json(path)
    if d is None:
        return []
    ss = [x for t in lesson_texts(d) for x in split_sentences(t)]
    notes = repeat_notes(ss) + person_notes(ss)
    lines = path.read_text(encoding="utf-8").split("\n")
    return report(f"{path.parent.name}/{path.name}", notes, lines)
