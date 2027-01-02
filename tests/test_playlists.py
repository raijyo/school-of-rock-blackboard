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

    def test_other_versions_are_rejected_or_ranked_lower(self):
        def score(title, song):
            return p.candidate_score({'snippet': {'title': title, 'channelTitle': 'Artist - Topic'}}, 'Artist', song)
        for title in ('Song, Pt. ll', 'Song Part 2', 'Song (Behind The Scenes)', 'Song (Acoustic)', 'Song (Tiny Desk Version)'):
            self.assertLessEqual(score(title, 'Song'), 0, title)
        for title in ('Song No. 2', 'Song (Remix)', 'Song (2025 Version)'):
            self.assertTrue(0 < score(title, 'Song') < score('Song', 'Song'), title)
        self.assertEqual(score('Song (Pts.1 & 2 / Single Version)', 'Song'), 100)
        self.assertEqual(score('Song (Pt. 2)', 'Song, Part 2'), 100)

    def test_part_variants_parentheses_and_decorations(self):
        for video_title in ('Another Brick in the Wall (Part 2)', 'Another Brick in the Wall (Pt. 2)', 'Another Brick in the Wall (Pt 2)'):
            self.assertTrue(p.has_song_title(video_title, 'Another Brick in the Wall, Part 2'))
        self.assertTrue(p.has_song_title('(I Can’t Get No) Satisfaction', '(I Can’t Get No) Satisfaction'))
        self.assertTrue(p.has_song_title('Satisfaction (Remastered 2011) [Official Video]', 'Satisfaction'))

    def test_html_unescape_saved_and_existing_titles(self):
        self.save([{'artist_id': 'a', 'artist': "Guns N' Roses", 'title': "Don't Cry", 'video_title': 'old &#39; title'},
                   {'artist_id': 'b', 'artist': 'Other', 'title': '', 'video_id': 'old', 'video_title': 'Existing &#39; title'}])
        def request(resource, params, key):
            if resource == 'search':
                return {'items': [{'id': {'videoId': 'video'}, 'snippet': {'title': "Guns N' Roses - Don&#39;t Cry (Official Video)", 'channelTitle': "Guns N' Roses"}}]}
            return {'items': [{'id': 'video', 'status': {'privacyStatus': 'public', 'embeddable': True}, 'contentDetails': {}}]}
        p.resolve('rock', 'key', request)
        row = p.read_csv(self.data / 'rock.csv')[0]
        self.assertEqual(row['video_title'], "Guns N' Roses - Don't Cry (Official Video)")
        self.assertEqual(p.read_csv(self.data / 'rock.csv')[1]['video_title'], "Existing ' title")

    def test_accented_and_official_artist_channels(self):
        item = {'snippet': {'title': 'Song', 'channelTitle': '(Motorhead) Official'}}
        self.assertGreaterEqual(p.candidate_score(item, 'Motörhead', 'Song'), 90)
        self.assertGreater(p.candidate_score({'snippet': {'title': 'Song', 'channelTitle': 'Björk - Topic'}}, 'Bjork', 'Song'), 0)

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

    def test_build_writes_channel_ids_separately(self):
        self.save([{'artist_id': 'a', 'artist': 'Artist', 'title': 'Song', 'year': '1990', 'why': '理由', 'video_id': 'abc'}])
        (self.data / 'channels.json').write_text('{"rock":"PL123"}', encoding='utf-8')
        p.build()
        output = json.loads((self.root / 'docs/data').joinpath('playlists.json').read_text(encoding='utf-8'))
        channels = json.loads((self.root / 'docs/data').joinpath('playlist_channels.json').read_text(encoding='utf-8'))
        self.assertNotIn('channels', output)
        self.assertEqual(channels, {'rock': 'PL123'})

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
        def ok(title, channel, description, artist, work):
            return p.is_classical_recording({'title': title, 'channelTitle': channel, 'description': description}, artist, work)
        bach = ('Johann Sebastian Bach', 'Brandenburg Concerto No. 3')
        self.assertTrue(ok('Brandenburg Concerto No. 3: Allegro', 'Johann Sebastian Bach - Topic', '', *bach))
        self.assertTrue(ok('Brandenburg Concerto No. 3 in G: I', 'Orchestra - Topic', 'Composer: Johann Sebastian Bach', *bach))
        self.assertFalse(ok('Brandenburg Concerto No. 3: Allegro', 'Classical Archive - Topic', 'Performed by the orchestra', *bach))
        self.assertFalse(ok('Brandenburg Concerto No. 5: 3. Allegro', 'Orchestra - Topic', 'Bach', *bach))
        self.assertFalse(ok('Brandenburg Concerto No. 3 (Music Box)', 'Orchestra - Topic', 'Bach', *bach))
        new_world = ('Antonín Dvořák', 'Symphony No. 9 "From the New World"')
        self.assertTrue(ok('Symphony No. 9 in E Minor, Op. 95, B. 178 "From the New World": II. Largo', 'Orchestra - Topic', 'Composer: Antonín Dvořák', *new_world))
        self.assertTrue(ok('Main Title (Theme From "Jaws")', 'John Williams - Topic', '', 'John Williams', 'Jaws: Main Title'))
        self.assertFalse(ok('Time', 'Orchestra - Topic', 'Hans Zimmer', 'Hans Zimmer', 'Time'))

    def test_aliases_find_other_names_and_titles(self):
        def item(title, channel):
            return {'snippet': {'title': title, 'channelTitle': channel}}
        self.assertEqual(p.best_score(item('Changes', '2Pac - Topic'), 'Tupac Shakur', 'Changes'), 100)
        self.assertEqual(p.best_score(item('Changes', 'David Bowie - Topic'), 'Tupac Shakur', 'Changes'), 0)
        self.assertTrue(p.matches_song('54-46 Was My Number', "54-46 That's My Number"))
        self.assertEqual(p.search_query('Ryuichi Sakamoto', 'Riot in Lagos'), '坂本龍一 Riot in Lagos')
        self.assertEqual(p.search_query('Tupac Shakur', 'Changes'), 'Tupac Shakur Changes')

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
            return {'items': [{'id': 'topic', 'snippet': {'title': 'Brandenburg Concerto No. 3: Allegro',
                               'channelTitle': 'Bach - Topic', 'description': 'Johann Sebastian Bach'},
                               'status': {'privacyStatus': 'public', 'embeddable': True},
                               'contentDetails': {}}]}
        p.resolve('classical', 'key', request)
        self.assertEqual(p.read_csv(self.data / 'classical.csv')[0]['video_id'], 'topic')

    def test_playlist_rows_have_unique_artists_and_reasons(self):
        for room in p.ROOMS[1:]:
            rows = p.read_csv(Path(__file__).resolve().parent.parent / 'data/playlists' / (room + '.csv'))
            self.assertEqual(len(rows), 30, room)
            self.assertEqual(len({r['artist_id'] for r in rows}), 30, room)
            self.assertTrue(all(r['title'] and r['year'] for r in rows), room)
            # 理由は空でもよいが、名前と曲名だけを入れ替えた使い回しは認めない
            whys = [r['why'].replace(r['artist'], '').replace(r['title'], '') for r in rows if r['why']]
            self.assertEqual(len(set(whys)), len(whys), room)

    def test_api_refusal_keeps_earlier_results(self):
        self.save([{'artist_id': str(i), 'artist': 'Artist', 'title': 'Song'} for i in range(3)])
        calls = []
        def request(resource, params, key):
            calls.append(resource)
            if len(calls) > 2: raise RuntimeError('断られた')
            if resource == 'search':
                return {'items': [{'id': {'videoId': 'v1'}, 'snippet': {'channelTitle': 'Artist - Topic', 'title': 'Song'}}]}
            return {'items': [{'id': 'v1', 'status': {'privacyStatus': 'public', 'embeddable': True}, 'contentDetails': {}}]}
        p.resolve('rock', 'key', request)
        rows = p.read_csv(self.data / 'rock.csv')
        self.assertEqual([r['video_id'] for r in rows], ['v1', '', ''])
        self.assertEqual(rows[1]['checked'], '')


if __name__ == '__main__': unittest.main()
