/* ============================================================
   Settings tab: every league rule, grouped like Fantrax's commissioner tools
   ============================================================ */
var SETTINGS_SECTIONS = [
  ['general', 'General'], ['scoring', 'Scoring'], ['roster', 'Roster & lineups'], ['schedule', 'Schedule & playoffs'],
  ['waivers', 'Waivers & free agents'], ['trades', 'Trades'], ['draft', 'Draft'], ['keepers', 'Keepers & salary cap'], ['backup', 'Backup & share']
];
RENDERERS.settings = function (main) {
  var sec = App.sub.settings || 'general';
  var side = h('div', { class: 'side', role: 'tablist' }, SETTINGS_SECTIONS.map(function (s) {
    return h('button', { class: 'btn ghost' + (sec === s[0] ? ' on' : ''), on: { click: function () { App.sub.settings = s[0]; render(); } } }, s[1]);
  }));
  var body = h('div', { class: 'stack' });
  SECTION_FN[sec](body);
  main.appendChild(h('div', { class: 'split' }, side, body));
};
var SECTION_FN = {};

/* ---------- General ---------- */
SECTION_FN.general = function (box) {
  var L = App.league, S = L.settings, presetKey = 'h2h_each';
  var presetSel = h('select', { id: 'preset' }, Object.keys(Engine.PRESETS).map(function (k) { return h('option', { value: k }, Engine.PRESETS[k].label); }));
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'League'),
    h('div', { class: 'grid' },
      field('League name', 'general.name', { rerender: true }),
      field('Season', 'general.season', { type: 'number', min: 1990, max: 2100 }),
      field('Number of teams', 'general.teams', { type: 'number', min: 2, max: 30, after: function () { Engine.resizeTeams(L); render(); } }),
      field('Commissioner', 'general.commissioner'),
      field('Visibility', 'general.visibility', { options: [['private', 'Private (invite only)'], ['public', 'Public']] })),
    h('div', { class: 'stack', style: 'margin-top:14px' },
      field('Use divisions', 'general.divisions.enabled', { type: 'check', after: function () { Engine.resizeTeams(L); render(); } }),
      S.general.divisions.enabled ? h('div', { class: 'grid' }, field('Number of divisions', 'general.divisions.count', { type: 'number', min: 2, max: 4, after: function () { Engine.resizeTeams(L); render(); } }),
        h('p', { class: 'hint' }, 'Assign teams to divisions in the Teams tab. Division names: ' + S.general.divisions.names.slice(0, S.general.divisions.count).join(', ') + '.')) : null)));
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Start from a preset'),
    h('p', { class: 'muted small' }, 'A preset replaces scoring, roster, schedule, waiver, trade and draft rules. Your teams, players and results stay.'),
    h('div', { class: 'toolbar', style: 'margin-top:10px' },
      h('label', { class: 'f' }, h('span', null, 'Preset'), presetSel),
      h('button', { class: 'btn primary', on: { click: function () {
        var keep = { name: S.general.name, season: S.general.season, teams: S.general.teams, commissioner: S.general.commissioner, visibility: S.general.visibility };
        var ns = Engine.applyPreset(presetSel.value); for (var k in keep) ns.general[k] = keep[k];
        L.settings = ns; Engine.resizeTeams(L); save(); toast('Preset applied'); render(); } } }, 'Apply preset'))));
};

