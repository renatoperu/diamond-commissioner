const { chromium } = require('playwright'); const server = require('./serve.js');
(async () => {
  const srv = await server.start();
  const b = await chromium.launch(); const pg = await b.newPage({ viewport: { width: 1280, height: 900 } });
  const errs = []; pg.on('pageerror', e => errs.push('PAGEERROR ' + e.message)); pg.on('console', m => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text()); });
  await pg.goto(srv.url); await pg.waitForTimeout(400);
  const tabs = ['Settings','Teams','Players','Draft','Rosters','Matchups','Standings','Playoffs','Waivers & trades'];
  for (const t of tabs) { await pg.click(`nav.tabs button:has-text("${t}")`); await pg.waitForTimeout(80); }
  // every settings section under every scoring type
  await pg.click('nav.tabs button:has-text("Settings")');
  for (const sec of ['General','Scoring','Roster & lineups','Schedule & playoffs','Waivers & free agents','Trades','Draft','Keepers & salary cap','Backup & share']) { await pg.click(`.side button:has-text("${sec}")`); await pg.waitForTimeout(50); }
  for (const type of ['h2h_each','h2h_most','h2h_points','season_points','roto']) {
    await pg.click('.side button:has-text("Scoring")'); await pg.selectOption('select >> nth=0', type); await pg.waitForTimeout(60);
  }
  await pg.selectOption('select >> nth=0', 'h2h_each');
  // draft: start, 3 picks, auto-pick all
  await pg.click('nav.tabs button:has-text("Draft")'); await pg.click('button:has-text("Set order and start draft")');
  for (let i = 0; i < 3; i++) await pg.click('button:has-text("Draft") >> nth=-1').catch(()=>{});
  let n = 0; while (await pg.locator('button:has-text("Auto-pick best available")').count() && n++ < 400) await pg.click('button:has-text("Auto-pick best available")');
  console.log('draft complete:', await pg.locator('h3:has-text("Draft complete")').count(), 'auto-picks:', n);
  // lineups, schedule, score
  await pg.click('nav.tabs button:has-text("Rosters")'); await pg.click('button:has-text("Set best lineup")');
  console.log('roster status:', (await pg.locator('.toolbar .pill').last().innerText()));
  await pg.click('nav.tabs button:has-text("Matchups")'); await pg.click('button:has-text("Generate schedule")');
  for (let p = 1; p <= 3; p++) {
    await pg.click('button:has-text("Auto-set all lineups")').catch(()=>{});
    await pg.click('button:has-text("Simulate week from player stats")'); await pg.click('button:has-text("Score period")');
    if (p < 3) await pg.click('button:has-text("Next")');
  }
  console.log('matchup rows:', await pg.locator('.match').count());
  await pg.click('nav.tabs button:has-text("Standings")');
  console.log('standings rows:', await pg.locator('table tbody tr').count());
  await pg.screenshot({ path: require('os').tmpdir() + '/standings.png' });
  // phone width overflow check on each tab
  await pg.setViewportSize({ width: 390, height: 800 });
  for (const t of tabs) { await pg.click(`nav.tabs button:has-text("${t}")`); await pg.waitForTimeout(60);
    const over = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (over > 1) errs.push('H-SCROLL on ' + t + ': ' + over + 'px'); }
  console.log(errs.length ? errs.join('\n') : 'no errors');
  await b.close(); srv.close();
})();
