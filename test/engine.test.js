const assert = require('assert');
global.Engine = require('../src/engine_core.js');
const E = require('../src/engine_league.js');

let passed = 0;
function t(name, fn) { try { fn(); passed++; console.log('ok   ' + name); } catch (e) { console.log('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; } }

/* ---- stat derivation ---- */
t('batting rates derive correctly', () => {
  const s = E.batStats({ AB: 400, H: 120, '2B': 20, '3B': 2, HR: 25, BB: 40, HBP: 5, SF: 5, SB: 10, CS: 4 });
  assert.strictEqual(s.B_1B, 73);
  assert.strictEqual(s.B_TB, 73 + 40 + 6 + 100);
  assert.ok(Math.abs(s.B_AVG - 0.3) < 1e-9);
  assert.ok(Math.abs(s.B_OBP - 165 / 450) < 1e-9);
  assert.strictEqual(s.B_SBN, 6);
});
t('pitching rates derive correctly', () => {
  const p = E.pitStats({ IP: 200, ER: 70, BB: 50, H: 180, K: 220, SV: 3, HLD: 4 });
  assert.ok(Math.abs(p.P_ERA - 3.15) < 1e-9);
  assert.ok(Math.abs(p.P_WHIP - 1.15) < 1e-9);
  assert.ok(Math.abs(p.P_K9 - 9.9) < 1e-9);
  assert.strictEqual(p.P_SVH, 7);
});
t('IP notation parses (6.1 = 6 1/3)', () => {
  assert.ok(Math.abs(E.parseIP('6.1') - 6.3333333) < 1e-5);
  assert.ok(Math.abs(E.parseIP('6.2') - 6.6666666) < 1e-5);
  assert.strictEqual(E.fmtIP(6 + 1 / 3), '6.1');
});

/* ---- scoring ---- */
t('custom point weights', () => {
  const s = E.applyPreset('h2h_points');
  const line = { bat: { H: 3, '2B': 1, HR: 1, R: 2, RBI: 3, BB: 1, SB: 1, SO: 2 } };   // 3 hits = 1 single + 1 double + 1 HR
  // 1B=1 -> 1*1; 2B=1*2; HR=1*4; R=2; RBI=3; BB=1; SB=2; K=-1  (H points are 0 in this preset)
  assert.strictEqual(E.pointsFor(line, s).total, 1 + 2 + 4 + 2 + 3 + 1 + 2 - 1);
  s.scoring.stats.B_HR.pts = 10;
  assert.strictEqual(E.pointsFor(line, s).total, 1 + 2 + 10 + 2 + 3 + 1 + 2 - 1);
});
t('H2H categories respect direction (ERA low wins)', () => {
  const s = E.applyPreset('h2h_each');
  s.scoring.minIP.enabled = false;
  const a = { bat: { AB: 100, H: 30, HR: 5 }, pit: { IP: 30, ER: 6, BB: 5, H: 20, K: 40, W: 2 } };
  const b = { bat: { AB: 100, H: 25, HR: 8 }, pit: { IP: 30, ER: 12, BB: 8, H: 30, K: 30, W: 1 } };
  const c = E.compareCats(a, b, s);
  const era = c.rows.find(r => r.id === 'P_ERA'), hr = c.rows.find(r => r.id === 'B_HR');
  assert.strictEqual(era.w, 1); assert.strictEqual(hr.w, -1);
});
t('minimum IP forfeits pitching ratio categories', () => {
  const s = E.applyPreset('h2h_each'); s.scoring.minIP = { enabled: true, value: 30 };
  const a = { pit: { IP: 10, ER: 0, BB: 0, H: 1, K: 20 } };   // great ratios, not enough innings
  const b = { pit: { IP: 40, ER: 20, BB: 20, H: 40, K: 30 } };
  const c = E.compareCats(a, b, s);
  assert.strictEqual(c.rows.find(r => r.id === 'P_ERA').w, -1);
  assert.strictEqual(c.rows.find(r => r.id === 'P_K').w, -1 + 2 * 0 + (20 > 30 ? 1 : 0)); // K is a counting stat: 20 < 30
});
t('roto ranks with ties averaged', () => {
  const s = E.defaultSettings(); s.scoring.type = 'roto'; s.scoring.stats.B_HR.cat = true; s.scoring.stats.P_ERA.cat = true;
  const totals = {
    a: { bat: { HR: 10 }, pit: { IP: 9, ER: 3 } }, b: { bat: { HR: 20 }, pit: { IP: 9, ER: 3 } },
    c: { bat: { HR: 20 }, pit: { IP: 9, ER: 9 } }, d: { bat: { HR: 5 }, pit: { IP: 9, ER: 1 } } };
  const r = E.rotoStandings(totals, s);
  assert.strictEqual(r.b.cats.B_HR, 3.5); assert.strictEqual(r.c.cats.B_HR, 3.5);
  assert.strictEqual(r.a.cats.B_HR, 2); assert.strictEqual(r.d.cats.B_HR, 1);
  assert.strictEqual(r.d.cats.P_ERA, 4);                 // lowest ERA is best
  assert.strictEqual(r.c.cats.P_ERA, 1);
  assert.strictEqual(r.a.cats.P_ERA, 2.5); assert.strictEqual(r.b.cats.P_ERA, 2.5);
});

/* ---- schedule ---- */
function makeLeague(preset, teams) {
  const s = E.applyPreset(preset); s.general.teams = teams;
  const L = E.newLeague(s); L.players = E.samplePlayers(400, 5); return L;
}
t('round robin: everyone plays once per cycle, even and odd team counts', () => {
  [10, 11, 12].forEach(n => {
    const ids = Array.from({ length: n }, (_, i) => 't' + i), rr = E.roundRobin(ids);
    const seen = {}; ids.forEach(i => seen[i] = new Set());
    rr.forEach(round => {
      const inRound = new Set();
      round.forEach(([a, b]) => { assert.ok(!inRound.has(a)); inRound.add(a); if (b) { assert.ok(!inRound.has(b)); inRound.add(b); seen[a].add(b); seen[b].add(a); } });
    });
    ids.forEach(i => assert.strictEqual(seen[i].size, n - 1));
  });
});
t('schedule length follows playoff settings', () => {
  const L = makeLeague('h2h_each', 12); L.settings.schedule.periods = 24; L.settings.schedule.playoffTeams = 6; L.settings.schedule.playoffWeeks = 3;
  E.buildSchedule(L, 1);
  assert.strictEqual(L.schedule.length, 21);
});
t('division games add extra divisional matchups', () => {
  const L = makeLeague('h2h_each', 12); L.settings.general.divisions.enabled = true; L.settings.general.divisions.count = 2;
  E.resizeTeams(L); L.settings.schedule.divisionGames = 2; L.settings.schedule.periods = 26; L.settings.schedule.playoffTeams = 0;
  E.buildSchedule(L, 3);
  assert.strictEqual(L.schedule.length, 26);
  let div = 0; L.schedule.forEach(p => p.games.forEach(g => { if (g.away && L.teams.find(t => t.id === g.home).division === L.teams.find(t => t.id === g.away).division) div++; }));
  assert.ok(div > 0);
});

/* ---- draft ---- */
t('snake and third-round-reversal orders', () => {
  const L = makeLeague('h2h_each', 4); L.settings.draft.rounds = 5;
  L.settings.draft.type = 'snake'; E.buildDraftOrder(L, 1);
  const base = L.draft.order, seq = r => L.draft.picks.filter(p => p.round === r).map(p => p.team);
  assert.deepStrictEqual(seq(2), base.slice().reverse()); assert.deepStrictEqual(seq(3), base);
  L.settings.draft.type = 'third_round_reversal'; E.buildDraftOrder(L, 1);
  assert.deepStrictEqual(seq(1), base); assert.deepStrictEqual(seq(2), base.slice().reverse());
  assert.deepStrictEqual(seq(3), base.slice().reverse()); assert.deepStrictEqual(seq(4), base);
  L.settings.draft.type = 'linear'; E.buildDraftOrder(L, 1);
  assert.deepStrictEqual(seq(2), base);
});
t('full snake draft fills every roster to the right size', () => {
  const L = makeLeague('h2h_each', 12); L.settings.draft.type = 'snake'; E.buildDraftOrder(L, 2);
  L.draft.status = 'live'; let i = 0;
  while (E.nextPick(L)) E.makePick(L, L.players[i++].id);
  assert.strictEqual(L.draft.status, 'complete');
  const per = E.draftRounds(L.settings);
  L.teams.forEach(tm => assert.strictEqual(L.rosters[tm.id].length, per));
});
t('drafting a taken player or out of turn throws', () => {
  const L = makeLeague('h2h_each', 4); E.buildDraftOrder(L, 1);
  E.makePick(L, 'p1');
  assert.throws(() => E.makePick(L, 'p1'));
  assert.throws(() => E.makePick(L, 'p2', 'not-a-team'));
});
t('auction max bid keeps $ for remaining spots', () => {
  const L = makeLeague('roto5x5', 12); L.settings.draft.rounds = 23;
  const t1 = L.teams[0].id;
  assert.strictEqual(E.maxBid(L, t1), 260 - 22);
  E.awardAuction(L, 'p1', t1, 50);
  assert.strictEqual(L.teams[0].budget, 210);
  assert.strictEqual(E.maxBid(L, t1), 210 - 21);
  assert.ok(E.validBid(L, t1, 500, null));
});

/* ---- keepers, waivers, trades, roster rules ---- */
t('keeper rules: limit and same-round conflicts', () => {
  const L = makeLeague('h2h_each', 4); L.settings.keepers.enabled = true; L.settings.keepers.maxKeepers = 2;
  L.rosters.t1 = [{ playerId: 'p1', slot: 'BN', draftRound: 5 }, { playerId: 'p2', slot: 'BN', draftRound: 5 }, { playerId: 'p3', slot: 'BN', draftRound: 9 }];
  assert.ok(E.validateKeepers(L, 't1', ['p1', 'p2']).some(x => /same round/.test(x)));
  assert.ok(E.validateKeepers(L, 't1', ['p1', 'p3', 'p2']).some(x => /Too many/.test(x)));
  assert.deepStrictEqual(E.validateKeepers(L, 't1', ['p1', 'p3']), []);
});
t('FAAB waivers: highest bid wins, budget is deducted, loser fails', () => {
  const L = makeLeague('h2h_each', 4); L.rosters.t1 = []; L.rosters.t2 = [];
  const log = E.processWaivers(L, [{ team: 't1', add: 'p10', bid: 12, ts: 1 }, { team: 't2', add: 'p10', bid: 20, ts: 2 }]);
  assert.strictEqual(log.filter(l => l.ok).length, 1);
  assert.strictEqual(L.rosters.t2.length, 1); assert.strictEqual(L.teams[1].faab, 80);
  assert.strictEqual(L.teams[0].faab, 100);
});
t('rolling waiver list moves winners to the bottom', () => {
  const L = makeLeague('h2h_each', 4); L.settings.waivers.type = 'rolling';
  E.processWaivers(L, [{ team: 't1', add: 'p10', bid: 0, ts: 1 }]);
  assert.strictEqual(L.teams[0].waiverPriority, 4); assert.strictEqual(L.teams[1].waiverPriority, 1);
});
t('trade validation: deadline, roster limit, ownership', () => {
  const L = makeLeague('h2h_each', 4); L.rosters.t1 = [{ playerId: 'p1', slot: 'BN' }]; L.rosters.t2 = [{ playerId: 'p2', slot: 'BN' }];
  const tr = { a: { team: 't1', players: ['p1'] }, b: { team: 't2', players: ['p2'] } };
  assert.deepStrictEqual(E.validateTrade(L, tr), []);
  E.executeTrade(L, tr);
  assert.strictEqual(L.rosters.t1[0].playerId, 'p2'); assert.strictEqual(L.rosters.t2[0].playerId, 'p1');
  L.currentPeriod = 20;
  assert.ok(E.validateTrade(L, { a: { team: 't1', players: ['p2'] }, b: { team: 't2', players: ['p1'] } }).some(x => /deadline/.test(x)));
});
t('roster validation catches ineligible slots and overfilled slots', () => {
  const L = makeLeague('h2h_each', 4);
  const sp = L.players.find(p => p.pos[0] === 'SP'), c = L.players.find(p => p.pos[0] === 'C');
  L.rosters.t1 = [{ playerId: sp.id, slot: 'C' }, { playerId: c.id, slot: 'C' }];
  const issues = E.validateRoster(L, 't1');
  assert.ok(issues.some(x => /not eligible/.test(x))); assert.ok(issues.some(x => /Too many players in C/.test(x)));
});
t('multi-position eligibility from games played', () => {
  const s = E.defaultSettings();
  const p = { pos: ['2B'], gp: { SS: 12 }, gpPrev: { '3B': 25 } };
  const el = E.eligiblePositions(p, s);
  assert.ok(el.includes('SS') && el.includes('3B') && el.includes('2B'));
  assert.ok(E.fitsSlot(p, 'MI', s) && E.fitsSlot(p, 'UT', s));
});
t('salary cap hard cap flags overspending', () => {
  const L = makeLeague('roto5x5', 4); L.settings.salaryCap.enabled = true; L.settings.salaryCap.cap = 100;
  L.rosters.t1 = [{ playerId: 'p1', slot: 'BN', salary: 70 }, { playerId: 'p2', slot: 'BN', salary: 40 }];
  assert.ok(E.validateRoster(L, 't1').some(x => /cap/.test(x)));
});

/* ---- whole-season simulation for each scoring type ---- */
function simulate(preset) {
  const L = makeLeague(preset, 12); L.settings.schedule.periods = 13; L.settings.schedule.playoffTeams = 6; L.settings.schedule.playoffWeeks = 3;
  L.settings.draft.type = 'snake'; E.buildDraftOrder(L, 4); let i = 0;
  while (E.nextPick(L)) E.makePick(L, L.players[i++].id);
  E.buildSchedule(L, 8);
  const rand = E.rng(77);
  for (let p = 1; p <= 10; p++) {
    L.stats[p] = {}; L.lineups[p] = {};
    L.players.forEach(pl => { L.stats[p][pl.id] = E.simulateWeek(pl, rand, 22); });
    L.teams.forEach(tm => { L.lineups[p][tm.id] = E.autoLineup(L, tm.id, pl => -pl.rank); });
    E.scorePeriod(L, p);
  }
  return L;
}
['h2h_each', 'h2h_most', 'h2h_points', 'season_points'].forEach(preset => t('season sim: ' + preset, () => {
  const L = simulate(preset), st = E.standings(L);
  assert.strictEqual(st.length, 12);
  const games = st.reduce((a, r) => a + r.w + r.l + r.t, 0);
  assert.ok(games > 0);
  if (preset === 'h2h_points') assert.ok(st[0].pf > 0 && st[0].pct >= st[11].pct);
  if (preset === 'h2h_most') st.forEach(r => assert.ok(r.w + r.l + r.t <= 10));
  console.log('       leader: ' + st[0].name + '  ' + st[0].w + '-' + st[0].l + '-' + st[0].t + '  pf ' + st[0].pf.toFixed(1));
}));
t('season sim: roto standings total correctly', () => {
  const L = simulate('roto5x5'); L.settings.draft.type = 'snake';
  const r = E.rotoFromSeason(L), ids = Object.keys(r.table), cats = E.enabledCats(L.settings).length;
  const sum = ids.reduce((a, id) => a + r.table[id].total, 0);
  assert.ok(Math.abs(sum - cats * (12 * 13 / 2)) < 1e-6);           // every category hands out 1+2+..+12
});
t('playoff bracket seeds 6 teams with byes for seeds 1 and 2', () => {
  const L = simulate('h2h_points'), seeds = E.seedPlayoffs(L), br = E.buildBracket(seeds);
  assert.strictEqual(seeds.length, 6); assert.strictEqual(br.size, 8);
  const byes = br.rounds[0].filter(m => m.bye); assert.strictEqual(byes.length, 2);
  assert.strictEqual(br.rounds[0][0].a, seeds[0].id); assert.strictEqual(br.rounds[0][0].b, null);
});
t('need-aware auto draft gives every team a legal full lineup', () => {
  const L = makeLeague('h2h_points', 12); E.rankPlayers(L.players, L.settings); E.buildDraftOrder(L, 3);
  while (E.nextPick(L)) { const pk = E.nextPick(L), o = E.ownedIds(L); const avail = L.players.filter(p => !o[p.id]); E.makePick(L, E.autoPickFor(L, pk.owner, avail).id); }
  L.teams.forEach(tm => {
    L.rosters[tm.id] = E.autoLineup(L, tm.id, p => -p.rank).map(x => Object.assign({ salary: 0 }, x));
    const active = L.rosters[tm.id].filter(r => !E.SLOT_DEFS[r.slot].bench).length;
    assert.strictEqual(active, E.activeSlots(L.settings), tm.id + ' has ' + active + ' starters');
    assert.deepStrictEqual(E.validateRoster(L, tm.id), []);
  });
});
t('ranking follows the league scoring', () => {
  const L = makeLeague('h2h_points', 12), pl = L.players;
  E.rankPlayers(pl, L.settings);
  const best = Math.max(...pl.map(p => E.pointsFor(p.proj, L.settings).total));
  assert.strictEqual(E.pointsFor(pl[0].proj, L.settings).total, best);
  const s2 = E.applyPreset('roto5x5'); s2.scoring.stats = E.defaultSettings().scoring.stats; s2.scoring.type = 'roto';
  Object.keys(s2.scoring.stats).forEach(k => s2.scoring.stats[k].cat = false); s2.scoring.stats.B_HR.cat = true;
  E.rankPlayers(pl, s2);
  const maxHR = Math.max(...pl.filter(p => p.proj.bat).map(p => p.proj.bat.HR));
  assert.strictEqual(pl[0].proj.bat.HR, maxHR);                       // HR-only league: the home run leader is #1
  assert.deepStrictEqual(pl.map(p => p.rank), pl.map((_, i) => i + 1));
});
t('settings import fills missing keys and keeps custom values', () => {
  const s = E.normalizeSettings({ general: { name: 'X' }, scoring: { type: 'roto' } });
  assert.strictEqual(s.general.name, 'X'); assert.strictEqual(s.scoring.type, 'roto');
  assert.strictEqual(s.general.teams, 12); assert.ok(s.scoring.stats.B_HR);
});

console.log('\n' + passed + ' passed' + (process.exitCode ? ', some FAILED' : ''));