/* ---------- Scoring ---------- */
var CAT_TYPES = ['h2h_each', 'h2h_most', 'roto'];
SECTION_FN.scoring = function (box) {
  var S = App.league.settings, type = S.scoring.type, isCat = CAT_TYPES.indexOf(type) >= 0;
  var info = {
    h2h_each: 'Every category is its own win, loss or tie each week. Standings count category wins.',
    h2h_most: 'Win more categories than your opponent to win the week. One win or loss per matchup.',
    h2h_points: 'Each stat earns points. The team with more points wins the week.',
    season_points: 'Each stat earns points and the season total decides the standings. No matchups needed.',
    roto: 'Teams rank in every category over the whole season. Rank points add up to the standings.'
  };
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Scoring type'),
    h('div', { class: 'grid' },
      field('Scoring type', 'scoring.type', { rerender: true, options: [['h2h_each', 'H2H each category'], ['h2h_most', 'H2H most categories'], ['h2h_points', 'H2H points'], ['season_points', 'Season-long points'], ['roto', 'Rotisserie']] }),
      isCat ? null : field('Decimals in point totals', 'scoring.decimalPoints', { type: 'number', min: 0, max: 3 }),
      type === 'roto' ? field('Roto ties', 'scoring.rotoTies', { options: [['average', 'Average the tied ranks'], ['none', 'Break ties by order']] }) : null,
      (type === 'h2h_most') ? field('Even category split', 'scoring.tieHandling', { options: [['tie', 'Count as a tie'], ['home', 'Home team wins']] }) : null),
    h('p', { class: 'muted small', style: 'margin-top:8px' }, info[type])));

  if (isCat) {
    var cnt = Engine.enabledCats(S).length;
    box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Pitching and lineup limits'),
      h('div', { class: 'grid' },
        field('Minimum innings per period', 'scoring.minIP.enabled', { type: 'check', hint: 'Below the minimum, the team loses pitching ratio categories (ERA, WHIP, K/9...).', rerender: true }),
        S.scoring.minIP.enabled ? field('Minimum IP', 'scoring.minIP.value', { type: 'number', min: 0 }) : null,
        field('Maximum innings per period', 'scoring.maxIP.enabled', { type: 'check', hint: 'Stored. Enforced once daily stats are supported.' }),
        field('Max IP', 'scoring.maxIP.value', { type: 'number', min: 0 }),
        field('Maximum starts per period', 'scoring.maxGS.enabled', { type: 'check', hint: 'Stored. Enforced once daily stats are supported.' }),
        field('Max GS', 'scoring.maxGS.value', { type: 'number', min: 0 }))));
  }
  box.appendChild(statTables(S, type, isCat));
};
function statTables(S, type, isCat) {
  var q = App.ui.statFilter || '', onlyOn = !!App.ui.statOnlyOn;
  var wrap = h('div', { class: 'panel stack' });
  var enabledCount = isCat ? Engine.enabledCats(S).length : Engine.pointStats(S).length;
  wrap.appendChild(h('div', { class: 'bar' }, h('h3', null, isCat ? 'Categories (' + enabledCount + ' on)' : 'Point values (' + enabledCount + ' stats scored)'),
    h('div', { class: 'actions' },
      h('input', { type: 'text', placeholder: 'Filter stats', value: q, 'aria-label': 'Filter stats', on: { change: function (e) { App.ui.statFilter = e.target.value; render(); } } }),
      h('label', { class: 'f row' }, h('input', { type: 'checkbox', checked: onlyOn, on: { change: function (e) { App.ui.statOnlyOn = e.target.checked; render(); } } }), h('span', null, 'Only enabled')),
      isCat ? h('button', { class: 'btn', on: { click: function () { Engine.STATS.forEach(function (s) { S.scoring.stats[s.id].cat = false; }); save(); render(); } } }, 'Clear all')
            : h('button', { class: 'btn', on: { click: function () { Engine.STATS.forEach(function (s) { S.scoring.stats[s.id].pts = 0; }); save(); render(); } } }, 'Zero all'))));
  [['B', 'Batting'], ['P', 'Pitching']].forEach(function (side) {
    var rows = Engine.STATS.filter(function (s) {
      if (s.side !== side[0]) return false;
      if (!isCat && s.kind === 'rate') return false;
      var c = S.scoring.stats[s.id];
      if (onlyOn && !(isCat ? c.cat : c.pts)) return false;
      var hay = (s.label + ' ' + s.name).toLowerCase();
      return !q || hay.indexOf(q.toLowerCase()) >= 0;
    }).map(function (s) {
      var c = S.scoring.stats[s.id];
      var ctl = isCat
        ? h('input', { type: 'checkbox', checked: c.cat, 'aria-label': s.name, on: { change: function (e) { c.cat = e.target.checked; save(); render(); } } })
        : h('input', { type: 'number', step: '0.1', value: c.pts, 'aria-label': s.name + ' points', on: { change: function (e) { c.pts = parseFloat(e.target.value) || 0; save(); } } });
      var nodata = App.league.dataMeta && App.league.dataMeta.notInData.indexOf(s.id) >= 0;
      return h('tr', null, h('td', null, h('b', null, s.label)), h('td', { class: 'muted' }, s.name, nodata ? h('span', { class: 'pill warn', style: 'margin-left:8px' }, 'not in MLB data') : null),
        h('td', null, s.kind === 'rate' ? h('span', { class: 'pill' }, 'rate') : null),
        h('td', null, s.dir < 0 ? h('span', { class: 'pill' }, 'lower is better') : null), h('td', null, ctl));
    });
    wrap.appendChild(h('div', null, h('h3', { style: 'font-size:16px;margin-bottom:6px' }, side[1]),
      rows.length ? table(['Stat', 'Name', '', '', isCat ? 'Use' : 'Points'], rows) : h('div', { class: 'empty' }, 'No stats match.')));
  });
  if (isCat) wrap.appendChild(note('Derived stats such as 1B, TB, XBH, SB-CS, SV+H and every rate are computed from the counting stats you import.', 'info'));
  return wrap;
}

