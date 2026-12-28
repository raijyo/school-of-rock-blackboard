import csv
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from scripts import playlists as p


class PlaylistTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.data = self.root / 'data/playlists'
        self.data.mkdir(parents=True)
        (self.root / 'docs/data').mkdir(parents=True)
        self.patchers = [patch.object(p, 'ROOT', self.root), patch.object(p, 'DATA', self.data)]
        for item in self.patchers: item.start()

    def tearDown(self):
        for item in self.patchers: item.stop()
        self.temp.cleanup()

    def save(self, rows):
        p.write_csv(self.data / 'rock.csv', p.FIELDS, rows)

    def test_title_and_exclusion_words(self):
        def item(title):
            return {'snippet': {'title': title, 'channelTitle': 'Artist - Topic'}}
        self.assertGreater(p.candidate_score(item('Alive'), 'Artist', 'Alive'), 0)
        self.assertGreater(p.candidate_score(item('Live and Let Die'), 'Artist', 'Live and Let Die'), 0)
        self.assertLessEqual(p.candidate_score(item('Alive live'), 'Artist', 'Alive'), 0)
        self.assertTrue(p.has_song_title('Artist - ALIVE (Remastered)', 'Alive'))
        self.assertFalse(p.has_song_title('Artist - Another Song', 'Alive'))

    def test_recent_failed_search_is_skipped(self):
        from datetime import date, timedelta
        self.save([{'artist_id': 'a', 'artist': 'Artist', 'title': 'Song'}])
        calls = []
        def request(resource, params, key):
            calls.append(resource)
            return {'items': []}
        p.resolve('rock', 'key', request)
        p.resolve('rock', 'key', request)
        self.assertEqual(calls, ['search'])
        rows = p.read_csv(self.data / 'rock.csv')
        rows[0]['checked'] = (date.today() - timedelta(days=8)).isoformat()
        self.save(rows)
        p.resolve('rock', 'key', request)
        self.assertEqual(calls, ['search', 'search'])

    def test_official_and_unavailable(self):
        self.save([{'artist_id': 'a', 'artist': 'Artist', 'title': 'Song'}])
        def request(resource, params, key):
            if resource == 'search':
                return {'items': [
                    {'id': {'videoId': 'cover'}, 'snippet': {'title': 'Song cover', 'channelTitle': 'Other'}},
                    {'id': {'videoId': 'bad'}, 'snippet': {'title': 'Song', 'channelTitle': 'Artist - Topic'}},
                    {'id': {'videoId': 'good'}, 'snippet': {'title': 'Song', 'channelTitle': 'ArtistVEVO'}}]}
            return {'items': [{'id': 'bad', 'status': {'privacyStatus': 'public', 'embeddable': True}, 'contentDetails': {'regionRestriction': {'blocked': ['JP']}}},
                              {'id': 'good', 'status': {'privacyStatus': 'public', 'embeddable': True}, 'contentDetails': {}}]}
        p.resolve('rock', 'key', request)
        self.assertEqual(p.read_csv(self.data / 'rock.csv')[0]['video_id'], 'good')

    def test_limit_and_missing_key(self):
        self.save([{'artist_id': str(i), 'artist': 'Artist', 'title': 'Song'} for i in range(100)])
        calls = []
        def request(resource, params, key):
            calls.append(resource)
            return {'items': []}
        before = (self.data / 'rock.csv').read_bytes()
        p.resolve('rock', '', request)
        self.assertEqual(before, (self.data / 'rock.csv').read_bytes())
        p.resolve('rock', 'key', request)
        self.assertEqual(calls.count('search'), 90)

    def test_pick_preserves_fields_and_build_filters(self):
        nodes = [{'id': str(i), 'name': str(i), 'rooms': ['rock'], 'since': 1950 + i, 'pop': 10} for i in range(30)]
        (self.root / 'docs/data/graph.json').write_text(json.dumps({'nodes': nodes, 'edges': []}))
        self.save([{'artist_id': '0', 'artist': '0', 'title': 'Song', 'year': '2001', 'why': '理由', 'video_id': 'id'}])
        p.pick('rock')
        row = next(r for r in p.read_csv(self.data / 'rock.csv') if r['artist_id'] == '0')
        self.assertEqual((row['title'], row['why'], row['video_id']), ('Song', '理由', 'id'))
        p.build()
        self.assertEqual(len(json.loads((self.root / 'docs/data/playlists.json').read_text())['rock']), 1)


if __name__ == '__main__': unittest.main()
