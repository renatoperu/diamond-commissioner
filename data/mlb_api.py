#!/usr/bin/env python3
"""Daily MLB data updater for Diamond Commissioner (standard library only).

Reads MLB's free Stats API (statsapi.mlb.com) and writes static files the web app loads:

  docs/daily/<year>/<date>.json   one file per game day: every player's stat line that day
  docs/daily/index.json           which days are available, per season
  docs/mlb-<season>.json          player pool for the season (also copied to docs/mlb-latest.json)

The player pool is built from the daily files, so there is a single source of truth:
  * "cur"  = season-to-date lines of the pool's season
  * "bat"/"pit" = full lines of the previous season (used for rankings and position eligibility)
Quality starts and no-hitters are derived from the boxscores; holds and blown saves come straight from them.

Usage:
  python3 data/mlb_api.py update                 # sync new game days, rebuild the pool
  python3 data/mlb_api.py update --season 2027   # force a season (default: next season from October on)
  python3 data/mlb_api.py update --no-fetch      # rebuild the pool from the files already on disk

The first run for a new season also downloads the whole previous season (about 2,400 boxscores,
roughly 15 to 25 minutes). Later runs only fetch the last few days.
"""
import argparse
import calendar
import collections
import datetime as dt
import json
import pathlib
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
DOCS = ROOT / 'docs'
API = 'https://statsapi.mlb.com/api/v1'
UA = 'diamond-commissioner/1.0 (personal fantasy league tool)'
ET = ZoneInfo('America/New_York')

# raw stat name used by the app  ->  field name in the boxscore (checked against a real boxscore)
BAT_KEYS = {'AB': 'atBats', 'H': 'hits', '2B': 'doubles', '3B': 'triples', 'HR': 'homeRuns', 'R': 'runs', 'RBI': 'rbi',
            'BB': 'baseOnBalls', 'IBB': 'intentionalWalks', 'HBP': 'hitByPitch', 'SO': 'strikeOuts', 'SB': 'stolenBases',
            'CS': 'caughtStealing', 'SF': 'sacFlies', 'SH': 'sacBunts', 'GIDP': 'groundIntoDoublePlay', 'PA': 'plateAppearances'}
PIT_KEYS = {'W': 'wins', 'L': 'losses', 'SV': 'saves', 'HLD': 'holds', 'BS': 'blownSaves', 'CG': 'completeGames',
            'SHO': 'shutouts', 'K': 'strikeOuts', 'H': 'hits', 'R': 'runs', 'ER': 'earnedRuns', 'BB': 'baseOnBalls',
            'HBP': 'hitBatsmen', 'HR': 'homeRuns', 'WP': 'wildPitches', 'BK': 'balks', 'GS': 'gamesStarted'}
FIELD_POS = ['C', '1B', '2B', '3B', 'SS', 'LF', 'CF', 'RF', 'DH']
NOT_POS = ('P', 'PH', 'PR')
IL_CODES = {'D7', 'D10', 'D15', 'D60'}
MIN_BASIS_AB, MIN_BASIS_OUTS, MIN_CUR_AB, MIN_CUR_OUTS = 100, 90, 10, 15


class ShapeError(Exception):
    """The API answered, but not in the shape this script expects. Nothing gets written."""


# ---------------------------------------------------------------- HTTP
def fetch_json(url, retries=5, pause=1.0):
    last = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA, 'Accept': 'application/json'})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            last = e
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            last = e
        time.sleep(pause * 2 ** attempt)
    raise last


def api(path, **params):
    q = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
    return fetch_json(API + path + ('?' + q if q else ''))


# ---------------------------------------------------------------- small helpers
def num(d, k):
    try:
        return int(float((d or {}).get(k) or 0))
    except (TypeError, ValueError):
        return 0


def clean(d):
    return {k: v for k, v in d.items() if v}


def ip_to_outs(s):
    try:
        whole, _, frac = str(s).partition('.')
        return int(whole) * 3 + int(frac or 0)
    except ValueError:
        return 0


def positions_of(pl):
    out = []
    for p in (pl.get('allPositions') or [pl.get('position') or {}]):
        a = (p or {}).get('abbreviation')
        if a and a not in out:
            out.append(a)
    return out


def utc_now():
    return dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def default_season(today):
    return today.year + (1 if today.month >= 10 else 0)