/* ---------- Roster & lineups ---------- */
SECTION_FN.roster = function (box) {
  var L = App.league, S = L.settings, slots = S.roster.slots;
  var active = Engine.activeSlots(S), total = Engine.rosterSize(S);
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Lineup slots'),
    h('p', { class: 'muted small' }, 'Set how many of each slot a team starts. Set a slot to 0 to remove it. ' + active + ' active, ' + (total - active) + ' bench / IL / minors, ' + total + ' total.'),
    h('div', { class: 'grid', style: 'margin-top:10px;grid-template-columns:repeat(auto-fill,minmax(170px,1fr))' },
      Engine.SLOT_ORDER.map(function (k) {
        var def = Engine.SLOT_DEFS[k];
        return h('label', { class: 'f' }, h('span', null, k + ' - ' + def.label),
          h('input', { type: 'number', min: 0, max: 30, value: slots[k] || 0, on: { change: function (e) { slots[k] = Math.max(0, parseInt(e.target.value, 10) || 0); save(); render(); } } }));
      }))));
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Roster limits and eligibility'),
    h('div', { class: 'grid' },
      field('Max players (0 = total of all slots)', 'roster.maxPlayers', { type: 'number', min: 0 }),
      field('Min players (0 = none)', 'roster.minPlayers', { type: 'number', min: 0 }),
      field('Games for eligibility, last season', 'roster.eligibility.minGamesPrev', { type: 'number', min: 1, hint: 'Games at a position last season to gain that position.' }),
      field('Games for eligibility, this season', 'roster.eligibility.minGamesCurr', { type: 'number', min: 1 }),
      field('Lineup lock', 'roster.lock', { options: [['weekly', 'Weekly (locks at period start)'], ['daily', 'Daily'], ['game', 'Per game']], hint: 'Only weekly lineups are scored for now.' }),
      field('Every hitter can fill DH/UT', 'roster.eligibility.useDH', { type: 'check' }),
      field('IL needs an injured player', 'roster.ilRequiresStatus', { type: 'check' }))));
  var lim = S.roster.positionLimits;
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Position limits'),
    h('p', { class: 'muted small' }, 'Cap how many players of one position a team may roster (0 = no cap).'),
    h('div', { class: 'grid', style: 'margin-top:10px;grid-template-columns:repeat(auto-fill,minmax(110px,1fr))' },
      ['C', '1B', '2B', '3B', 'SS', 'OF', 'SP', 'RP'].map(function (p) {
        return h('label', { class: 'f' }, h('span', null, p), h('input', { type: 'number', min: 0, value: lim[p] || 0, on: { change: function (e) { var v = parseInt(e.target.value, 10) || 0; if (v) lim[p] = v; else delete lim[p]; save(); } } }));
      }))));
};

