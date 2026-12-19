"""Tests for data/mlb_api.py. Boxscores are fabricated in the shape of a real statsapi.mlb.com boxscore; the network is mocked."""
import datetime as dt
import json
import pathlib
import sys
import tempfile
import unittest
import urllib.parse

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / 'data'))
import mlb_api as m  # noqa: E402


def pos(a):
    return {'abbreviation': a}


def bat(**k):
    base = dict(atBats=0, hits=0, doubles=0, triples=0, homeRuns=0, runs=0, rbi=0, baseOnBalls=0, intentionalWalks=0, hitByPitch=0,
                strikeOuts=0, stolenBases=0, caughtStealing=0, sacFlies=0, sacBunts=0, groundIntoDoublePlay=0, plateAppearances=0, gamesPlayed=1)
    base.update(k)
    return base


def pit(**k):
    base = dict(outs=0, inningsPitched='0.0', wins=0, losses=0, saves=0, holds=0, blownSaves=0, completeGames=0, shutouts=0, strikeOuts=0,
                hits=0, runs=0, earnedRuns=0, baseOnBalls=0, hitBatsmen=0, homeRuns=0, wildPitches=0, balks=0, gamesStarted=0, battersFaced=3)
    base.update(k)
    return base


def player(pid, name, position, batting=None, pitching=None, all_pos=None):
    return {'person': {'id': pid, 'fullName': name}, 'position': pos(position), 'allPositions': [pos(a) for a in (all_pos or [position])],
            'stats': {'batting': batting or {}, 'pitching': pitching or {}}}