# ---------------------------------------------------------------- boxscore -> per-player day lines
def parse_game(box):
    """One boxscore -> {playerId: {'n': name, 't': team, 'pos': [positions], 'b': {...}, 'p': {...}}}."""
    out = {}
    teams = box.get('teams') or {}
    for side in ('home', 'away'):
        t = teams.get(side) or {}
        abbr = (t.get('team') or {}).get('abbreviation') or ''
        batters = {str(x) for x in (t.get('batters') or [])}
        pitchers = {str(x) for x in (t.get('pitchers') or [])}
        for key, pl in (t.get('players') or {}).items():
            person = pl.get('person') or {}
            pid = str(person.get('id') or key.replace('ID', ''))
            st = pl.get('stats') or {}
            bst, pst = st.get('batting') or {}, st.get('pitching') or {}
            e = {'n': person.get('fullName') or '', 't': abbr}

            appeared_bat = pid in batters if batters else bool(num(bst, 'plateAppearances') or num(bst, 'atBats'))
            if appeared_bat:
                poss = [p for p in positions_of(pl) if p not in NOT_POS]
                b = {k: num(bst, src) for k, src in BAT_KEYS.items()}
                if not b['PA']:
                    b['PA'] = b['AB'] + b['BB'] + b['HBP'] + b['SF'] + b['SH']
                if poss or b['PA'] or b['R'] or b['SB']:
                    b['G'] = 1
                    e['b'] = clean(b)
                    e['pos'] = poss

            appeared_pit = pid in pitchers if pitchers else bool(num(pst, 'battersFaced') or num(pst, 'outs'))
            if appeared_pit:
                outs = num(pst, 'outs') or ip_to_outs(pst.get('inningsPitched'))
                p = {k: num(pst, src) for k, src in PIT_KEYS.items()}
                p['G'] = 1
                p['IPO'] = outs
                p['QS'] = 1 if p['GS'] and outs >= 18 and p['ER'] <= 3 else 0          # 6+ IP, 3 or fewer earned runs
                p['NH'] = 1 if p['CG'] and outs >= 27 and p['H'] == 0 else 0            # complete-game no-hitter, 9+ IP
                e['p'] = clean(p)
            if 'b' in e or 'p' in e:
                out[pid] = e
    return out


def check_shape(parsed, pk):
    """A finished game must produce a lineup's worth of hitters and at least one pitcher."""
    hitters = sum(1 for e in parsed.values() if (e.get('b') or {}).get('AB'))
    pitchers = sum(1 for e in parsed.values() if 'p' in e)
    if hitters < 14 or pitchers < 2:
        raise ShapeError('game %s parsed to %d hitters and %d pitchers; the boxscore format may have changed' % (pk, hitters, pitchers))


def merge_day(day, parsed):
    """Add one game to a day's player map (doubleheaders add up; 'pos' keeps one entry per game)."""
    for pid, e in parsed.items():
        cur = day.get(pid)
        if cur is None:
            day[pid] = e
            continue
        cur['t'] = e.get('t') or cur.get('t')
        for side in ('b', 'p'):
            if side in e:
                tgt = cur.setdefault(side, {})
                for k, v in e[side].items():
                    tgt[k] = tgt.get(k, 0) + v
        cur['pos'] = cur.get('pos', []) + e.get('pos', [])


# ---------------------------------------------------------------- schedule and daily files
def daily_path(date, docs=None):
    return (docs or DOCS) / 'daily' / date[:4] / (date + '.json')


def final_games(start, end):
    """[(officialDate, gamePk)] of finished regular-season games in the date range."""
    data = api('/schedule', sportId=1, startDate=start, endDate=end, gameType='R')
    games = []
    for d in data.get('dates') or []:
        for g in d.get('games') or []:
            st = g.get('status') or {}
            if g.get('gameType', 'R') != 'R':
                continue
            if st.get('abstractGameState') == 'Final' or st.get('codedGameState') == 'F':
                games.append((g.get('officialDate') or d.get('date'), g['gamePk']))
    return games


