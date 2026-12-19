// Browser test for the daily-update features, against a fabricated site (mlb-latest.json + daily files) laid over docs/.
const { chromium } = require('playwright'); const server = require('./serve.js'); const fs = require('fs'), os = require('os'), path = require('path');
const fx = fs.mkdtempSync(path.join(os.tmpdir(), 'dc-fixture-')); fs.mkdirSync(path.join(fx, 'daily', '2027'), { recursive: true });
const bat = (o) => Object.assign({ AB: 4, H: 1, R: 0, RBI: 0, HR: 0, BB: 0, SO: 1, PA: 4 }, o);
const players = [
  { id: 'mlb1', name: 'Test Hitter One', team: 'NYY', pos: 'SS', gp: { SS: 12 }, gpPrev: { SS: 140 }, bat: { G: 150, PA: 650, AB: 580, H: 160, '2B': 30, HR: 25, R: 90, RBI: 80, BB: 60, SO: 120, SB: 15 }, cur: { bat: { AB: 40, H: 12, HR: 2 } }, born: 1995, bats: 'R', throws: 'R' },
  { id: 'mlb2', name: 'Test Hitter Two', team: 'LAD', pos: 'OF', gp: { OF: 10 }, gpPrev: { OF: 150 }, bat: { G: 150, PA: 640, AB: 570, H: 150, HR: 35, R: 95, RBI: 100, BB: 55, SO: 150, SB: 5 }, born: 1992 },
  { id: 'mlb3-b', name: 'Two Way (H)', team: 'LAD', pos: 'DH', gp: { DH: 10 }, gpPrev: { DH: 150 }, bat: { G: 150, PA: 700, AB: 600, H: 180, HR: 50, R: 120, RBI: 110, BB: 90, SO: 160, SB: 20 }, born: 1994 },
  { id: 'mlb3-p', name: 'Two Way (P)', team: 'LAD', pos: 'SP', gp: {}, gpPrev: {}, pit: { G: 25, GS: 25, IP: 140, W: 10, L: 5, K: 170, ER: 50, H: 100, BB: 40 }, born: 1994 },
  { id: 'mlb4', name: 'Test Pitcher', team: 'BOS', pos: 'RP', gp: {}, gpPrev: {}, pit: { G: 60, GS: 0, IP: 65, W: 4, L: 3, SV: 30, K: 80, ER: 20, H: 50, BB: 18 }, born: 1996 }];
fs.writeFileSync(path.join(fx, 'mlb-latest.json'), JSON.stringify({ meta: { schema: 2, season: 2027, basisSeason: 2026, source: 'fixture', updated: '2027-04-03T10:00:00Z', asOf: '2027-04-02', daysLoaded: 5, notInData: [], players: players.length },
  teams: [{ abbr: 'NYY', name: 'New York Yankees', lg: 'AL', div: 'E', w: 0, l: 0 }], players }));
// period 1 = 2027-03-29 .. 2027-04-04; write 6 of the 7 days (04-02 missing)
const days = ['2027-03-29', '2027-03-30', '2027-03-31', '2027-04-01', '2027-04-03', '2027-04-04'];
days.forEach(d => fs.writeFileSync(path.join(fx, 'daily', '2027', d + '.json'), JSON.stringify({ date: d, games: 2, players: {
  1: { n: 'Test Hitter One', t: 'NYY', pos: ['SS'], b: bat({ HR: 1, R: 1, RBI: 2 }) }, 2: { n: 'Test Hitter Two', t: 'LAD', pos: ['LF'], b: bat({ H: 2 }) },
  3: { n: 'Two Way', t: 'LAD', pos: ['DH', 'P'], b: bat({ H: 1 }), p: { IPO: 6, K: 2, ER: 1, H: 3, BB: 1, GS: 1 } }, 4: { n: 'Test Pitcher', t: 'BOS', pos: ['P'], p: { IPO: 3, K: 1, SV: 1, H: 0 } }, 99: { n: 'Not In Pool', t: 'SEA', pos: ['CF'], b: bat({}) } } })));
