const { chromium } = require('playwright'); const server = require('./serve.js');
const SHOT = require('os').tmpdir() + '/';
(async () => {
  const srv = await server.start();
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; pg.on('pageerror', e => errs.push('PAGEERROR ' + e.message));
  pg.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL|fonts\.g/.test(m.text())) errs.push('CONSOLE ' + m.text()); });
  await pg.goto(srv.url); await pg.waitForFunction(() => App.league.players.length > 900, null, { timeout: 8000 });
  console.log('players loaded:', await pg.evaluate(() => App.league.players.length), '| real:', await pg.evaluate(() => App.league.players.every(p => p.mlb)), '| teams:', await pg.evaluate(() => App.league.mlbTeams.length));
  console.log('top 5 (H2H categories):', await pg.evaluate(() => App.league.players.slice(0, 5).map(p => p.name + ' ' + p.team + ' ' + p.pos[0]).join(' | ')));
  // Players tab: filters
  await pg.click('nav.tabs button:has-text("Players")');
  await pg.selectOption('select[aria-label="Position filter"]', 'SS'); await pg.waitForTimeout(80);
  console.log('SS filter rows:', await pg.locator('.panel table tbody tr').count());
  await pg.selectOption('select[aria-label="MLB team filter"]', 'LAD'); await pg.waitForTimeout(80);
  console.log('LAD SS rows:', await pg.locator('.panel table tbody tr').count());
  await pg.screenshot({ path: SHOT + 'players.png' });
  await pg.selectOption('select[aria-label="Position filter"]', ''); await pg.selectOption('select[aria-label="MLB team filter"]', '');
  // scoring switch re-ranks at draft start: points league
  await pg.click('nav.tabs button:has-text("Settings")'); await pg.click('.side button:has-text("Scoring")'); await pg.selectOption('select >> nth=0', 'h2h_points');
  await pg.click('.side button:has-text("Scoring")');
  const missing = await pg.evaluate(() => !!document.querySelector('.pill.warn'));
  console.log('points preset flags stats missing from data:', missing);
  await pg.click('nav.tabs button:has-text("Draft")'); await pg.click('button:has-text("Set order and start draft")');
  console.log('top 3 (points):', await pg.evaluate(() => App.league.players.slice(0, 3).map(p => p.name).join(' | ')));
  let n = 0; while (await pg.locator('button:has-text("Auto-pick best available")').count() && n++ < 400) await pg.click('button:has-text("Auto-pick best available")');
  console.log('auto-picks:', n);
  await pg.screenshot({ path: SHOT + 'draftboard.png' });
  // lineups for all teams with real positions
  await pg.click('nav.tabs button:has-text("Rosters")'); await pg.click('button:has-text("Set best lineup for all teams")');
  const res = await pg.evaluate(() => App.league.teams.map(t => { const iss = Engine.validateRoster(App.league, t.id); const act = App.league.rosters[t.id].filter(r => !Engine.SLOT_DEFS[r.slot].bench).length; return [t.name, act, iss.length, iss[0] || '']; }));
  console.log('teams with legal lineups:', res.filter(r => r[2] === 0).length + '/12', '| starters per team:', [...new Set(res.map(r => r[1]))].join(','), '| max issues', Math.max(...res.map(r => r[2])));
  console.log(res.filter(r => r[2]).slice(0,3).map(r => r.join(' | ')).join('\n') || 'all clean');
  // season: schedule + 2 scored periods; standings
  await pg.click('nav.tabs button:has-text("Matchups")'); await pg.click('button:has-text("Generate schedule")');
  for (let p = 1; p <= 2; p++) { await pg.click('button:has-text("Simulate week from player stats")'); await pg.click('button:has-text("Score period")'); if (p < 2) await pg.click('button:has-text("Next")'); }
  await pg.click('nav.tabs button:has-text("Standings")');
  console.log('standings:', await pg.locator('table tbody tr').first().innerText().then(t => t.replace(/\s+/g, ' ')));
  await pg.click('nav.tabs button:has-text("Players")'); await pg.reload(); await pg.waitForTimeout(500);
  console.log('after reload, players kept from storage:', await pg.evaluate(() => App.league.players.length), 'draft status:', await pg.evaluate(() => App.league.draft.status));
  // phone width
  await pg.setViewportSize({ width: 390, height: 800 });
  for (const t of ['Players', 'Draft', 'Rosters', 'Matchups', 'Settings']) { await pg.click(`nav.tabs button:has-text("${t}")`); await pg.waitForTimeout(60);
    const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (over > 1) errs.push('H-SCROLL on ' + t + ': ' + over); }
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await b.close(); srv.close();
})();
