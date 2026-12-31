import sys
import unittest
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'scripts'))
import story_songs as ss
from tests.test_principal_songs import fake, item

HEADS = {'a': {'name': 'Elvis Presley'}, 'b': {'name': 'Dolly Parton'}, 'c': {'name': 'Ado', 'song': '新時代'}, 'd': {'name': 'Bach'}}
LISTS = {'rock': [{'artist_id': 'a', 'title': "That's All Right", 'video_id': 'elvis'}]}


class StorySongs(unittest.TestCase):
    def test_head(self):
        self.assertEqual(ss.head('---\nid: x\nsong: Jolene\nsources:\n  - en | a\n---\nsong: 本文'), {'id': 'x', 'song': 'Jolene'})

    def test_build(self):
        items = [item('jolene', 'Jolene', 'Dolly Parton - Topic'), item('new', '新時代', 'Ado'), item('fan', 'Jolene', 'some fan')]
        r = ss.build(HEADS, {'b': {'song': 'Jolene'}}, LISTS, {}, {}, 'k', fake(items), date(2026, 12, 31))
        self.assertEqual({k: v['video_id'] for k, v in r.items()}, {'a': 'elvis', 'b': 'jolene', 'c': 'new'})
        # 2回目は探し直さない。鍵がなくても、前に決まった分は残る
        again = ss.build(HEADS, {'b': {'song': 'Jolene'}}, LISTS, {}, r, 'k', lambda *a: self.fail('探し直した'), date(2027, 1, 1))
        self.assertEqual(again, r)
        self.assertEqual(ss.build(HEADS, {'b': {'song': 'Jolene'}}, LISTS, {}, r), r)
        # 曲を変えたら、前の動画は使わない
        self.assertNotIn('b', ss.build(HEADS, {'b': {'song': '9 to 5'}}, LISTS, {}, r))


if __name__ == '__main__':
    unittest.main()