(async () => {
  const srv = await server.start(fx), b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1280, height: 900 } }); const errs = [];
  pg.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); pg.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|fonts\.g|404/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) errs.push('FAIL ' + m); };
  // 1. a saved league with a rostered player under an old Lahman-style id
  await pg.goto(srv.url); await pg.waitForFunction(() => App.league.players.length >= 5, null, { timeout: 8000 });
  ok(await pg.evaluate(() => App.league.dataMeta.season) === 2027, 'loads mlb-latest.json (schema 2, season 2027)');
  ok(await pg.evaluate(() => App.league.players.find(p => p.id === 'mlb1').gpPrev.SS) === 140 && await pg.evaluate(() => App.league.players.find(p => p.id === 'mlb1').gp.SS) === 12, 'gp = this season, gpPrev = last season');
  await pg.evaluate(() => { const L = App.league; const old = L.players.find(p => p.id === 'mlb1'); const o = Object.assign({}, old, { id: 'hitteon01' }); L.players = L.players.filter(p => p.id !== 'mlb1').concat([o]); L.rosters[L.teams[0].id] = [{ playerId: 'hitteon01', slot: 'BN' }]; L.dataMeta = null; save(); });
  await pg.evaluate(() => { App.league.dataMeta = { season: 2025, asOf: 'x', source: 'x', notInData: [], schema: 1 }; });
  await pg.click('nav.tabs button:has-text("Players")'); await pg.click('button:has-text("Reload MLB")'); await pg.waitForTimeout(400);
  const r = await pg.evaluate(() => ({ roster: App.league.rosters[App.league.teams[0].id].map(x => x.playerId), dup: App.league.players.filter(p => p.name === 'Test Hitter One').length }));
  ok(r.roster[0] === 'mlb1' && r.dup === 1, 'rostered player re-pointed from old id to mlb1, no duplicate (' + JSON.stringify(r) + ')');
  ok(await pg.locator('th:has-text("2027 to date")').count() === 1, 'Players tab shows the season-to-date column');
  // 2. sync period 1
  await pg.click('nav.tabs button:has-text("Matchups")'); if (await pg.locator('button:has-text("Generate schedule")').count()) await pg.click('button:has-text("Generate schedule")');
  await pg.click('button:has-text("Sync real stats")'); await pg.waitForFunction(() => App.league.stats[1] && Object.keys(App.league.stats[1]).length, null, { timeout: 5000 });
  const st = await pg.evaluate(() => App.league.stats[1]);
  ok(st.mlb1.bat.HR === 6 && st.mlb1.bat.G === 6, 'hitter summed over 6 days (HR=' + st.mlb1.bat.HR + ')');
  ok(st['mlb3-b'] && st['mlb3-b'].bat.H === 6 && !st['mlb3-b'].pit, 'two-way: batting goes to the -b record');
  ok(st['mlb3-p'] && Math.abs(st['mlb3-p'].pit.IP - 12) < 1e-9 && !st['mlb3-p'].bat, 'two-way: pitching goes to -p, 36 outs = 12 IP');
  ok(st.mlb4.pit.SV === 6 && Math.abs(st.mlb4.pit.IP - 6) < 1e-9, 'reliever saves and innings');
  ok(!st.mlb99 && !st['mlbundefined'], 'players outside the pool are skipped');
  const toast = await pg.evaluate(() => document.body.innerText); ok(/6 of 7 days loaded/.test(toast) && /2027-04-02/.test(toast), 'toast reports the missing day');
  // period 2 has no files
  await pg.click('button:has-text("Next")'); await pg.click('button:has-text("Sync real stats")'); await pg.waitForTimeout(500);
  ok(/No daily files found/.test(await pg.evaluate(() => document.body.innerText)) && !(await pg.evaluate(() => App.league.stats[2])), 'period with no files: message, nothing stored');
  // engine units
  const rg = await pg.evaluate(() => [Engine.periodRange(App.league.settings, 1), Engine.periodRange(App.league.settings, 3)]);
  ok(rg[0].start === '2027-03-29' && rg[0].end === '2027-04-04' && rg[1].start === '2027-04-12', 'periodRange');
  console.log(errs.length ? errs.join('\n') : 'no errors'); await b.close(); srv.close(); process.exit(errs.length ? 1 : 0);
})();
