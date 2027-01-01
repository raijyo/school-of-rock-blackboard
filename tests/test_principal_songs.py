import sys
import unittest
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'scripts'))
import principal_songs as ps

A = {'artist_id': 'x', 'artist': 'The Allman Brothers Band', 'ja': 'オールマン・ブラザーズ・バンド', 'title': 'At Fillmore East', 'song': 'Statesboro Blues'}
ST = {'talks': [{'albums': [A]}]}


def item(vid, title, channel, desc=''):
    return {'id': {'videoId': vid}, 'snippet': {'title': title, 'channelTitle': channel, 'description': desc}}


def fake(items, bad=()):
    def request(resource, params, key):
        if resource == 'search':
            return {'items': items}
        return {'items': [{'id': i, 'status': {'privacyStatus': 'public', 'embeddable': i not in bad}, 'contentDetails': {'duration': 'PT4M17S'}} for i in params['id'].split(',')]}
    return request


class PrincipalSongs(unittest.TestCase):
    def run_it(self, items, old=None, bad=(), day=date(2026, 12, 31)):
        return ps.resolve(ST, old or {}, 'k', fake(items, bad), day)['x::At Fillmore East']

    def test_pick(self):
        items = [item('fan', 'Statesboro Blues', 'some fan'), item('other', 'Statesboro Blues', 'The Allman Brothers Band - Topic', 'A Decade of Hits'),
                 item('live', 'Statesboro Blues (Live At Fillmore East)', 'The Allman Brothers Band - Topic'), item('wrong', 'Whipping Post', 'The Allman Brothers Band - Topic')]
        r = self.run_it(items)
        self.assertEqual((r['video_id'], r['seconds']), ('live', 257))
        self.assertEqual(self.run_it(items, bad=('live',))['video_id'], 'other')
        self.assertEqual(self.run_it(items[:1])['video_id'], '')

    def test_other_take(self):
        a = {'artist': 'Norah Jones', 'title': 'Come Away with Me', 'song': "Don't Know Why"}
        self.assertEqual(ps.score(item('d', "Don't Know Why (First Sessions Demo)", 'Norah Jones - Topic'), a), 0)
        self.assertGreater(ps.score(item('d', "Don't Know Why", 'Norah Jones - Topic'), a), 0)
        b = {'artist': 'Eiichi Ohtaki', 'ja': '大滝詠一', 'title': 'A LONG VACATION', 'song': '君は天然色'}
        self.assertGreater(ps.score(item('k', '君は天然色', '大瀧詠一 - Topic'), b), 0)

    def test_names(self):
        a = {'artist': 'Derek and the Dominos', 'title': 'Layla and Other Assorted Love Songs', 'song': 'Layla'}
        self.assertGreater(ps.score(item('a', 'Layla', 'Derek & The Dominos - Topic'), a), 0)
        self.assertGreater(ps.score(item('a', 'Statesboro Blues', 'Allman Brothers Band - Topic'), A), 0)
        self.assertEqual(ps.score(item('a', 'Layla', 'Eric Clapton - Topic'), a), 0)

    def test_concert_date(self):
        a = {'artist': 'Tedeschi Trucks Band', 'title': 'Revelator', 'song': 'Midnight in Harlem'}
        self.assertEqual(ps.score(item('a', 'Midnight In Harlem - 7/30/22 - Morrison, CO', 'Tedeschi Trucks Band'), a), 0)
        self.assertGreater(ps.score(item('a', 'Midnight In Harlem', 'Tedeschi Trucks Band'), a), 0)

    def test_channel_spelling(self):
        # 公式のチャンネル名のつづりが本来の名前と違う（2027-01-01 の記録から）
        for artist, ja, song, title, channel in [
            ('Stevie Ray Vaughan', '', 'Lenny', 'Stevie Ray Vaughan & Double Trouble - Lenny (Official Audio)', 'stevierayvaughnVEVO'),
            ('Sly and the Family Stone', '', 'Family Affair', 'Sly & The Family Stone - Family Affair (Official Audio)', 'SlyATFamilyStoneVEVO'),
            ('A Tribe Called Quest', '', 'Verses from the Abstract', 'A Tribe Called Quest - Verses from the Abstract (Official Audio)', 'TribeCalledQuestVEVO'),
            ('Glenn Gould', '', 'Goldberg Variations, BWV 988: Aria', 'Goldberg Variations, BWV 988: Aria', 'Glenn Gould - Topic'),
            ('Yukadan', '憂歌団', '嫌んなった', '嫌んなった', 'Ukadan - Topic'),
            ('Eiichi Ohtaki', '大滝詠一', '君は天然色', '[Official] 大滝詠一「君は天然色」Music Video (40th Anniversary Version)', 'Sony Music (Japan)'),
        ]:
            a = {'artist': artist, 'ja': ja, 'title': 'x', 'song': song}
            self.assertGreater(ps.score(item('a', title, channel), a), 0, title)
        # レコード会社のチャンネルでも、ほかの人の動画は使わない
        a = {'artist': 'Eiichi Ohtaki', 'ja': '大滝詠一', 'title': 'x', 'song': '君は天然色'}
        self.assertEqual(ps.score(item('a', '君は天然色 / ほかの人', 'Sony Music (Japan)'), a), 0)

    def test_retry(self):
        ok = [item('live', 'Statesboro Blues', 'The Allman Brothers Band')]
        none = {'x::At Fillmore East': {'song': 'Statesboro Blues', 'video_id': '', 'checked': '2026-12-31'}, 'gone::x': {'song': 'x', 'video_id': 'a'}}
        self.assertEqual(self.run_it(ok, none)['video_id'], '')
        self.assertEqual(self.run_it(ok, none, day=date(2027, 1, 8))['video_id'], 'live')
        self.assertNotIn('gone::x', ps.resolve(ST, none, 'k', fake(ok), date(2026, 12, 31)))

    def test_stop_when_refused(self):
        def request(*a):
            raise RuntimeError('x')
        self.assertEqual(ps.resolve(ST, {}, 'k', request, date(2026, 12, 31)), {})

    def test_every_album_has_song(self):
        import json
        s = json.loads(ps.STORIES.read_text(encoding='utf-8'))
        for t in s['talks']:
            for a in t['albums']:
                self.assertTrue(a.get('song'), a['title'])


if __name__ == '__main__':
    unittest.main()