/* ---------- Schedule & playoffs ---------- */
SECTION_FN.schedule = function (box) {
  var S = App.league.settings, sc = S.schedule;
  var po = sc.playoffTeams ? sc.playoffWeeks * sc.playoffRoundLength : 0;
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Season calendar'),
    h('div', { class: 'grid' },
      field('Periods in the season', 'schedule.periods', { type: 'number', min: 1, max: 60, rerender: true }),
      field('First day', 'schedule.startDate', { type: 'date' }),
      field('Days per period', 'schedule.periodDays', { type: 'number', min: 1, max: 31 }),
      field('Trade deadline after period', 'schedule.tradeDeadlinePeriod', { type: 'number', min: 0 })),
    h('label', { class: 'f', style: 'margin-top:12px' }, h('span', null, 'Custom period lengths in days (optional)'),
      h('input', { type: 'text', placeholder: 'e.g. 10, 7, 7, 14 for the All-Star break', value: (sc.customPeriods || []).map(function (c) { return c.days; }).join(', '),
        on: { change: function (e) { sc.customPeriods = e.target.value.split(',').map(function (x, i) { return { n: i + 1, days: parseInt(x, 10) }; }).filter(function (c) { return c.days > 0; }); save(); } } }),
      h('span', { class: 'hint' }, 'Period 1, period 2, ... Periods not listed use the default length.'))));
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Playoffs'),
    h('div', { class: 'grid' },
      field('Teams in the playoffs (0 = none)', 'schedule.playoffTeams', { type: 'number', min: 0, max: 16, rerender: true }),
      field('Playoff rounds', 'schedule.playoffWeeks', { type: 'number', min: 0, max: 6, rerender: true }),
      field('Periods per round', 'schedule.playoffRoundLength', { type: 'number', min: 1, max: 4, rerender: true }),
      field('Top seeds get byes', 'schedule.byes', { options: [['top', 'Yes'], ['none', 'No']] }),
      field('Reseed each round', 'schedule.reseed', { type: 'check' }),
      field('Consolation bracket', 'schedule.consolation', { type: 'check' })),
    h('p', { class: 'muted small', style: 'margin-top:10px' }, 'Regular season: ' + Math.max(1, sc.periods - po) + ' periods. Playoffs: ' + po + ' periods.')));
  var tb = ['h2h', 'pf', 'pa', 'catWins'], tbLab = { h2h: 'Head-to-head record', pf: 'Points / categories for', pa: 'Points against (fewer)', catWins: 'Category wins' };
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Matchups and tiebreakers'),
    h('div', { class: 'grid' },
      field('Extra division games per cycle', 'schedule.divisionGames', { type: 'number', min: 0, max: 4, hint: 'Needs divisions. 0 plays a pure round robin.' }),
      [0, 1, 2].map(function (i) {
        return h('label', { class: 'f' }, h('span', null, 'Tiebreaker ' + (i + 1)),
          h('select', { on: { change: function (e) { var a = sc.tiebreakers.slice(); a[i] = e.target.value; sc.tiebreakers = a.filter(Boolean); save(); } } },
            h('option', { value: '', selected: !sc.tiebreakers[i] }, 'None'),
            tb.map(function (k) { return h('option', { value: k, selected: sc.tiebreakers[i] === k }, tbLab[k]); })));
      }),
      field('Seed division winners first', 'schedule.divisionWinnersSeeded', { type: 'check' }))));
};

/* ---------- Waivers ---------- */
SECTION_FN.waivers = function (box) {
  var S = App.league.settings, w = S.waivers;
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Waiver system'),
    h('div', { class: 'grid' },
      field('Claim method', 'waivers.type', { rerender: true, options: [['faab', 'FAAB (blind bidding)'], ['rolling', 'Rolling waiver list'], ['reverse', 'Reverse standings order'], ['free', 'Free agency, first come first served']] }),
      field('Waiver period (days)', 'waivers.waiverDays', { type: 'number', min: 0, max: 7 }),
      field('Process claims', 'waivers.claimProcessing', { options: [['daily', 'Every day'], ['period', 'Once per period']] }),
      field('Max adds per period (0 = unlimited)', 'waivers.maxAddsPerPeriod', { type: 'number', min: 0 }),
      field('Max adds per season (0 = unlimited)', 'waivers.maxAddsPerSeason', { type: 'number', min: 0 }),
      field('Max claims per period (0 = unlimited)', 'waivers.maxClaimsPerPeriod', { type: 'number', min: 0 }))));
  if (w.type === 'faab') box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'FAAB'),
    h('div', { class: 'grid' },
      field('Season budget', 'waivers.faabBudget', { type: 'number', min: 0 }),
      field('Minimum bid', 'waivers.faabMin', { type: 'number', min: 0 }),
      field('Bid increment', 'waivers.faabIncrement', { type: 'number', min: 0.1, step: 0.1 }),
      field('Tied bids go to', 'waivers.faabTie', { options: [['priority', 'Waiver priority'], ['time', 'Earliest claim']] }))));
};

/* ---------- Trades ---------- */
SECTION_FN.trades = function (box) {
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Trading'),
    h('div', { class: 'grid' },
      field('Allow trades', 'trades.enabled', { type: 'check' }),
      field('Enforce the trade deadline', 'trades.deadline', { type: 'check' }),
      field('Review', 'trades.review', { rerender: true, options: [['commissioner', 'Commissioner approves'], ['league', 'League vote can veto'], ['none', 'Processed instantly']] }),
      field('Review period (hours)', 'trades.reviewHours', { type: 'number', min: 0 }),
      App.league.settings.trades.review === 'league' ? field('Votes needed to veto', 'trades.vetoVotes', { type: 'number', min: 1 }) : null,
      field('Allow draft pick trades', 'trades.allowPicks', { type: 'check' }),
      field('Allow FAAB trades', 'trades.allowFaab', { type: 'check' }),
      field('Years of picks that can be traded', 'trades.maxPicksYears', { type: 'number', min: 0, max: 5 }))));
};