def sync_logs(year, today, docs=None, log=print, refetch_days=2, pause=0.1, max_games=None):
    """Download any missing game days of `year` (and re-download the last few days). Returns (written, failed_dates)."""
    docs = docs or DOCS
    by_date = collections.defaultdict(list)
    for m in range(3, 11):
        first = dt.date(year, m, 1)
        if first > today:
            break
        last = min(dt.date(year, m, calendar.monthrange(year, m)[1]), today)
        for date, pk in final_games(first.isoformat(), last.isoformat()):
            by_date[date].append(pk)
    cutoff = (today - dt.timedelta(days=refetch_days)).isoformat()
    todo = [d for d in sorted(by_date) if d >= cutoff or not daily_path(d, docs).exists()]
    total = sum(len(by_date[d]) for d in todo)
    log('%d: %d game days with finished games, %d to fetch (%d games)' % (year, len(by_date), len(todo), total))
    written, failed, done = [], [], 0
    for date in todo:
        day, ok = {}, True
        for pk in by_date[date]:
            if max_games is not None and done >= max_games:
                ok = False
                break
            try:
                parsed = parse_game(fetch_json('%s/game/%s/boxscore' % (API, pk)))
                check_shape(parsed, pk)
                merge_day(day, parsed)
            except ShapeError:
                raise
            except Exception as ex:                       # network trouble: leave this day for the next run
                log('  game %s (%s) failed: %s' % (pk, date, ex))
                ok = False
                break
            done += 1
            if done % 50 == 0:
                log('  %d/%d games' % (done, total))
            time.sleep(pause)
        if not ok:
            failed.append(date)
            continue
        path = daily_path(date, docs)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'date': date, 'games': len(by_date[date]), 'players': day}, separators=(',', ':'), sort_keys=True, ensure_ascii=False))
        written.append(date)
    return written, failed


def write_index(docs=None):
    docs = docs or DOCS
    seasons = {}
    for ydir in sorted((docs / 'daily').glob('[0-9][0-9][0-9][0-9]')):
        dates = sorted(p.stem for p in ydir.glob('*.json'))
        if dates:
            seasons[ydir.name] = {'first': dates[0], 'last': dates[-1], 'days': len(dates)}
    path = docs / 'daily' / 'index.json'
    old = json.loads(path.read_text()) if path.exists() else {}
    if old.get('seasons') != seasons:                       # only touch the file when something changed
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps({'updated': utc_now(), 'seasons': seasons}, indent=1))
    return seasons


# ---------------------------------------------------------------- season sums
def load_days(year, docs=None):
    docs = docs or DOCS
    return [json.loads(p.read_text()) for p in sorted((docs / 'daily' / str(year)).glob('*.json'))]


def sum_days(days):
    acc = {}
    for day in days:
        for pid, e in day['players'].items():
            s = acc.setdefault(pid, {'name': '', 'team': '', 'bat': collections.Counter(), 'pit': collections.Counter(), 'gp': collections.Counter()})
            s['name'] = e.get('n') or s['name']
            s['team'] = e.get('t') or s['team']
            for k, v in (e.get('b') or {}).items():
                s['bat'][k] += v
            for k, v in (e.get('p') or {}).items():
                s['pit'][k] += v
            for p in e.get('pos') or []:
                s['gp'][p] += 1
    return acc


def collapse_gp(counter):
    g = {p: counter[p] for p in FIELD_POS if counter.get(p)}
    of = sum(counter.get(p, 0) for p in ('LF', 'CF', 'RF', 'OF'))
    if of:
        g['OF'] = of
    return g


def bat_line(s):
    return dict(s['bat']) if s and s['bat'] else {}


def pit_line(s):
    if not s or not s['pit']:
        return {}
    p = dict(s['pit'])
    p['IP'] = round(p.pop('IPO', 0) / 3, 4)
    return clean(p)


# ---------------------------------------------------------------- optional lookups (never fatal)
def lookup_teams(season, log=print):
    try:
        out = {}
        for t in api('/teams', sportId=1, season=season).get('teams') or []:
            div = (t.get('division') or {}).get('name') or ''
            lg = (t.get('league') or {}).get('name') or ''
            if not t.get('abbreviation') or not div:
                continue
            out[t['id']] = {'abbr': t['abbreviation'], 'name': t.get('name') or t['abbreviation'],
                            'lg': 'AL' if lg.startswith('American') else 'NL' if lg.startswith('National') else '',
                            'div': div.split()[-1][:1].upper(), 'w': 0, 'l': 0}
        try:
            for rec in api('/standings', leagueId='103,104', season=season).get('records') or []:
                for tr in rec.get('teamRecords') or []:
                    tid = (tr.get('team') or {}).get('id')
                    if tid in out:
                        out[tid]['w'], out[tid]['l'] = num(tr, 'wins'), num(tr, 'losses')
        except Exception as ex:
            log('standings unavailable: %s' % ex)
        return out
    except Exception as ex:
        log('teams unavailable: %s' % ex)
        return {}


