"""Build mlb-2025.json (teams, players, positions, season stats) from the Lahman Baseball Database.

Source: Lahman database as bundled in the `pylahman` PyPI package (parquet files).
Usage:  pip install pylahman pandas pyarrow
        python3 data/build_mlb_data.py [season] [out.json]
Defaults: the latest season in the data, written to docs/mlb-<season>.json
"""
import sys, json, pathlib, importlib.util
import pandas as pd

spec = importlib.util.find_spec('pylahman')
if spec is None: sys.exit('pylahman is not installed: pip install pylahman pandas pyarrow')
src = str(pathlib.Path(spec.origin).parent / 'data') + '/'
YEAR = int(sys.argv[1]) if len(sys.argv) > 1 else int(pd.read_parquet(src + 'Batting.parquet').yearID.max())
out = sys.argv[2] if len(sys.argv) > 2 else str(pathlib.Path(__file__).resolve().parent.parent / 'docs' / ('mlb-%d.json' % YEAR))
MIN_AB, MIN_OUTS, MIN_POS_GAMES = 100, 90, 1       # keep hitters with 100+ AB, pitchers with 30+ IP

ABBR = {'CHA': 'CWS', 'CHN': 'CHC', 'KCA': 'KC', 'LAN': 'LAD', 'NYA': 'NYY', 'NYN': 'NYM', 'SDN': 'SD',
        'SFN': 'SF', 'SLN': 'STL', 'TBA': 'TB', 'WAS': 'WSH'}
ab = lambda t: ABBR.get(t, t)

rd = lambda n: pd.read_parquet(src + n + '.parquet')
bat, pit, app, ppl, tms = rd('Batting'), rd('Pitching'), rd('Appearances'), rd('People'), rd('Teams')
bat, pit, app, tms = [d[d.yearID == YEAR].copy() for d in (bat, pit, app, tms)]
ppl = ppl.set_index('playerID')

teams = [{'abbr': ab(r.teamID), 'name': r['name'], 'lg': r.lgID, 'div': r.divID, 'w': int(r.W), 'l': int(r.L)} for _, r in tms.iterrows()]
teams.sort(key=lambda t: (t['lg'], t['div'], -t['w']))

def last_team(df):                              # team of the player's last stint of the season
    return df.sort_values('stint').groupby('playerID').teamID.last().map(ab).to_dict()

BAT_COLS = ['G', 'AB', 'R', 'H', '2B', '3B', 'HR', 'RBI', 'SB', 'CS', 'BB', 'SO', 'IBB', 'HBP', 'SH', 'SF', 'GIDP']
bsum = bat.groupby('playerID')[BAT_COLS].sum(min_count=1).fillna(0)
bteam = last_team(bat)
psum = pit.groupby('playerID')[['G', 'GS', 'W', 'L', 'CG', 'SHO', 'SV', 'IPOuts', 'H', 'ER', 'HR', 'BB', 'SO', 'IBB', 'WP', 'HBP', 'BK', 'R']].sum(min_count=1).fillna(0)
pteam = last_team(pit)
POSCOLS = {'C': 'G_c', '1B': 'G_1b', '2B': 'G_2b', '3B': 'G_3b', 'SS': 'G_ss', 'LF': 'G_lf', 'CF': 'G_cf', 'RF': 'G_rf', 'OF': 'G_of', 'DH': 'G_dh'}
asum = app.groupby('playerID')[list(POSCOLS.values())].sum(min_count=1).fillna(0)

def person(pid):
    r = ppl.loc[pid]
    first, last = (r.nameFirst or '').strip(), (r.nameLast or '').strip()
    return {'name': (first + ' ' + last).strip(), 'born': None if pd.isna(r.birthYear) else int(r.birthYear),
            'bats': r.bats if isinstance(r.bats, str) else '', 'throws': r.throws if isinstance(r.throws, str) else ''}

def clean(d):                                   # integers where whole, drop zeros to keep the file small
    o = {}
    for k, v in d.items():
        v = float(v)
        if v == 0: continue
        o[k] = int(v) if v == int(v) else round(v, 4)
    return o

hitters, pitchers = {}, {}
for pid, r in bsum.iterrows():
    if r.AB < MIN_AB: continue
    g = {p: int(asum.loc[pid, c]) if pid in asum.index else 0 for p, c in POSCOLS.items()}
    fielding = {p: n for p, n in g.items() if p not in ('DH', 'LF', 'CF', 'RF') and n > 0}      # OF counted once, as OF
    primary = max(fielding, key=fielding.get) if fielding else 'DH'
    if g['DH'] > fielding.get(primary, 0): primary = 'DH'
    line = {k: r[k] for k in BAT_COLS}
    line['PA'] = r.AB + r.BB + r.HBP + r.SF + r.SH
    hitters[pid] = {'pos': primary, 'gp': {p: n for p, n in g.items() if n > 0}, 'team': bteam.get(pid, ''), 'bat': clean(line)}

for pid, r in psum.iterrows():
    if r.IPOuts < MIN_OUTS: continue
    sp = r.GS >= 0.5 * r.G
    line = {k: r[k] for k in ['G', 'GS', 'W', 'L', 'CG', 'SHO', 'SV', 'H', 'ER', 'HR', 'BB', 'HBP', 'WP', 'BK', 'R']}
    line['K'] = r.SO
    line['IP'] = round(r.IPOuts / 3, 4)
    pitchers[pid] = {'pos': 'SP' if sp else 'RP', 'gp': {'SP': int(r.GS), 'RP': int(r.G - r.GS)}, 'team': pteam.get(pid, ''), 'pit': clean(line)}

players = []
for pid in sorted(set(hitters) | set(pitchers)):
    p = person(pid); both = pid in hitters and pid in pitchers
    for kind, table in (('b', hitters), ('p', pitchers)):
        if pid not in table: continue
        e = table[pid]
        rec = {'id': pid + ('-' + kind if both else ''), 'name': p['name'] + (' (' + ('H' if kind == 'b' else 'P') + ')' if both else ''),
               'team': e['team'], 'pos': e['pos'], 'gp': e['gp'], 'born': p['born'], 'bats': p['bats'], 'throws': p['throws']}
        rec['bat' if kind == 'b' else 'pit'] = e['bat' if kind == 'b' else 'pit']
        players.append(rec)

meta = {'season': YEAR, 'source': 'Lahman Baseball Database (SABR), via the pylahman package', 'asOf': 'end of ' + str(YEAR) + ' regular season',
        'notInData': ['P_HLD', 'P_SVH', 'P_BS', 'P_QS', 'P_NH'],
        'filters': 'hitters with 100+ AB, pitchers with 30+ IP', 'players': len(players)}
with open(out, 'w') as f:
    f.write('{"meta":' + json.dumps(meta) + ',\n"teams":' + json.dumps(teams, separators=(',', ':')) + ',\n"players":[\n')
    f.write(',\n'.join(json.dumps(p, separators=(',', ':'), ensure_ascii=False) for p in players))
    f.write('\n]}\n')
print(len(players), 'players:', sum(1 for p in players if 'bat' in p), 'hitters,', sum(1 for p in players if 'pit' in p), 'pitchers;', len(teams), 'teams')
