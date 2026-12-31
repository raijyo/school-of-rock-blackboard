"""依頼した人の本名が、公開のリポジトリに書かれていないかを見る。

依頼した人は、いつも「raijyo さん」と書く（docs/duet/README.md の「守ること」）。
本名そのものはここにも書けないので、「漢字の名前 + さん」という形を全部止める。
アーティストの名前には「さん」を付けないので、正しい文は引っかからない。

使い方:
    python3 scripts/name_check.py                     # 指示書・報告・プログラム・確認を見る
    python3 scripts/name_check.py --text 文.txt ...    # コミットの文やプルリクエストの本文も見る
見つかった所は、場所だけを出す（書かれていた文字は、公開の記録に残るので出さない）。
"""
import re
import subprocess
import sys
from pathlib import Path

# 2026-12-31 に履歴を作り直す前の、いちばん最初のコミット。これを含むブランチを入れると、消した名前が戻る
OLD_ROOT = "25ecd7517b006c4da3ae2feb9d1dfb900a7bb5ee"
ROOT = Path(__file__).resolve().parent.parent
WHERE = re.compile(r"^(docs/(duet|codex)/.*\.md|docs/[^/]+\.(js|css|html)|tests/.*\.(js|py)|scripts/.*\.py|\.github/.*|data/[^/]+\.(txt|csv|md)|data/[^/]+/README\.md|README\.md)$")
NAME = re.compile(r"([一-龠々]{2,6})[ 　]?(さん|サン)")
COMMON = {"皆", "奥", "姉", "兄", "母", "父", "客", "娘", "息子", "声優", "業者", "店員", "作者", "担当者", "生徒", "先生"}


def find(text):
    """引っかかった行の番号"""
    return [i for i, line in enumerate(text.splitlines(), 1) for m in NAME.finditer(line) if m[1] not in COMMON]


def old_history():
    """今のブランチに、作り直す前の履歴が入っているか"""
    r = subprocess.run(["git", "rev-list", "--max-parents=0", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True)
    return OLD_ROOT in r.stdout.split()


def main(argv):
    if old_history():
        print("2026-12-31 に作り直す前の、古い履歴が入っています。新しく clone し、変えたファイルだけを写して出し直してください。")
        return 1
    bad = []
    names = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.split("\0")
    for f in names:
        p = ROOT / f
        if WHERE.match(f) and p.is_file():
            bad += [f"{f} の {i} 行目" for i in find(p.read_text(encoding="utf-8", errors="replace"))]
    if argv[:1] == ["--text"]:
        for f in argv[1:]:
            bad += [f"{Path(f).name} の {i} 行目" for i in find(Path(f).read_text(encoding="utf-8", errors="replace"))]
    if bad:
        print("人の名前らしい書き方があります。依頼した人は「raijyo さん」と書き、アーティストの名前には「さん」を付けません。")
        print("\n".join("- " + b for b in bad))
        print("直したら、前のコミットを残さず、書き直したコミットに置きかえてください（消した文字も履歴に残るため）。")
        return 1
    print("名前の書き方: 問題なし")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