def lookup_people(pids, teams, log=print):
    out = {}
    try:
        pids = sorted(pids)
        for i in range(0, len(pids), 100):
            for p in api('/people', personIds=','.join(pids[i:i + 100]), hydrate='currentTeam').get('people') or []:
                ct = (p.get('currentTeam') or {}).get('id')
                born = (p.get('birthDate') or '')[:4]
                out[str(p.get('id'))] = {'name': p.get('fullName') or '', 'born': int(born) if born.isdigit() else None,
                                         'bats': (p.get('batSide') or {}).get('code') or '', 'throws': (p.get('pitchHand') or {}).get('code') or '',
                                         'team': teams[ct]['abbr'] if ct in teams else ''}
    except Exception as ex:
        log('player details unavailable: %s' % ex)
    return out


def lookup_rosters(teams, log=print):
    """40-man rosters: (playerId -> team abbreviation, set of injured-list playerIds)."""
    team_of, injured = {}, set()
    for tid, t in teams.items():
        try:
            for r in api('/teams/%s/roster' % tid, rosterType='40Man').get('roster') or []:
                pid = str((r.get('person') or {}).get('id'))
                team_of[pid] = t['abbr']
                if (r.get('status') or {}).get('code') in IL_CODES:
                    injured.add(pid)
        except Exception as ex:
            log('roster for team %s unavailable: %s' % (tid, ex))
    return team_of, injured


