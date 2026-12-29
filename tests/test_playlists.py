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

    def test_nonrock_pick_requires_primary_room_and_includes_pre_1900(self):
        nodes = [
            {'id': 'old', 'name': 'Old', 'rooms': ['classical'], 'since': 1685, 'pop': 10},
            {'id': 'primary', 'name': 'Primary', 'rooms': ['classical', 'rock'], 'since': 1900, 'pop': 10},
            {'id': 'secondary', 'name': 'Secondary', 'rooms': ['rock', 'classical'], 'since': 1901, 'pop': 1000},
        ] + [{'id': str(i), 'name': str(i), 'rooms': ['classical'], 'since': 1900 + i, 'pop': 10} for i in range(28)]
        (self.root / 'docs/data/graph.json').write_text(json.dumps({'nodes': nodes, 'edges': []}))
        scores = {n['id']: 10 for n in nodes}
        scores['secondary'] = 1000
        with patch.object(p, 'importance', return_value=scores):
            p.pick('classical')
        rows = p.read_csv(self.data / 'classical.csv')
        self.assertEqual(len(rows), 30)
        self.assertIn('old', {r['artist_id'] for r in rows})
        self.assertIn('primary', {r['artist_id'] for r in rows})
        self.assertNotIn('secondary', {r['artist_id'] for r in rows})

    def test_rock_pick_keeps_secondary_room_fallback(self):
        nodes = [{'id': str(i), 'name': str(i), 'rooms': ['rock'], 'since': 1960, 'pop': 10}
                 for i in range(29)]
        nodes.append({'id': 'secondary', 'name': 'Secondary', 'rooms': ['blues', 'rock'], 'since': 1960, 'pop': 10})
        (self.root / 'docs/data/graph.json').write_text(json.dumps({'nodes': nodes, 'edges': []}))
        p.pick('rock')
        self.assertIn('secondary', {r['artist_id'] for r in p.read_csv(self.data / 'rock.csv')})

    def test_resolve_all_shares_90_search_limit_in_room_order(self):
        for room in p.ROOMS:
            p.write_csv(self.data / (room + '.csv'), p.FIELDS,
                        [{'artist_id': str(i), 'artist': 'Artist', 'title': 'Song'} for i in range(20)])
        searched = []
        def request(resource, params, key):
            if resource == 'search': searched.append(params['q'])
            return {'items': []}
        p.resolve('all', 'key', request)
        self.assertEqual(len(searched), 90)
        self.assertTrue(all(p.read_csv(self.data / (room + '.csv')) for room in p.ROOMS))
        self.assertTrue(all(r['checked'] for r in p.read_csv(self.data / 'rock.csv')))
        self.assertTrue(all(r['checked'] for r in p.read_csv(self.data / 'soul.csv')))
        hiphop = p.read_csv(self.data / 'hiphop.csv')
        self.assertEqual(sum(bool(r['checked']) for r in hiphop), 10)
        self.assertFalse(any(r['checked'] for r in p.read_csv(self.data / 'pop.csv')))

    def test_classical_topic_requires_work_and_composer(self):
        candidate = {'snippet': {'channelTitle': 'Johann Sebastian Bach - Topic',
                                 'title': 'Brandenburg Concerto No. 3: Allegro', 'description': ''}}
        self.assertTrue(p.is_classical_candidate(candidate, 'Johann Sebastian Bach', 'Brandenburg Concerto No. 3'))
        candidate['snippet']['description'] = 'Performed by the orchestra'
        candidate['snippet']['channelTitle'] = 'Classical Archive - Topic'
        self.assertFalse(p.is_classical_candidate(candidate, 'Johann Sebastian Bach', 'Brandenburg Concerto No. 3'))

    def test_resolve_selects_classical_topic_video(self):
        p.write_csv(self.data / 'classical.csv', p.FIELDS, [
            {'artist_id': 'bach', 'artist': 'Johann Sebastian Bach', 'title': 'Brandenburg Concerto No. 3'}])
        def request(resource, params, key):
            if resource == 'search':
                return {'items': [
                    {'id': {'videoId': 'unofficial'}, 'snippet': {'title': 'Brandenburg Concerto No. 3',
                     'channelTitle': 'Concert Archive', 'description': 'Johann Sebastian Bach'}},
                    {'id': {'videoId': 'topic'}, 'snippet': {'title': 'Brandenburg Concerto No. 3: Allegro',
                     'channelTitle': 'Bach - Topic', 'description': 'Johann Sebastian Bach'}}]}
            return {'items': [{'id': 'topic', 'status': {'privacyStatus': 'public', 'embeddable': True},
                               'contentDetails': {}}]}
        p.resolve('classical', 'key', request)
        self.assertEqual(p.read_csv(self.data / 'classical.csv')[0]['video_id'], 'topic')

    def test_playlist_rows_have_unique_artists_and_reasons(self):
        for room in p.ROOMS[1:]:
            rows = p.read_csv(Path(__file__).resolve().parent.parent / 'data/playlists' / (room + '.csv'))
            self.assertEqual(len(rows), 30, room)
            self.assertEqual(len({r['artist_id'] for r in rows}), 30, room)
            self.assertEqual(len({r['why'] for r in rows}), 30, room)
            self.assertTrue(all(r['title'] and r['year'] and r['why'] for r in rows), room)


if __name__ == '__main__': unittest.main()