def side(abbr, specs, fillers=9, base=1):
    """A team box: `specs` are explicit players; fillers pad the lineup so the shape check passes."""
    players, batters, pitchers = {}, [], []
    for s in specs:
        p = player(s['id'], s['name'], s['pos'], s.get('bat'), s.get('pit'), s.get('all'))
        players['ID%d' % s['id']] = p
        if s.get('in_bat', 'bat' in s):
            batters.append(s['id'])
        if s.get('in_pit', 'pit' in s):
            pitchers.append(s['id'])
    for i in range(fillers):
        pid = base * 1000 + i
        players['ID%d' % pid] = player(pid, 'Filler %d' % pid, ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH'][i], bat(atBats=4, plateAppearances=4))
        batters.append(pid)
    fp = base * 1000 + 500
    players['ID%d' % fp] = player(fp, 'Filler Arm %d' % fp, 'P', None, pit(outs=3, inningsPitched='1.0'))
    pitchers.append(fp)
    bench = 7000 + base
    players['ID%d' % bench] = player(bench, 'Bench Guy', 'OF', bat(gamesPlayed=0))      # on the roster, did not play
    return {'team': {'abbreviation': abbr}, 'players': players, 'batters': batters, 'pitchers': pitchers, 'bench': [bench]}


def box(home, away):
    return {'teams': {'home': home, 'away': away}}


SP = dict(id=100, name='Sam Starter', pos='P', pit=pit(outs=21, inningsPitched='7.0', gamesStarted=1, earnedRuns=3, strikeOuts=9, hits=5, baseOnBalls=1, hitBatsmen=1, wins=1))
CLOSER = dict(id=101, name='Cory Closer', pos='P', pit=pit(outs=3, inningsPitched='1.0', saves=1, strikeOuts=2))
SETUP = dict(id=102, name='Seth Setup', pos='P', pit=pit(outs=4, inningsPitched='1.1', holds=1, blownSaves=1))
SHORT = dict(id=103, name='Shorty Start', pos='P', pit=pit(outs=17, inningsPitched='5.2', gamesStarted=1, earnedRuns=1))
SLUGGER = dict(id=200, name='Hank Slugger', pos='1B', bat=bat(atBats=4, hits=2, doubles=1, homeRuns=1, runs=2, rbi=3, baseOnBalls=1, plateAppearances=5, strikeOuts=1), all=['1B'])
SHORTSTOP = dict(id=201, name='Sal Shortstop', pos='SS', bat=bat(atBats=3, hits=1, stolenBases=1, plateAppearances=3), all=['SS'])
TWOWAY = dict(id=300, name='Dual Threat', pos='DH', bat=bat(atBats=4, hits=1, homeRuns=1, runs=1, rbi=1, plateAppearances=4), all=['DH', 'P'],
              pit=pit(outs=18, inningsPitched='6.0', gamesStarted=1, earnedRuns=2, strikeOuts=8), in_bat=True, in_pit=True)
PINCH = dict(id=202, name='Pinch Hitter', pos='PH', bat=bat(atBats=1, hits=1, plateAppearances=1), all=['PH'])
NOHIT = dict(id=104, name='Nolan Nohit', pos='P', pit=pit(outs=27, inningsPitched='9.0', gamesStarted=1, completeGames=1, shutouts=1, strikeOuts=11, battersFaced=29))


def parsed(home_specs, away_specs=()):
    return m.parse_game(box(side('LAD', home_specs, base=1), side('SD', away_specs, base=2)))


class ParseGame(unittest.TestCase):
    def test_hitter_line_and_positions(self):
        p = parsed([SLUGGER, SHORTSTOP, PINCH])
        h = p['200']
        self.assertEqual((h['t'], h['n'], h['pos']), ('LAD', 'Hank Slugger', ['1B']))
        self.assertEqual({k: h['b'][k] for k in ('G', 'AB', 'H', '2B', 'HR', 'R', 'RBI', 'BB', 'PA', 'SO')},
                         dict(G=1, AB=4, H=2, **{'2B': 1}, HR=1, R=2, RBI=3, BB=1, PA=5, SO=1))
        self.assertEqual(p['201']['b']['SB'], 1)
        self.assertEqual(p['202']['pos'], [])                      # pinch hitter: batted, no fielding position
        self.assertEqual(p['202']['b']['H'], 1)

    def test_bench_player_who_did_not_play_is_excluded(self):
        self.assertNotIn('7001', parsed([SLUGGER]))

    def test_pitcher_derived_stats(self):
        p = parsed([SP, CLOSER, SETUP, SHORT, NOHIT])
        sp = p['100']['p']
        self.assertEqual((sp['IPO'], sp['GS'], sp['ER'], sp['K'], sp['W'], sp['HBP'], sp['QS']), (21, 1, 3, 9, 1, 1, 1))
        self.assertNotIn('QS', p['103']['p'])                       # 5.2 IP is not a quality start
        self.assertEqual(p['101']['p']['SV'], 1)
        self.assertEqual((p['102']['p']['HLD'], p['102']['p']['BS'], p['102']['p']['IPO']), (1, 1, 4))
        nh = p['104']['p']
        self.assertEqual((nh['NH'], nh['CG'], nh['SHO'], nh['QS']), (1, 1, 1, 1))
        self.assertNotIn('b', p['100'])                             # pitchers do not get a batting line

    def test_quality_start_needs_three_or_fewer_earned_runs(self):
        bad = dict(SP, id=105, pit=pit(outs=21, gamesStarted=1, earnedRuns=4))
        self.assertNotIn('QS', parsed([bad])['105']['p'])

    def test_two_way_player_gets_both_lines(self):
        t = parsed([TWOWAY])['300']
        self.assertEqual(t['pos'], ['DH'])                          # the P stint is not a fielding position
        self.assertEqual((t['b']['HR'], t['p']['K'], t['p']['QS']), (1, 8, 1))

    def test_shape_check_rejects_empty_or_changed_boxscores(self):
        with self.assertRaises(m.ShapeError):
            m.check_shape(m.parse_game({'teams': {'home': {'team': {'abbreviation': 'X'}}, 'away': {}}}), 1)
        m.check_shape(parsed([SLUGGER, SP]), 2)                     # a normal game passes

    def test_doubleheader_merge_adds_up_and_counts_games_per_position(self):
        day = {}
        m.merge_day(day, parsed([SLUGGER]))
        m.merge_day(day, parsed([SLUGGER]))
        self.assertEqual((day['200']['b']['G'], day['200']['b']['HR'], day['200']['pos']), (2, 2, ['1B', '1B']))


# ---------------------------------------------------------------- mocked API
class FakeApi:
    """Serves a schedule of games and boxscores; counts boxscore calls."""

    def __init__(self, games):                       # games: [(date, pk, state, type, home_specs, away_specs)]
        self.games, self.calls, self.fail = games, [], set()

    def __call__(self, url, *a, **k):
        u = urllib.parse.urlparse(url)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
        self.calls.append(u.path + ('?' + u.query if u.query else ''))
        if u.path.endswith('/schedule'):
            dates = {}
            for date, pk, state, gtype, *_ in self.games:
                if q['startDate'] <= date <= q['endDate']:
                    dates.setdefault(date, []).append({'gamePk': pk, 'gameType': gtype, 'officialDate': date,
                                                       'status': {'abstractGameState': state, 'codedGameState': 'F' if state == 'Final' else 'P'}})
            return {'dates': [{'date': d, 'games': g} for d, g in sorted(dates.items())]}
        if u.path.endswith('/boxscore'):
            pk = int(u.path.split('/')[-2])
            if pk in self.fail:
                raise OSError('boom')
            g = next(x for x in self.games if x[1] == pk)
            return box(side('LAD', g[4], base=1), side('SD', g[5], base=2))
        if u.path.endswith('/teams'):
            return {'teams': [{'id': 119, 'name': 'Los Angeles Dodgers', 'abbreviation': 'LAD', 'league': {'name': 'National League'}, 'division': {'name': 'National League West'}},
                              {'id': 135, 'name': 'San Diego Padres', 'abbreviation': 'SD', 'league': {'name': 'National League'}, 'division': {'name': 'National League West'}}]}
        if u.path.endswith('/standings'):
            return {'records': [{'teamRecords': [{'team': {'id': 119}, 'wins': 100, 'losses': 62}, {'team': {'id': 135}, 'wins': 90, 'losses': 72}]}]}
        if u.path.endswith('/people'):
            return {'people': [{'id': 200, 'fullName': 'Hank Slugger', 'birthDate': '1995-06-01', 'batSide': {'code': 'R'}, 'pitchHand': {'code': 'R'}, 'currentTeam': {'id': 135}}]}
        if u.path.endswith('/roster'):
            if '/119/' in u.path:
                return {'roster': [{'person': {'id': 201}, 'status': {'code': 'D15'}}, {'person': {'id': 100}, 'status': {'code': 'A'}}]}
            return {'roster': [{'person': {'id': 200}, 'status': {'code': 'A'}}]}
        raise AssertionError('unexpected url ' + url)


def silent(*a, **k):
    pass


class Sync(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.docs = pathlib.Path(self.tmp.name)
        self._orig = m.fetch_json

    def tearDown(self):
        m.fetch_json = self._orig
        self.tmp.cleanup()

    def games(self):
        return [('2027-04-01', 1, 'Final', 'R', [SLUGGER, SP], [SHORTSTOP, CLOSER]),
                ('2027-04-02', 2, 'Final', 'R', [SLUGGER, SHORT], [SHORTSTOP, SETUP]),
                ('2027-04-02', 3, 'Preview', 'R', [SLUGGER], []),                       # not finished: ignored
                ('2027-03-10', 4, 'Final', 'S', [SLUGGER], [])]                         # spring training: ignored

    def test_fetches_finished_regular_season_games_only_then_skips_old_days(self):
        api = FakeApi(self.games())
        m.fetch_json = api
        w, f = m.sync_logs(2027, dt.date(2027, 4, 3), self.docs, silent, pause=0)
        self.assertEqual((w, f), (['2027-04-01', '2027-04-02'], []))
        day = json.loads((self.docs / 'daily/2027/2027-04-02.json').read_text())
        self.assertEqual(day['games'], 1)
        self.assertIn('103', day['players'])
        first = sum(1 for c in api.calls if 'boxscore' in c)
        self.assertEqual(first, 2)
        # a week later only the last two days are re-fetched, and 04-01 (already on disk, older) is left alone
        api.calls.clear()
        m.sync_logs(2027, dt.date(2027, 4, 10), self.docs, silent, pause=0)
        self.assertEqual(sum(1 for c in api.calls if 'boxscore' in c), 0)
        api.calls.clear()
        m.sync_logs(2027, dt.date(2027, 4, 3), self.docs, silent, pause=0)               # within two days: refetch 04-02 (and 04-01)
        self.assertEqual(sum(1 for c in api.calls if 'boxscore' in c), 2)

    def test_a_failed_game_leaves_its_day_unwritten_for_next_time(self):
        api = FakeApi(self.games())
        api.fail = {2}
        m.fetch_json = api
        w, f = m.sync_logs(2027, dt.date(2027, 4, 3), self.docs, silent, pause=0)
        self.assertEqual((w, f), (['2027-04-01'], ['2027-04-02']))
        self.assertFalse((self.docs / 'daily/2027/2027-04-02.json').exists())

    def test_index_only_changes_when_days_change(self):
        m.fetch_json = FakeApi(self.games())
        m.sync_logs(2027, dt.date(2027, 4, 3), self.docs, silent, pause=0)
        s = m.write_index(self.docs)
        self.assertEqual(s, {'2027': {'first': '2027-04-01', 'last': '2027-04-02', 'days': 2}})
        stamp = json.loads((self.docs / 'daily/index.json').read_text())['updated']
        m.write_index(self.docs)
        self.assertEqual(json.loads((self.docs / 'daily/index.json').read_text())['updated'], stamp)

    def write_season(self, year, games):
        m.fetch_json = FakeApi(games)
        m.sync_logs(year, dt.date(year, 10, 20), self.docs, silent, pause=0)

    def test_pool_uses_last_season_as_basis_and_this_season_as_current(self):
        self.write_season(2026, [('2026-05-01', 10, 'Final', 'R', [SLUGGER, SP, TWOWAY], [SHORTSTOP, CLOSER])] +
                          [('2026-05-%02d' % d, 20 + d, 'Final', 'R', [dict(SLUGGER, bat=bat(atBats=4, hits=1, plateAppearances=4))], []) for d in range(2, 30)])
        ss = dict(SHORTSTOP, bat=bat(atBats=12, hits=3, stolenBases=1, plateAppearances=12))      # enough at-bats to qualify for the pool
        tw = dict(TWOWAY, bat=bat(atBats=12, hits=4, homeRuns=1, runs=2, rbi=2, plateAppearances=13))
        self.write_season(2027, [('2027-04-01', 1, 'Final', 'R', [SLUGGER, SP, tw], [ss, CLOSER])])
        api = FakeApi([])
        m.fetch_json = api
        m.run(2027, dt.date(2027, 4, 2), self.docs, fetch=True, log=silent, basis=True)
        pool = json.loads((self.docs / 'mlb-2027.json').read_text())
        self.assertEqual(pool, json.loads((self.docs / 'mlb-latest.json').read_text()))
        by = {p['id']: p for p in pool['players']}
        s = by['mlb200']
        self.assertEqual((s['name'], s['pos'], s['team'], s['born'], s['bats']), ('Hank Slugger', '1B', 'SD', 1995, 'R'))   # team from the 40-man roster
        self.assertEqual(s['bat']['G'], 29)                                          # 2026 basis: 1 + 28 games
        self.assertEqual(s['cur']['bat']['HR'], 1)                                   # 2027 to date
        self.assertEqual(s['gpPrev'], {'1B': 29})
        self.assertEqual(s['gp'], {'1B': 1})
        self.assertEqual(by['mlb201']['cur']['bat']['SB'], 1)
        self.assertTrue(by['mlb201']['inj'])                                         # on the injured list (status D15) per the 40-man roster
        self.assertEqual(by['mlb201']['team'], 'LAD')
        self.assertNotIn('inj', by['mlb200'])
        # two-way player is split into separate hitter and pitcher entries
        self.assertIn('mlb300-b', by)
        self.assertIn('mlb300-p', by)
        self.assertEqual(by['mlb300-p']['pos'], 'SP')
        self.assertEqual(by['mlb300-p']['pit']['QS'], 1)
        self.assertEqual(by['mlb300-p']['pit']['IP'], 6.0)
        self.assertEqual(by['mlb300-b']['pos'], 'DH')
        self.assertEqual(pool['meta']['basisSeason'], 2026)
        self.assertEqual(pool['meta']['asOf'], '2027-04-01')
        self.assertEqual([t['abbr'] for t in pool['teams']], ['LAD', 'SD'])
        self.assertEqual(pool['teams'][0]['w'], 100)

    def test_pool_still_builds_when_optional_lookups_fail(self):
        self.write_season(2027, [('2027-04-01', 1, 'Final', 'R', [SLUGGER, SP], [SHORTSTOP, CLOSER])])
        inner = FakeApi([])

        def flaky(url, *a, **k):
            if any(x in url for x in ('/people', '/roster', '/standings', '/teams?')):
                raise OSError('down')
            return inner(url)
        m.fetch_json = flaky
        m.run(2027, dt.date(2027, 4, 2), self.docs, fetch=True, log=silent, basis=False)
        pool = json.loads((self.docs / 'mlb-2027.json').read_text())
        by = {p['id']: p for p in pool['players']}
        self.assertEqual((by['mlb100']['name'], by['mlb100']['team']), ('Sam Starter', 'LAD'))      # name and team from the boxscore itself
        self.assertEqual({t['abbr'] for t in pool['teams']}, {'LAD', 'SD'})

    def test_preseason_pool_is_just_last_season(self):
        self.write_season(2026, [('2026-05-01', 10, 'Final', 'R', [SLUGGER, SP], [SHORTSTOP, CLOSER])])
        m.fetch_json = FakeApi([])
        m.run(2027, dt.date(2026, 12, 19), self.docs, fetch=False, log=silent, basis=True)
        pool = json.loads((self.docs / 'mlb-2027.json').read_text())
        self.assertEqual(pool['meta']['asOf'], 'preseason')
        for p in pool['players']:
            self.assertNotIn('cur', p)

    def test_default_season_rolls_over_in_october(self):
        self.assertEqual(m.default_season(dt.date(2027, 9, 30)), 2027)
        self.assertEqual(m.default_season(dt.date(2027, 10, 1)), 2028)
        self.assertEqual(m.default_season(dt.date(2026, 12, 19)), 2027)


if __name__ == '__main__':
    unittest.main()