# ---------------------------------------------------------------- pool
def build_pool(season, cur_days, basis_days, teams, people, roster_team, injured):
    cur, basis = sum_days(cur_days), sum_days(basis_days)
    players, seen = [], collections.Counter()
    pids = sorted(set(cur) | set(basis))
    for pid in pids:
        c, b = cur.get(pid), basis.get(pid)
        kinds = []
        if (b and b['bat'].get('AB', 0) >= MIN_BASIS_AB) or (c and c['bat'].get('AB', 0) >= MIN_CUR_AB):
            kinds.append('b')
        if (b and b['pit'].get('IPO', 0) >= MIN_BASIS_OUTS) or (c and c['pit'].get('IPO', 0) >= MIN_CUR_OUTS):
            kinds.append('p')
        if not kinds:
            continue
        info = people.get(pid, {})
        name = info.get('name') or (c or b)['name']
        team = roster_team.get(pid) or info.get('team') or (c or b)['team']
        for kind in kinds:
            both = len(kinds) == 2
            rec = {'id': 'mlb%s%s' % (pid, '-' + kind if both else ''), 'name': name + (' (H)' if kind == 'b' and both else ' (P)' if both else ''),
                   'team': team}
            if kind == 'b':
                gp_all = (b['gp'] if b else collections.Counter()) + (c['gp'] if c else collections.Counter())
                coll = collapse_gp(gp_all)
                field = {p: coll[p] for p in ('C', '1B', '2B', '3B', 'SS', 'OF') if p in coll}
                prim = max(field, key=field.get) if field else 'DH'
                if coll.get('DH', 0) > field.get(prim, 0):
                    prim = 'DH'
                rec['pos'] = prim
                rec['gpPrev'] = collapse_gp(b['gp']) if b else {}
                rec['gp'] = collapse_gp(c['gp']) if c else {}
                rec['bat'] = bat_line(b)
                curl = bat_line(c)
            else:
                cp, bp = (c['pit'] if c else {}), (b['pit'] if b else {})
                src = cp if cp.get('G', 0) >= 5 else bp or cp
                rec['pos'] = 'SP' if src.get('GS', 0) >= 0.5 * max(src.get('G', 0), 1) and src.get('GS', 0) > 0 else 'RP'
                rec['gpPrev'] = {'SP': bp.get('GS', 0), 'RP': bp.get('G', 0) - bp.get('GS', 0)} if bp else {}
                rec['gp'] = {'SP': cp.get('GS', 0), 'RP': cp.get('G', 0) - cp.get('GS', 0)} if cp else {}
                rec['gpPrev'], rec['gp'] = clean(rec['gpPrev']), clean(rec['gp'])
                rec['pit'] = pit_line(b)
                curl = pit_line(c)
            if not rec.get('bat') and kind == 'b':
                rec.pop('bat')
            if not rec.get('pit') and kind == 'p':
                rec.pop('pit')
            if curl:
                rec['cur'] = {'bat' if kind == 'b' else 'pit': curl}
            for k in ('born', 'bats', 'throws'):
                if info.get(k):
                    rec[k] = info[k]
            if pid in injured:
                rec['inj'] = True
            rec = {k: v for k, v in rec.items() if v not in ({}, '', None)}
            players.append(rec)
            seen[kind] += 1

    team_rows = [dict(abbr=t['abbr'], name=t['name'], lg=t['lg'], div=t['div'], w=t['w'], l=t['l']) for t in teams.values()]
    team_rows.sort(key=lambda t: (t['lg'], t['div'], -t['w'], t['abbr']))
    if not team_rows:                                           # teams lookup failed: fall back to what the logs show
        seen_teams = {e['t'] for d in cur_days + basis_days for e in d['players'].values() if e.get('t')}
        team_rows = [dict(abbr=a, name=a, lg='', div='', w=0, l=0) for a in sorted(seen_teams)]
    games = sum(d.get('games', 0) for d in cur_days)
    sv = sum(s['pit'].get('SV', 0) for s in cur.values())
    hld = sum(s['pit'].get('HLD', 0) for s in cur.values())
    missing = ['P_HLD', 'P_SVH'] if games >= 50 and sv > 0 and hld == 0 else []
    meta = {'schema': 2, 'season': season, 'basisSeason': season - 1 if basis_days else None,
            'source': 'MLB Stats API (statsapi.mlb.com)', 'updated': utc_now(),
            'asOf': cur_days[-1]['date'] if cur_days else 'preseason', 'daysLoaded': len(cur_days),
            'notInData': missing, 'players': len(players),
            'filters': 'hitters with %d+ AB or pitchers with %d+ IP in %d, or any appearance this season' % (MIN_BASIS_AB, MIN_BASIS_OUTS // 3, season - 1)}
    return {'meta': meta, 'teams': team_rows, 'players': players}


def write_pool(pool, season, docs=None):
    docs = docs or DOCS
    # the file changes daily by design, but 'updated' alone should not create a commit when nothing else changed
    body = ',\n'.join(json.dumps(p, separators=(',', ':'), ensure_ascii=False, sort_keys=True) for p in pool['players'])
    text = '{"meta":' + json.dumps(pool['meta'], sort_keys=True) + ',\n"teams":' + json.dumps(pool['teams'], separators=(',', ':')) + ',\n"players":[\n' + body + '\n]}\n'
    for name in ('mlb-%d.json' % season, 'mlb-latest.json'):
        (docs / name).write_text(text)
    return len(text)


# ---------------------------------------------------------------- main
def run(season, today, docs=None, fetch=True, log=print, max_games=None, basis=True):
    docs = docs or DOCS
    failed = []
    if fetch:
        for year in ([season - 1] if basis else []) + [season]:
            if dt.date(year, 3, 1) > today:
                continue
            _, f = sync_logs(year, today, docs, log, max_games=max_games)
            failed += f
    seasons = write_index(docs)
    log('daily files: %s' % json.dumps(seasons))
    cur_days = load_days(season, docs)
    basis_days = load_days(season - 1, docs) if basis else []
    teams = lookup_teams(season, log) if fetch else {}
    pids = set()
    for d in cur_days + basis_days:
        pids.update(d['players'])
    people = lookup_people(pids, teams, log) if fetch and teams else {}
    roster_team, injured = lookup_rosters(teams, log) if fetch and teams else ({}, set())
    pool = build_pool(season, cur_days, basis_days, teams, people, roster_team, injured)
    size = write_pool(pool, season, docs)
    log('wrote mlb-%d.json and mlb-latest.json: %d players, %d bytes' % (season, len(pool['players']), size))
    return failed


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('command', choices=['update'])
    ap.add_argument('--season', type=int, help='pool season (default: this year until September, next year from October)')
    ap.add_argument('--today', help='pretend today is this date (YYYY-MM-DD), for testing')
    ap.add_argument('--no-fetch', action='store_true', help='rebuild the pool from the files on disk, no network')
    ap.add_argument('--no-basis', action='store_true', help='skip the previous season (no rankings basis)')
    ap.add_argument('--max-games', type=int, help='stop after this many boxscores (useful for a quick test)')
    a = ap.parse_args(argv)
    today = dt.date.fromisoformat(a.today) if a.today else dt.datetime.now(ET).date()
    season = a.season or default_season(today)
    print('today (ET) %s, season %d' % (today, season), flush=True)
    try:
        failed = run(season, today, fetch=not a.no_fetch, max_games=a.max_games, basis=not a.no_basis)
    except ShapeError as ex:
        print('STOPPED, nothing written for the failing day: %s' % ex, file=sys.stderr)
        return 2
    if failed:
        print('Could not fetch %d game days (will be retried next run): %s' % (len(failed), ', '.join(failed[:10])), file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