/* ---------- Draft ---------- */
SECTION_FN.draft = function (box) {
  var S = App.league.settings, d = S.draft, auction = d.type === 'auction';
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Draft format'),
    h('div', { class: 'grid' },
      field('Draft type', 'draft.type', { rerender: true, options: [['snake', 'Snake'], ['linear', 'Linear'], ['third_round_reversal', 'Snake, third-round reversal'], ['auction', 'Auction'], ['none', 'No draft (free agency)']] }),
      field('Rounds (0 = fill the roster)', 'draft.rounds', { type: 'number', min: 0, max: 60, hint: 'Currently ' + Engine.draftRounds(S) + ' rounds.' }),
      field('Draft order', 'draft.order', { options: [['random', 'Random'], ['manual', 'Set by commissioner'], ['reverseStandings', 'Reverse of last standings']] }),
      field('Pick clock (seconds)', 'draft.pickSeconds', { type: 'number', min: 0, hint: 'Stored for live drafts.' }),
      field('Allow auto-pick on timeout', 'draft.autoPick', { type: 'check' }),
      field('Allow pick trading', 'draft.tradePicks', { type: 'check' }),
      field('Draft date', 'draft.date', { type: 'date' }))));
  if (auction) box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Auction'),
    h('div', { class: 'grid' },
      field('Budget per team', 'draft.auctionBudget', { type: 'number', min: 1 }),
      field('Minimum bid', 'draft.auctionMinBid', { type: 'number', min: 0 }),
      field('Bid increment', 'draft.auctionIncrement', { type: 'number', min: 1 }),
      field('Nomination order', 'draft.auctionNominations', { options: [['rotate', 'Rotate through teams'], ['free', 'Anyone, any time']] }),
      field('Bid clock (seconds)', 'draft.auctionSeconds', { type: 'number', min: 0 }),
      field('Nomination clock (seconds)', 'draft.nominationSeconds', { type: 'number', min: 0 }))));
  if (d.order === 'manual') {
    box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Manual draft order'),
      h('label', { class: 'f' }, h('span', null, 'Team names or ids, first pick first, one per line'),
        h('textarea', { on: { change: function (e) {
          var lines = e.target.value.split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
          d.manualOrder = lines.map(function (x) { var t = App.league.teams.find(function (t) { return t.id === x || t.name === x; }); return t && t.id; }).filter(Boolean); save(); toast(d.manualOrder.length + ' teams ordered'); } } },
          d.manualOrder.map(teamName).join('\n')))));
  }
};

/* ---------- Keepers & salary cap ---------- */
SECTION_FN.keepers = function (box) {
  var S = App.league.settings, k = S.keepers, c = S.salaryCap;
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Keepers'),
    h('div', { class: 'grid' },
      field('Keeper league', 'keepers.enabled', { type: 'check', rerender: true }),
      k.enabled ? [
        field('Max keepers', 'keepers.maxKeepers', { type: 'number', min: 0 }),
        field('Keeper cost', 'keepers.cost', { rerender: true, options: [['round', 'Draft round'], ['salary', 'Salary'], ['none', 'Free']] }),
        k.cost === 'round' ? field('Rounds earlier each year', 'keepers.roundEscalation', { type: 'number', min: 0 }) : null,
        k.cost === 'salary' ? field('Salary increase per year ($)', 'keepers.salaryInflation', { type: 'number', min: 0 }) : null,
        field('Max years a player can be kept (0 = no limit)', 'keepers.maxYears', { type: 'number', min: 0 }),
        field('Allow first-round keepers', 'keepers.firstRoundAllowed', { type: 'check' })] : null)));
  box.appendChild(h('div', { class: 'panel' }, h('h3', null, 'Salary cap and contracts'),
    h('div', { class: 'grid' },
      field('Use a salary cap', 'salaryCap.enabled', { type: 'check', rerender: true }),
      c.enabled ? [
        field('Cap ($)', 'salaryCap.cap', { type: 'number', min: 0 }),
        field('Cap type', 'salaryCap.hardCap', { bool: true, options: [[true, 'Hard cap (blocked)'], [false, 'Soft cap (warning)']] }),
        field('Minimum salary ($)', 'salaryCap.minSalary', { type: 'number', min: 0 }),
        field('Longest contract (years)', 'salaryCap.contractYearsMax', { type: 'number', min: 1 }),
        field('Injured list counts against cap', 'salaryCap.countIL', { type: 'check' }),
        field('Minors count against cap', 'salaryCap.countMinors', { type: 'check' })] : null)));
};

