"""ほかの生成AIから届いた特別授業の1枚分を、確かめて組み上げる仕組みの確認（指示書 058）。
見本は tests/data/lessons/parts/ のテスト用の作り物のデータだけ（サイトには出さない）。

  python -m unittest tests/test_lessons_parts.py
"""
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import lessons as L  # noqa: E402

SAMPLE = ROOT / "tests" / "data" / "lessons" / "parts"
TID = "00000000-0000-4000-8000-000000000058"


class Parts(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())
        self.parts = self.tmp / "parts"
        shutil.copytree(SAMPLE, self.parts)
        self.out = self.tmp / "lessons"
        self.out.mkdir()
        (self.out / "index.json").write_text('{"ids": ["b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d"]}', encoding="utf-8")
        self.dir = self.parts / TID

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def edit(self, name, fn):
        p = self.dir / name
        d = json.loads((SAMPLE / TID / name).read_text(encoding="utf-8"))  # 毎回、見本の形から1か所だけ変える
        fn(d)
        p.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
        return L.check_part(p, {})

    def test_sample_passes(self):
        for p in sorted(self.dir.glob("*.json")):
            self.assertEqual(L.check_part(p, {}), [], p.name)

    def test_assemble_makes_page_and_index(self):
        made = L.assemble({}, parts=self.parts, out=self.out)
        self.assertEqual(made, [TID])
        d = json.loads((self.out / f"{TID}.json").read_text(encoding="utf-8"))
        self.assertEqual([a["title"] for a in d["albums"]], ["Test Work No. 1", "Test Work No. 2"])
        self.assertTrue(d["partial"], "まとめがまだなので準備中")
        self.assertEqual(d["words"]["tracks"], "全楽章")
        idx = json.loads((self.out / "index.json").read_text(encoding="utf-8"))
        self.assertIn(TID, idx["ids"])
        self.assertEqual(idx["counts"][TID], 2, "職員室の「新しい授業」の印のために、枚数も index.json に書く（指示書 080）")
        self.assertEqual(L.check_lesson(self.out / f"{TID}.json", {}), [], "組み上げたものは --check も通る")

    def test_assemble_skips_broken_album_but_shows_the_rest(self):
        self.edit("02.json", lambda d: d.pop("sources"))
        L.assemble({}, parts=self.parts, out=self.out)
        d = json.loads((self.out / f"{TID}.json").read_text(encoding="utf-8"))
        self.assertEqual(len(d["albums"]), 1)
        self.assertEqual(json.loads((self.out / "index.json").read_text(encoding="utf-8"))["counts"][TID], 1, "枚数は、出した分だけ")

    def test_no_lesson_json_no_page(self):
        (self.dir / "lesson.json").unlink()
        self.assertEqual(L.assemble({}, parts=self.parts, out=self.out), [])

    def test_mistakes_stop_with_japanese(self):
        def drop_track(d):
            del d["tracks"][1]
        e = self.edit("01.json", drop_track)
        self.assertTrue(any("曲順が飛んでいる（2曲目のはず）" in x for x in e), e)
        e = self.edit("01.json", lambda d: d["tracks"][0].update(note="短い"))
        self.assertTrue(any("紹介文が 2 字" in x for x in e), e)
        e = self.edit("01.json", lambda d: d["tracks"][0].update(sources=[]))
        self.assertTrue(any("出典（https の URL）を1つ以上" in x for x in e), e)
        e = self.edit("01.json", lambda d: d["tracks"][0].update(side="A"))
        self.assertTrue(any("まざっている" in x for x in e), e)
        e = self.edit("01.json", lambda d: d["tracks"][2].pop("vocal"))
        self.assertTrue(any("instrumental" in x for x in e), e)
        e = self.edit("02.json", lambda d: d.update(about="短い"))
        self.assertTrue(any("解説が" in x and "300〜500字" in x for x in e), e)
        e = self.edit("lesson.json", lambda d: d.update(id="other"))
        self.assertTrue(any("フォルダの名前と同じ" in x for x in e), e)
        e = self.edit("lesson.json", lambda d: d.update(words={"color": "赤"}))
        self.assertTrue(any("words は" in x for x in e), e)

    def test_import_from_issue(self):
        body = (f"届けます\n=== data/lessons/parts/{TID}/03.json ===\n~~~~\n{{\"title\": \"x\"}}\n~~~~\n"
                "=== ../../etc/passwd ===\n{}\n")
        wrote, errs = L.import_issue(body, parts_root=self.tmp)
        self.assertEqual(wrote, [f"data/lessons/parts/{TID}/03.json"])
        self.assertTrue((self.tmp / "data" / "lessons" / "parts" / TID / "03.json").exists())
        self.assertTrue(any("置けない場所" in e for e in errs))


if __name__ == "__main__":
    unittest.main()