/* ---------- Backup, restore, share rules ---------- */
function download(filename, text) {
  var get = (window.claude && window.claude.use) ? window.claude.use('downloads') : Promise.resolve(null);
  get.then(function (d) {
    if (!d) { toast('Downloads are not available here. Use Copy instead.'); return; }
    d.save({ filename: filename, data: text }).then(function () { toast('Saved ' + filename); }, function (e) { if (e && e.code !== 'declined') toast('Could not save: ' + (e.message || e.code)); });
  });
}
function copyText(text) {
  var ok = function () { toast('Copied'); };
  try { navigator.clipboard.writeText(text).then(ok, function () { toast('Copy blocked. Select the text in the box and copy it.'); }); }
  catch (e) { toast('Copy blocked. Select the text in the box and copy it.'); }
}
SECTION_FN.backup = function (box) {
  var L = App.league, rulesBox = h('textarea', { id: 'rules-json', 'aria-label': 'League rules JSON', spellcheck: 'false' }, JSON.stringify(L.settings, null, 2));
  box.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'League rules (settings only)'),
    h('p', { class: 'muted small' }, 'Share these with another league or keep them as a template. Missing options are filled with defaults when you apply them.'),
    rulesBox,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', on: { click: function () { copyText(rulesBox.value); } } }, 'Copy'),
      h('button', { class: 'btn', on: { click: function () { download((L.settings.general.name || 'league') + ' rules.json', JSON.stringify(L.settings, null, 2)); } } }, 'Save file'),
      h('button', { class: 'btn primary', on: { click: function () {
        try { var s = Engine.normalizeSettings(JSON.parse(rulesBox.value)); L.settings = s; Engine.resizeTeams(L); save(); toast('Rules applied'); render(); }
        catch (e) { toast('That is not valid JSON: ' + e.message); } } } }, 'Apply these rules'))));
  var fileIn = h('input', { type: 'file', accept: '.json,application/json', id: 'restore-file', 'aria-label': 'Choose a backup file' });
  fileIn.addEventListener('change', function () {
    var f = fileIn.files[0]; if (!f) return; var r = new FileReader();
    r.onload = function () { restoreLeague(String(r.result)); }; r.readAsText(f);
  });
  var pasteBox = h('textarea', { id: 'restore-text', placeholder: 'Paste a full league backup here', 'aria-label': 'Paste a league backup' });
  box.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Full league backup'),
    h('p', { class: 'muted small' }, 'Includes teams, players, rosters, draft, schedule, stats and results. Your league autosaves in this browser, so a backup file is your safety net and the way to move to another device.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', on: { click: function () { download((L.settings.general.name || 'league') + ' backup.json', JSON.stringify(L)); } } }, 'Save backup file'),
      h('button', { class: 'btn', on: { click: function () { copyText(JSON.stringify(L)); } } }, 'Copy backup')),
    h('label', { class: 'f' }, h('span', null, 'Restore from a file'), fileIn), pasteBox,
    h('div', { class: 'actions' }, h('button', { class: 'btn', on: { click: function () { restoreLeague(pasteBox.value); } } }, 'Restore from pasted text'),
      h('button', { class: 'btn danger', on: { click: function () { App.ui.confirmReset = !App.ui.confirmReset; render(); } } }, 'Start over...')),
    App.ui.confirmReset ? note('This deletes the league stored in this browser. Save a backup first.') : null,
    App.ui.confirmReset ? h('div', { class: 'actions' }, h('button', { class: 'btn danger', on: { click: function () {
      App.league = newLeagueFrom(Engine.applyPreset('h2h_each')); App.ui.confirmReset = false; saveNow(); render(); toast('League reset'); } } }, 'Yes, delete everything'),
      h('button', { class: 'btn', on: { click: function () { App.ui.confirmReset = false; render(); } } }, 'Cancel')) : null));
};
function restoreLeague(text) {
  try {
    var L = JSON.parse(text);
    if (!L || !L.settings || !L.teams) throw new Error('this does not look like a league backup');
    L.settings = Engine.normalizeSettings(L.settings); App.league = L; saveNow(); render(); toast('League restored');
  } catch (e) { toast('Could not restore: ' + e.message); }
}
