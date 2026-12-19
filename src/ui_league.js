/* ============================================================
   League tabs: teams, players, draft, rosters, matchups, standings, playoffs, moves
   ============================================================ */
function freeAgents() { var o = Engine.ownedIds(App.league); return App.league.players.filter(function (p) { return !o[p.id]; }); }
function posLabel(p) {
  var el = Engine.eligiblePositions(p, App.league.settings), first = (p.pos || [])[0], hasOF = el.indexOf('OF') >= 0;
  var rest = el.filter(function (x) { return x !== first && x !== 'DH' && !(hasOF && (x === 'LF' || x === 'CF' || x === 'RF')); });
  return (first ? [first] : []).concat(rest).join('/');
}
function lineText(o) {
  if (o && o.bat) { var b = Engine.batStats(o.bat); return (o.bat.HR || 0) + ' HR, ' + (o.bat.R || 0) + ' R, ' + (o.bat.RBI || 0) + ' RBI, ' + (o.bat.SB || 0) + ' SB, ' + Engine.fmtStat('B_AVG', b.B_AVG) + ' AVG'; }
  if (o && o.pit) { var q = Engine.pitStats(o.pit); return Math.round(o.pit.IP || 0) + ' IP, ' + (o.pit.W || 0) + ' W, ' + (o.pit.SV || 0) + ' SV, ' + Math.round(o.pit.K || 0) + ' K, ' + Engine.fmtStat('P_ERA', q.P_ERA) + ' ERA'; }
  return '';
}
function projLine(p) { return lineText(p.proj); }
function curLine(p) { return p.cur ? lineText(p.cur) : ''; }
function applyLineup(teamId, lineup) {
  var m = {}; lineup.forEach(function (x) { m[x.playerId] = x.slot; });
  App.league.rosters[teamId].forEach(function (r) { if (m[r.playerId]) r.slot = m[r.playerId]; });
}
function dataBanner() {
  var m = App.league.dataMeta; if (!m) return null;
  if ((m.schema || 1) >= 2) return note('Real MLB data for the ' + m.season + ' season, ' + (m.asOf === 'preseason' ? 'before opening day' : 'through ' + m.asOf) + ' (updated ' + String(m.updated || '').slice(0, 10) + '). Rankings use ' + (m.basisSeason ? m.basisSeason + ' season totals' : 'season-to-date totals') + '; positions use games played this season and last. Source: ' + m.source + '. In the Matchups tab, "Sync real stats" fills a period from the daily files.', 'info');
  return note('Real MLB data: ' + m.season + ' season, ' + m.asOf + '. Source: ' + m.source + '. Positions come from games played in ' + m.season + '. Weekly stats are simulated from these season totals unless you import real ones in the Matchups tab.', 'info');
}
function missingStatsNote() {
  var m = App.league.dataMeta; if (!m) return null; var S = App.league.settings, isCat = CAT_TYPES.indexOf(S.scoring.type) >= 0;
  var ids = (isCat ? Engine.enabledCats(S) : Engine.pointStats(S)).map(function (x) { return x.id; }).filter(function (id) { return m.notInData.indexOf(id) >= 0; });
  if (!ids.length) return null;
  var words = { P_HLD: 'holds', P_SVH: 'holds (so SV+H counts saves only)', P_BS: 'blown saves', P_QS: 'quality starts', P_NH: 'no-hitters' };
  return note('This data source is missing ' + ids.map(function (id) { return words[id] || Engine.STAT_BY_ID[id].name.toLowerCase(); }).join(', ') + ', which your scoring uses. The missing parts count as zero for every player. Turn them off in Settings, or import weekly stats that include them.');
}
function sampleBanner() {
  var n = App.league.players.filter(function (p) { return p.sample; }).length;
  return n ? note(n + ' of the players are synthetic sample players so you can try every feature. Import your own player list in the Players tab and the samples can be removed there.', 'info') : null;
}

/* ---------- Teams ---------- */
RENDERERS.teams = function (main) {
  var L = App.league, S = L.settings, divs = S.general.divisions;
  main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Teams'),
    table(['#', 'Team name', 'Owner', divs.enabled ? 'Division' : null, 'FAAB left', 'Waiver priority', 'Auction $'].filter(Boolean), L.teams.map(function (t, i) {
      return h('tr', null, h('td', null, i + 1),
        h('td', null, h('input', { type: 'text', value: t.name, 'aria-label': 'Team name ' + (i + 1), on: { change: function (e) { t.name = e.target.value || t.name; save(); render(); } } })),
        h('td', null, h('input', { type: 'text', value: t.owner, 'aria-label': 'Owner ' + (i + 1), on: { change: function (e) { t.owner = e.target.value; save(); } } })),
        divs.enabled ? h('td', null, h('select', { 'aria-label': 'Division ' + (i + 1), on: { change: function (e) { t.division = +e.target.value; save(); } } },
          divs.names.slice(0, divs.count).map(function (n, d) { return h('option', { value: d, selected: t.division === d }, n); }))) : null,
        h('td', null, h('input', { type: 'number', value: t.faab, min: 0, 'aria-label': 'FAAB ' + (i + 1), on: { change: function (e) { t.faab = +e.target.value || 0; save(); } } })),
        h('td', null, h('input', { type: 'number', value: t.waiverPriority, min: 1, 'aria-label': 'Priority ' + (i + 1), on: { change: function (e) { t.waiverPriority = +e.target.value || 1; save(); } } })),
        h('td', null, h('input', { type: 'number', value: t.budget, min: 0, 'aria-label': 'Budget ' + (i + 1), on: { change: function (e) { t.budget = +e.target.value || 0; save(); } } })));
    }))));
};

/* ---------- Players ---------- */
function parseCSV(text) {
  var rows = [], row = [], cur = '', q = false;
  for (var i = 0; i < text.length; i++) {
    var c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(function (r) { return r.some(function (x) { return x.trim(); }); });
}
/* Columns: name, team, pos (e.g. "SS/2B"), id (optional), then B_xx / P_xx stat columns (season totals) */
function importPlayers(text) {
  var rows = parseCSV(text); if (rows.length < 2) throw new Error('need a header row and at least one player');
  var head = rows[0].map(function (x) { return x.trim(); }), idx = {}; head.forEach(function (c, i) { idx[c.toLowerCase()] = i; });
  if (idx.name == null) throw new Error('missing a "name" column');
  var L = App.league, added = 0, used = {}; L.players.forEach(function (p) { used[p.id] = true; });
  rows.slice(1).forEach(function (r, k) {
    var p = { id: (idx.id != null && r[idx.id]) ? r[idx.id].trim() : 'i' + Date.now().toString(36) + k, name: r[idx.name].trim(), team: idx.team != null ? r[idx.team].trim() : '',
      pos: idx.pos != null ? r[idx.pos].split(/[\/ ,]+/).map(function (x) { return x.trim().toUpperCase(); }).filter(Boolean) : [], gp: {}, injured: idx.injured != null && /^(1|y|yes|true)$/i.test(r[idx.injured] || ''), proj: {} };
    if (!p.name || used[p.id]) return;
    head.forEach(function (c, i) {
      var m = /^([BP])_(\w+)$/i.exec(c); if (!m || r[i] === '' || r[i] == null) return;
      var side = m[1].toUpperCase() === 'B' ? 'bat' : 'pit', key = m[2].toUpperCase() === 'SO' ? 'SO' : m[2];
      var raw = side === 'bat' ? Engine.BAT_RAW : Engine.PIT_RAW; var kk = raw.filter(function (x) { return x.toUpperCase() === key.toUpperCase(); })[0]; if (!kk) return;
      (p.proj[side] = p.proj[side] || {})[kk] = kk === 'IP' ? Engine.parseIP(r[i]) : parseFloat(r[i]) || 0;
    });
    if (!p.pos.length) p.pos = [p.proj.pit ? 'SP' : 'UT'];
    used[p.id] = true; L.players.push(p); added++;
  });
  L.players.sort(function (a, b) { return (a.rank || 9999) - (b.rank || 9999); });
  return added;
}
RENDERERS.players = function (main) {
  var L = App.league, S = L.settings, q = App.ui.pq || '', pos = App.ui.ppos || '', tm = App.ui.pteam || '', owned = Engine.ownedIds(L);
  var csv = h('textarea', { id: 'player-csv', placeholder: 'name,team,pos,B_AB,B_H,B_HR,B_R,B_RBI,B_SB\nJane Doe,NYY,SS/2B,540,150,22,80,70,12', 'aria-label': 'Player CSV' });
  var meta = L.dataMeta;
  main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Player data'),
    dataBanner(), meta ? null : note('This league has no real MLB data loaded yet.'), sampleBanner(), missingStatsNote(),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', on: { click: function (e) { e.target.disabled = true; loadMlbData().then(function (r) { render(); toast(r.loaded + ' MLB players loaded' + (r.keptRostered ? ', ' + r.keptRostered + ' rostered players kept' : '')); }, function (err) { e.target.disabled = false; toast('Could not load the MLB data file: ' + err.message); }); } } }, meta ? 'Reload MLB ' + meta.season + ' players' : 'Load real MLB players'),
      h('button', { class: 'btn', on: { click: function () { Engine.rankPlayers(L.players, S); save(); render(); toast('Ranked for ' + scoringLabel(S.scoring.type) + ' scoring'); } } }, 'Re-rank for my scoring')),
    h('p', { class: 'hint' }, 'Rank = value under this league\'s scoring (season points, or summed category z-scores), with no positional adjustment. It refreshes when the draft starts.'),
    h('details', null, h('summary', { style: 'cursor:pointer' }, 'Import your own players from a CSV'), h('div', { class: 'stack', style: 'margin-top:10px' },
      h('p', { class: 'muted small' }, 'Columns: name, team, pos (separate several with "/"), optional id and injured, plus season stat columns. Batting columns start with B_ and pitching columns with P_ (B_HR, B_SB, P_IP, P_K, P_SV...).'), csv,
      h('div', { class: 'actions' },
        h('button', { class: 'btn', on: { click: function () { try { var n = importPlayers(csv.value); save(); toast(n + ' players added'); render(); } catch (e) { toast('Import failed: ' + e.message); } } } }, 'Import players'),
        h('button', { class: 'btn', on: { click: function () { L.players = L.players.filter(function (p) { return !p.sample; }).concat(Engine.samplePlayers(320, Date.now() % 1000 + 1)); save(); render(); toast('Synthetic sample players added'); } } }, 'Add synthetic sample players'),
        h('button', { class: 'btn danger', on: { click: function () { var keep = L.players.filter(function (p) { return !p.sample || owned[p.id]; }); var gone = L.players.length - keep.length; L.players = keep; save(); render(); toast(gone + ' unrostered sample players removed'); } } }, 'Remove unrostered samples'))))));
  var teamsList = L.mlbTeams ? L.mlbTeams.map(function (t) { return t.abbr; }).sort() : Object.keys(L.players.reduce(function (a, p) { if (p.team) a[p.team] = 1; return a; }, {})).sort();
  var hasCur = L.players.some(function (p) { return p.cur; });
  var shown = L.players.filter(function (p) {
    return (!pos || Engine.eligiblePositions(p, S).indexOf(pos) >= 0) && (!tm || p.team === tm) && (!q || p.name.toLowerCase().indexOf(q.toLowerCase()) >= 0); });
  main.appendChild(h('div', { class: 'panel stack' }, h('div', { class: 'bar' }, h('h3', null, 'Player pool (' + shown.length + ')'),
    h('div', { class: 'actions' },
      h('input', { type: 'text', placeholder: 'Search name', value: q, 'aria-label': 'Search players', on: { change: function (e) { App.ui.pq = e.target.value; render(); } } }),
      h('select', { 'aria-label': 'Position filter', style: 'width:110px', on: { change: function (e) { App.ui.ppos = e.target.value; render(); } } },
        h('option', { value: '' }, 'All positions'), Engine.POSITIONS.map(function (x) { return h('option', { value: x, selected: pos === x }, x); })),
      h('select', { 'aria-label': 'MLB team filter', style: 'width:110px', on: { change: function (e) { App.ui.pteam = e.target.value; render(); } } },
        h('option', { value: '' }, 'All teams'), teamsList.map(function (x) { return h('option', { value: x, selected: tm === x }, x); })))),
    shown.length ? table(['Rank', 'Player', 'MLB', 'Pos', 'Age', meta ? (meta.basisSeason || meta.season) + ' stats' : 'Stats', hasCur ? meta.season + ' to date' : null, 'Status'].filter(Boolean), shown.slice(0, 120).map(function (p) {
      return h('tr', null, h('td', { class: 'n' }, p.rank || ''), h('td', null, h('b', null, p.name), p.sample ? h('span', { class: 'pill', style: 'margin-left:6px' }, 'sample') : null), h('td', null, p.team), h('td', null, posLabel(p)),
        h('td', { class: 'n' }, p.born ? S.general.season - p.born : ''), h('td', { class: 'muted' }, projLine(p)), hasCur ? h('td', { class: 'muted' }, curLine(p)) : null, h('td', null, owned[p.id] ? h('span', { class: 'pill good' }, teamName(owned[p.id])) : h('span', { class: 'pill' }, 'free agent')));
    }), { maxHeight: 520 }) : h('div', { class: 'empty' }, L.players.length ? 'No players match.' : 'No players yet. Load the MLB players above.'),
    shown.length > 120 ? h('p', { class: 'hint' }, 'Showing the first 120. Use search and filters to narrow the list.') : null));
  if (L.mlbTeams) {
    var divName = { E: 'East', C: 'Central', W: 'West' }, counts = {}; L.players.forEach(function (p) { counts[p.team] = (counts[p.team] || 0) + 1; });
    main.appendChild(h('details', { class: 'panel' }, h('summary', { style: 'cursor:pointer;font:600 19px var(--font-display)' }, 'MLB teams (' + L.mlbTeams.length + ')'),
      h('div', { style: 'margin-top:12px' }, table(['Team', 'Name', 'Division', { t: meta.season + ' record', n: 1 }, { t: 'Players in pool', n: 1 }], L.mlbTeams.map(function (t) {
        return h('tr', null, h('td', null, h('b', null, t.abbr)), h('td', null, t.name), h('td', null, t.lg + ' ' + (divName[t.div] || '')), h('td', { class: 'n' }, t.w || t.l ? t.w + '-' + t.l : ''), h('td', { class: 'n' }, counts[t.abbr] || 0)); })))));
  }
};

/* ---------- Draft ---------- */
RENDERERS.draft = function (main) {
  var L = App.league, S = L.settings, d = L.draft, type = S.draft.type;
  if (type === 'none') { main.appendChild(h('div', { class: 'panel' }, h('h3', null, 'No draft'), h('p', { class: 'muted' }, 'This league has no draft. Add players to teams from the Waivers & trades tab, or change the draft type in Settings.'))); return; }
  var auction = type === 'auction', box = h('div', { class: 'stack' });
  main.appendChild(box);
  if (!L.players.length) { box.appendChild(h('div', { class: 'empty' }, 'Add players first (Players tab).')); return; }
  if (d.status === 'pending' || (!auction && !d.picks.length)) {
    box.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Draft setup'), dataBanner(), sampleBanner(), missingStatsNote(),
      h('p', null, (auction ? 'Auction, $' + S.draft.auctionBudget + ' per team, ' : (type.replace(/_/g, ' ') + ', ')) + Engine.draftRounds(S) + ' rounds, ' + L.teams.length + ' teams, ' + L.players.length + ' players in the pool.'),
      Engine.draftRounds(S) * L.teams.length > L.players.length ? note('The pool has fewer players than the draft needs (' + Engine.draftRounds(S) * L.teams.length + '). Add more players or reduce the roster.') : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', on: { click: function () {
        Engine.rankPlayers(L.players, S);
        if (!auction) Engine.buildDraftOrder(L, Date.now() % 100000);
        d.status = 'live'; save(); render(); } } }, auction ? 'Start auction' : 'Set order and start draft'))));
    return;
  }
  var avail = freeAgents();
  var search = h('input', { type: 'text', placeholder: 'Search available players', 'aria-label': 'Search available players', value: App.ui.dq || '', on: { change: function (e) { App.ui.dq = e.target.value; render(); } } });
  var list = avail.filter(function (p) { return !App.ui.dq || p.name.toLowerCase().indexOf(App.ui.dq.toLowerCase()) >= 0; }).slice(0, 25);
  if (!auction) {
    var pk = Engine.nextPick(L);
    box.appendChild(h('div', { class: 'panel stack' }, h('div', { class: 'bar' },
      h('h3', null, pk ? 'On the clock: ' + teamName(pk.owner) : 'Draft complete'),
      pk ? h('span', { class: 'pill good' }, 'Round ' + pk.round + ', pick ' + pk.pick + ' (#' + pk.no + ')') : h('span', { class: 'pill' }, 'Rosters are set')),
      pk ? h('div', { class: 'toolbar' }, h('label', { class: 'f' }, h('span', null, 'Search'), search),
        h('button', { class: 'btn', on: { click: function () { try { Engine.makePick(L, Engine.autoPickFor(L, pk.owner, avail).id); save(); render(); } catch (e) { toast(e.message); } } } }, 'Auto-pick best available')) : null,
      pk ? table(['Rank', 'Player', 'Pos', 'Projection', ''], list.map(function (p) {
        return h('tr', null, h('td', { class: 'n' }, p.rank || ''), h('td', null, h('b', null, p.name)), h('td', null, posLabel(p)), h('td', { class: 'muted' }, projLine(p)),
          h('td', null, h('button', { class: 'btn primary', on: { click: function () { try { Engine.makePick(L, p.id); save(); render(); } catch (e) { toast(e.message); } } } }, 'Draft')));
      }), { maxHeight: 360 }) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', on: { click: function () {
        var done = d.picks.filter(function (x) { return x.playerId; }); if (!done.length) return toast('No picks to undo');
        var last = done[done.length - 1]; L.rosters[last.owner] = L.rosters[last.owner].filter(function (r) { return r.playerId !== last.playerId; });
        last.playerId = null; d.status = 'live'; save(); render(); } } }, 'Undo last pick'))));
    var cols = L.teams.length, pm = pmap();
    var order = d.order, cells = [h('div', { class: 'hd' }, 'Rd')];
    order.forEach(function (tid) { cells.push(h('div', { class: 'hd' }, teamName(tid))); });
    for (var r = 1; r <= d.rounds; r++) {
      cells.push(h('div', { class: 'hd' }, r));
      order.forEach(function (tid) {
        var pick = d.picks.find(function (x) { return x.round === r && (Engine.draftDirection(type, r) === 1 ? order.indexOf(tid) : order.length - 1 - order.indexOf(tid)) === x.pick - 1; });
        var p = pick && pick.playerId ? pm[pick.playerId] : null;
        cells.push(h('div', { class: 'cell' + (pk && pick && pick.no === pk.no ? ' cur' : '') }, p ? [h('b', null, p.name), posLabel(p)] : [h('span', { class: 'muted' }, pick ? '#' + pick.no : '')]));
      });
    }
    box.appendChild(h('div', { class: 'panel' }, h('h3', { style: 'margin-bottom:10px' }, 'Draft board'),
      h('div', { class: 'board', style: 'grid-template-columns:44px repeat(' + cols + ',minmax(112px,1fr))' }, cells)));
    return;
  }
  /* Auction */
  var pSel = h('select', { id: 'auc-player', 'aria-label': 'Player' }, avail.slice(0, 80).map(function (p) { return h('option', { value: p.id }, p.name + ' (' + posLabel(p) + ')'); }));
  var tSel = h('select', { id: 'auc-team', 'aria-label': 'Winning team' }, L.teams.map(function (t) { return h('option', { value: t.id }, t.name + ' ($' + t.budget + ', max $' + Engine.maxBid(L, t.id) + ')'); }));
  var price = h('input', { type: 'number', id: 'auc-price', min: S.draft.auctionMinBid, value: S.draft.auctionMinBid, 'aria-label': 'Winning bid' });
  box.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Record an auction result'),
    h('div', { class: 'toolbar' }, h('label', { class: 'f' }, h('span', null, 'Player'), pSel), h('label', { class: 'f' }, h('span', null, 'Winning team'), tSel), h('label', { class: 'f' }, h('span', null, 'Price ($)'), price),
      h('button', { class: 'btn primary', on: { click: function () {
        try { Engine.awardAuction(L, pSel.value, tSel.value, +price.value); d.status = L.teams.every(function (t) { return L.rosters[t.id] && L.rosters[t.id].length >= Engine.draftRounds(S); }) ? 'complete' : 'live'; save(); render(); }
        catch (e) { toast(e.message); } } } }, 'Award player')),
    table(['Team', 'Budget left', 'Roster spots left', 'Max bid'], L.teams.map(function (t) {
      return h('tr', null, h('td', null, t.name), h('td', { class: 'n' }, '$' + t.budget), h('td', { class: 'n' }, Math.max(0, Engine.draftRounds(S) - (L.rosters[t.id] || []).length)), h('td', { class: 'n' }, '$' + Engine.maxBid(L, t.id))); })),
    d.nominations.length ? h('div', null, h('h3', { style: 'font-size:16px;margin:6px 0' }, 'Results so far'), table(['Player', 'Team', 'Price'], d.nominations.slice().reverse().slice(0, 40).map(function (n) {
      var p = playerById(n.playerId); return h('tr', null, h('td', null, p ? p.name : n.playerId), h('td', null, teamName(n.team)), h('td', { class: 'n' }, '$' + n.price)); }), { maxHeight: 280 })) : null));
};

/* ---------- Rosters ---------- */
RENDERERS.rosters = function (main) {
  var L = App.league, S = L.settings, tid = App.ui.rteam && L.teams.some(function (t) { return t.id === App.ui.rteam; }) ? App.ui.rteam : L.teams[0].id, pm = pmap();
  var roster = L.rosters[tid] = L.rosters[tid] || [], issues = Engine.validateRoster(L, tid);
  var slotOpts = Engine.SLOT_ORDER.filter(function (k) { return (S.roster.slots[k] || 0) > 0; });
  var fa = freeAgents().slice(0, 60);
  var faSel = h('select', { id: 'add-fa', 'aria-label': 'Free agent to add' }, fa.map(function (p) { return h('option', { value: p.id }, p.name + ' (' + posLabel(p) + ')'); }));
  main.appendChild(h('div', { class: 'panel stack' }, h('div', { class: 'toolbar' },
    h('label', { class: 'f' }, h('span', null, 'Team'), teamSelect(tid, function (v) { App.ui.rteam = v; render(); }, 'roster-team')),
    h('button', { class: 'btn', on: { click: function () { applyLineup(tid, Engine.autoLineup(L, tid, function (p) { return -(p.rank || 9999); })); save(); render(); toast('Best lineup set'); } } }, 'Set best lineup'),
    h('button', { class: 'btn', on: { click: function () { var n = autoAllLineups(); save(); render(); toast('Best lineups set for ' + n + ' teams'); } } }, 'Set best lineup for all teams'),
    S.salaryCap.enabled ? h('span', { class: 'pill' }, 'Payroll $' + Engine.payroll(L, tid) + ' of $' + S.salaryCap.cap) : null,
    h('span', { class: 'pill ' + (issues.length ? 'bad' : 'good') }, issues.length ? issues.length + ' lineup problem' + (issues.length > 1 ? 's' : '') : 'Lineup is legal')),
    issues.length ? h('ul', { class: 'issues' }, issues.map(function (x) { return h('li', null, x); })) : null,
    roster.length ? table(['Slot', 'Player', 'Pos', 'Projection', S.salaryCap.enabled || S.keepers.enabled ? 'Salary' : null, ''].filter(Boolean), roster.slice().sort(function (a, b) { return Engine.SLOT_ORDER.indexOf(a.slot) - Engine.SLOT_ORDER.indexOf(b.slot); }).map(function (r) {
      var p = pm[r.playerId] || { name: r.playerId, pos: [] };
      return h('tr', null,
        h('td', null, h('select', { 'aria-label': 'Slot for ' + p.name, on: { change: function (e) { r.slot = e.target.value; save(); render(); } } }, slotOpts.map(function (k) { return h('option', { value: k, selected: r.slot === k }, k); }))),
        h('td', null, h('b', null, p.name), p.injured ? h('span', { class: 'pill warn', style: 'margin-left:6px' }, 'injured') : null), h('td', null, posLabel(p)), h('td', { class: 'muted' }, projLine(p)),
        S.salaryCap.enabled || S.keepers.enabled ? h('td', null, h('input', { type: 'number', min: 0, value: r.salary || 0, 'aria-label': 'Salary ' + p.name, on: { change: function (e) { r.salary = +e.target.value || 0; save(); render(); } } })) : null,
        h('td', null, h('button', { class: 'btn ghost danger', on: { click: function () { L.rosters[tid] = roster.filter(function (x) { return x.playerId !== r.playerId; }); L.transactions.push({ type: 'drop', team: tid, playerId: r.playerId, period: L.currentPeriod }); save(); render(); } } }, 'Drop')));
    })) : h('div', { class: 'empty' }, 'This roster is empty. Run the draft or add a free agent below.'),
    h('div', { class: 'toolbar' }, h('label', { class: 'f' }, h('span', null, 'Add a free agent directly (commissioner)'), faSel),
      h('button', { class: 'btn', disabled: !fa.length, on: { click: function () { roster.push({ playerId: faSel.value, slot: 'BN', salary: 0, years: 0, acquired: 'commissioner' }); save(); render(); } } }, 'Add to roster'))));
};

/* ---------- Matchups ---------- */
function autoAllLineups() {
  var L = App.league, n = 0;
  L.teams.forEach(function (t) { if ((L.rosters[t.id] || []).length) { applyLineup(t.id, Engine.autoLineup(L, t.id, function (p) { return -(p.rank || 9999); })); n++; } });
  return n;
}
function snapshotLineups(p) {
  var L = App.league; L.lineups[p] = L.lineups[p] || {};
  L.teams.forEach(function (t) {      // a team that never set a lineup gets its best one, so nobody scores zero by accident
    var r = L.rosters[t.id] || [];
    if (r.length && !r.some(function (x) { var d = Engine.SLOT_DEFS[x.slot]; return d && !d.bench; })) applyLineup(t.id, Engine.autoLineup(L, t.id, function (pl) { return -(pl.rank || 9999); }));
  });
  L.teams.forEach(function (t) { L.lineups[p][t.id] = (L.rosters[t.id] || []).map(function (r) { return { playerId: r.playerId, slot: r.slot }; }); });
}
/* Fill a period's stats from the daily files the update job publishes (docs/daily/<year>/<date>.json). */
function syncPeriodStats(p) {
  var L = App.league, S = L.settings, rg = Engine.periodRange(S, p), dates = [], d = new Date(rg.start + 'T00:00:00Z'), end = new Date(rg.end + 'T00:00:00Z');
  while (d <= end) { dates.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  var byId = {}; L.players.forEach(function (pl) { byId[pl.id] = pl; });
  return Promise.all(dates.map(function (dt) {
    return fetch('daily/' + dt.slice(0, 4) + '/' + dt + '.json').then(function (r) { return r.ok ? r.json() : null; }, function () { return null; });
  })).then(function (days) {
    var stats = {}, loaded = 0, unmatched = {}, missing = [];
    days.forEach(function (day, i) {
      if (!day) { missing.push(dates[i]); return; } loaded++;
      Object.keys(day.players || {}).forEach(function (pid) {
        var e = day.players[pid], base = 'mlb' + pid, hasB = e.b && Object.keys(e.b).length, hasP = e.p && Object.keys(e.p).length;
        function target(side) {
          if (byId[base + (side === 'bat' ? '-b' : '-p')]) return base + (side === 'bat' ? '-b' : '-p');   // two-way player split in two records
          return byId[base] ? base : null;
        }
        [['bat', e.b, hasB], ['pit', e.p, hasP]].forEach(function (x) {
          if (!x[2]) return; var id = target(x[0]); if (!id) { unmatched[pid] = 1; return; }
          var line = (stats[id] = stats[id] || {})[x[0]] = (stats[id] || {})[x[0]] || {};
          Object.keys(x[1]).forEach(function (k) { if (k === 'IPO') line.IP = (line.IP || 0) + x[1][k] / 3; else line[k] = (line[k] || 0) + x[1][k]; });
          line.G = (line.G || 0) + 1;
        });
      });
    });
    return { stats: stats, loaded: loaded, total: dates.length, missing: missing, unmatched: Object.keys(unmatched).length, range: rg, players: Object.keys(stats).length };
  });
}
function importPeriodStats(p, text) {
  var rows = parseCSV(text); if (rows.length < 2) throw new Error('need a header row and data rows');
  var head = rows[0].map(function (x) { return x.trim(); }), L = App.league, count = 0; L.stats[p] = L.stats[p] || {};
  var idCol = head.map(function (x) { return x.toLowerCase(); }).indexOf('id'), nameCol = head.map(function (x) { return x.toLowerCase(); }).indexOf('name');
  rows.slice(1).forEach(function (r) {
    var pl = idCol >= 0 ? playerById(r[idCol].trim()) : L.players.find(function (x) { return x.name.toLowerCase() === (r[nameCol] || '').trim().toLowerCase(); });
    if (!pl) return; var line = {};
    head.forEach(function (c, i) { var m = /^([BP])_(\w+)$/i.exec(c); if (!m || r[i] === '') return;
      var side = m[1].toUpperCase() === 'B' ? 'bat' : 'pit', raw = side === 'bat' ? Engine.BAT_RAW : Engine.PIT_RAW, kk = raw.filter(function (x) { return x.toUpperCase() === m[2].toUpperCase(); })[0]; if (!kk) return;
      (line[side] = line[side] || {})[kk] = kk === 'IP' ? Engine.parseIP(r[i]) : parseFloat(r[i]) || 0; });
    L.stats[p][pl.id] = line; count++;
  });
  return count;
}
RENDERERS.matchups = function (main) {
  var L = App.league, S = L.settings, roto = S.scoring.type === 'roto', pts = S.scoring.type === 'h2h_points' || S.scoring.type === 'season_points';
  if (!roto && !L.schedule.length) {
    main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Schedule'), h('p', { class: 'muted' }, 'No schedule yet. The schedule follows your period, division and playoff settings.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', on: { click: function () { Engine.buildSchedule(L, Date.now() % 100000); L.currentPeriod = 1; save(); render(); } } }, 'Generate schedule')))); return;
  }
  var periods = roto ? Array.apply(null, Array(S.schedule.periods)).map(function (_, i) { return i + 1; }) : L.schedule.map(function (x) { return x.period; });
  var p = Math.min(App.ui.period || L.currentPeriod || 1, periods.length), sched = !roto && L.schedule[p - 1];
  var done = !!(L.stats[p] && Object.keys(L.stats[p]).length), scored = !!(L.results[p] && L.results[p].length);
  var csv = h('textarea', { id: 'stat-csv', placeholder: 'id,B_AB,B_H,B_HR,P_IP,P_K\np1,20,6,1,,', 'aria-label': 'Period stats CSV' });
  main.appendChild(h('div', { class: 'panel stack' }, h('div', { class: 'bar' }, h('h3', null, 'Period ' + p + (sched && sched.kind !== 'regular' ? ' (playoffs)' : '')),
    h('div', { class: 'actions' }, h('button', { class: 'btn', disabled: p <= 1, on: { click: function () { App.ui.period = p - 1; render(); } } }, 'Previous'),
      h('select', { 'aria-label': 'Period', style: 'width:90px', on: { change: function (e) { App.ui.period = +e.target.value; render(); } } }, periods.map(function (x) { return h('option', { value: x, selected: x === p }, 'Period ' + x); })),
      h('button', { class: 'btn', disabled: p >= periods.length, on: { click: function () { App.ui.period = p + 1; render(); } } }, 'Next'))),
    h('div', { class: 'actions' },
      h('span', { class: 'pill ' + (done ? 'good' : '') }, done ? 'Stats entered' : 'No stats yet'), !roto ? h('span', { class: 'pill ' + (scored ? 'good' : '') }, scored ? 'Scored' : 'Not scored') : null),
    h('div', { class: 'actions' },
      h('button', { class: 'btn', on: { click: function () { var n = autoAllLineups(); save(); render(); toast('Best lineups set for ' + n + ' teams'); } } }, 'Auto-set all lineups'),
      h('button', { class: 'btn', on: { click: function (e) {
        e.target.disabled = true;
        syncPeriodStats(p).then(function (r) {
          e.target.disabled = false;
          if (!r.loaded) { toast('No daily files found for ' + r.range.start + ' to ' + r.range.end + '. This only works on the GitHub Pages version once the daily job has run.'); return; }
          L.stats[p] = r.stats; save(); render();
          toast(r.loaded + ' of ' + r.total + ' days loaded (' + r.range.start + ' to ' + r.range.end + '), ' + r.players + ' players' + (r.missing.length ? '. Missing: ' + r.missing.slice(0, 4).join(', ') + (r.missing.length > 4 ? '...' : '') : '') + (r.unmatched ? '. ' + r.unmatched + ' players not in your pool' : ''));
        }); } } }, 'Sync real stats'),
      h('button', { class: 'btn', on: { click: function () {
        var rand = Engine.rng((Date.now() % 100000) + p), st = L.stats[p] = {}; L.players.forEach(function (pl) { if (pl.proj) st[pl.id] = Engine.simulateWeek(pl, rand, S.schedule.periods); });
        save(); render(); toast('Week simulated from player season stats for period ' + p); } } }, 'Simulate week from player stats'),
      h('button', { class: 'btn primary', disabled: !done, on: { click: function () {
        snapshotLineups(p); if (!roto) { L.results[p] = []; Engine.scorePeriod(L, p); }
        L.currentPeriod = Math.min(periods.length, Math.max(L.currentPeriod, p + 1)); save(); render(); toast('Period ' + p + ' scored'); } } }, roto ? 'Lock lineups for this period' : 'Score period'),
      h('button', { class: 'btn danger', disabled: !done && !scored, on: { click: function () { delete L.stats[p]; delete L.results[p]; delete L.lineups[p]; save(); render(); } } }, 'Clear period')),
    h('details', null, h('summary', { style: 'cursor:pointer' }, 'Enter real stats from a CSV'), h('div', { class: 'stack', style: 'margin-top:10px' },
      h('p', { class: 'muted small' }, 'One row per player with their stats for this period. Identify players with an id column or a name column. Stat columns use B_ and P_ names such as B_HR, B_SB, P_IP, P_K. Innings use baseball notation, 6.1 means six and one third.'), csv,
      h('button', { class: 'btn', on: { click: function () { try { var n = importPeriodStats(p, csv.value); save(); render(); toast('Stats for ' + n + ' players loaded'); } catch (e) { toast(e.message); } } } }, 'Load stats')))));
  if (roto) { main.appendChild(note('Rotisserie leagues have no weekly matchups. Stats from every period add up and teams are ranked in each category on the Standings tab.', 'info')); return; }
  var results = L.results[p] || [];
  main.appendChild(h('div', { class: 'stack' }, sched.games.map(function (g) {
    if (!g.away) return h('div', { class: 'match' }, h('b', null, teamName(g.home)), h('span', { class: 'pill' }, 'Bye'), h('span', null));
    var r = results.find(function (x) { return x.home === g.home && x.away === g.away; });
    var hs = r ? (pts ? r.homeScore.toFixed(S.scoring.decimalPoints) : S.scoring.type === 'h2h_most' ? r.homeCats : r.homeCats) : '-', as = r ? (pts ? r.awayScore.toFixed(S.scoring.decimalPoints) : r.awayCats) : '-';
    var hw = r && r.homeScore > r.awayScore, aw = r && r.awayScore > r.homeScore;
    var box = h('div', null, h('div', { class: 'match' }, h('b', { class: hw ? 'win' : '' }, teamName(g.home)), h('div', { class: 'sc' }, hs + '  :  ' + as), h('b', { class: aw ? 'win' : '', style: 'text-align:right' }, teamName(g.away))));
    if (r && r.rows) {
      var tbl = h('details', null, h('summary', { class: 'small muted', style: 'cursor:pointer;padding:4px 12px' }, 'Category detail' + (r.ties ? ' (' + r.ties + ' tied)' : '')),
        table(['Category', { t: teamName(g.home), n: 1 }, { t: teamName(g.away), n: 1 }, ''], r.rows.map(function (x) {
          return h('tr', null, h('td', null, Engine.STAT_BY_ID[x.id].label), h('td', { class: 'n' }, Engine.fmtStat(x.id, x.a)), h('td', { class: 'n' }, Engine.fmtStat(x.id, x.b)), h('td', null, x.w > 0 ? h('span', { class: 'pill good' }, 'home') : x.w < 0 ? h('span', { class: 'pill good' }, 'away') : h('span', { class: 'pill' }, 'tie'))); })));
      box.appendChild(tbl);
    }
    return box;
  })));
};

/* ---------- Standings ---------- */
RENDERERS.standings = function (main) {
  var L = App.league, S = L.settings, type = S.scoring.type;
  if (type === 'roto') {
    var r = Engine.rotoFromSeason(L), cats = Engine.enabledCats(S), ids = Object.keys(r.table).sort(function (a, b) { return r.table[b].total - r.table[a].total; });
    if (!Object.keys(L.stats).length) { main.appendChild(h('div', { class: 'empty' }, 'No stats yet. Enter or generate stats in the Matchups tab and lock lineups. Standings appear here.')); return; }
    main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Rotisserie standings'),
      table(['#', 'Team', { t: 'Total', n: 1 }].concat(cats.map(function (c) { return { t: c.label, n: 1 }; })), ids.map(function (id, i) {
        return h('tr', null, h('td', null, i + 1), h('td', null, h('b', null, teamName(id))), h('td', { class: 'n' }, h('b', null, r.table[id].total)),
          cats.map(function (c) { return h('td', { class: 'n' }, r.table[id].cats[c.id] + ' ', h('span', { class: 'muted small' }, '(' + Engine.fmtStat(c.id, Engine.allStats(r.totals[id])[c.id]) + ')')); })); }))));
    return;
  }
  var rows = Engine.standings(L), played = rows.some(function (x) { return x.w + x.l + x.t > 0; });
  if (!played) { main.appendChild(h('div', { class: 'empty' }, 'No results yet. Score a period in the Matchups tab and the standings appear here.')); return; }
  var divs = S.general.divisions;
  var pts = type === 'h2h_points' || type === 'season_points', dec = pts ? S.scoring.decimalPoints : 1;
  function tbl(list) {
    return table(['#', 'Team', { t: 'W', n: 1 }, { t: 'L', n: 1 }, { t: 'T', n: 1 }, { t: 'Pct', n: 1 }, { t: pts ? 'PF' : 'Score for', n: 1 }, { t: pts ? 'PA' : 'Score against', n: 1 }], list.map(function (x, i) {
      var inPo = S.schedule.playoffTeams && x.rank <= S.schedule.playoffTeams;
      return h('tr', null, h('td', null, x.rank), h('td', null, h('b', null, x.name), inPo ? h('span', { class: 'pill good', style: 'margin-left:6px' }, 'playoffs') : null),
        h('td', { class: 'n' }, x.w), h('td', { class: 'n' }, x.l), h('td', { class: 'n' }, x.t), h('td', { class: 'n' }, x.pct.toFixed(3).replace(/^0/, '')), h('td', { class: 'n' }, x.pf.toFixed(dec)), h('td', { class: 'n' }, x.pa.toFixed(dec))); }));
  }
  main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Standings'), tbl(rows),
    type === 'h2h_each' ? h('p', { class: 'hint' }, 'Each category counts as a game. Ties in the table are broken by: ' + S.schedule.tiebreakers.join(', ') + '.') : null));
  if (divs.enabled) divs.names.slice(0, divs.count).forEach(function (n, d) {
    main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, n + ' division'), tbl(rows.filter(function (x) { return x.division === d; }))));
  });
};

/* ---------- Playoffs ---------- */
RENDERERS.playoffs = function (main) {
  var L = App.league, S = L.settings, sc = S.schedule;
  if (!sc.playoffTeams) { main.appendChild(h('div', { class: 'empty' }, 'This league has no playoffs. Set the number of playoff teams in Settings, Schedule & playoffs.')); return; }
  var po = L.playoffs;
  if (!po) {
    var seeds = Engine.seedPlayoffs(L), played = Engine.standings(L).some(function (x) { return x.w + x.l + x.t > 0; });
    main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Playoff picture'),
      played ? table(['Seed', 'Team'], seeds.map(function (x) { return h('tr', null, h('td', null, x.seed), h('td', null, h('b', null, teamName(x.id)))); })) : h('p', { class: 'muted' }, 'Play some regular-season periods first. The top ' + sc.playoffTeams + ' teams qualify.'),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', disabled: !played, on: { click: function () {
        var br = Engine.buildBracket(seeds); L.playoffs = { seeds: seeds, bracket: br, picks: {} }; save(); render(); } } }, 'Lock seeds and build bracket')))); return;
  }
  var br = po.bracket, seedOf = {}; po.seeds.forEach(function (x) { seedOf[x.id] = x.seed; });
  function matchWinner(rd, mi) { var m = br.rounds[rd][mi]; if (m.bye) return m.a || m.b; return po.picks[rd + '-' + mi] || null; }
  var lastRd = br.rounds.length - 1, last = br.rounds[lastRd], allDecided = last.every(function (m, i) { return matchWinner(lastRd, i); }), champion = last.length === 1 && allDecided ? matchWinner(lastRd, 0) : null;
  main.appendChild(h('div', { class: 'panel stack' }, h('div', { class: 'bar' }, h('h3', null, 'Playoff bracket'), champion ? h('span', { class: 'pill good' }, 'Champion: ' + teamName(champion)) : null),
    h('p', { class: 'muted small' }, 'Pick each winner after the matchup is scored in the Matchups tab. Seeds with a bye move on automatically.'),
    h('div', { class: 'bracket' }, br.rounds.map(function (round, rd) {
      return h('div', { class: 'col' }, h('div', { class: 'hd' }, rd === br.rounds.length - 1 && round.length === 1 ? 'Final' : 'Round ' + (rd + 1)), round.map(function (m, mi) {
        var w = matchWinner(rd, mi);
        function row(id) {
          return h('div', { style: w && w === id ? 'font-weight:700;color:var(--good)' : null }, h('span', null, id ? '(' + seedOf[id] + ') ' + teamName(id) : (m.bye ? 'bye' : 'TBD')),
            id && !m.bye && !(rd < lastRd) ? h('button', { class: 'btn ghost', style: 'padding:0 6px', on: { click: function () { po.picks[rd + '-' + mi] = id; save(); render(); } } }, 'wins') :
            id && !m.bye && rd === lastRd ? h('button', { class: 'btn ghost', style: 'padding:0 6px', on: { click: function () { po.picks[rd + '-' + mi] = id; save(); render(); } } }, 'wins') : null);
        }
        return h('div', { class: 'm' }, row(m.a), row(m.b));
      }));
    })),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', disabled: !(allDecided && last.length > 1), on: { click: function () {
        Engine.advanceBracket(br, last.map(function (m, i) { return matchWinner(lastRd, i); })); save(); render(); } } }, 'Advance to next round'),
      h('button', { class: 'btn danger', on: { click: function () { L.playoffs = null; save(); render(); } } }, 'Reset bracket'))));
};

/* ---------- Waivers & trades ---------- */
RENDERERS.moves = function (main) {
  var L = App.league, S = L.settings, w = S.waivers, fa = freeAgents().slice(0, 80);
  var mine = App.ui.wteam && L.teams.some(function (t) { return t.id === App.ui.wteam; }) ? App.ui.wteam : L.teams[0].id;
  var roster = L.rosters[mine] || [], pm = pmap();
  var addSel = h('select', { id: 'w-add', 'aria-label': 'Player to add' }, fa.map(function (p) { return h('option', { value: p.id }, p.name + ' (' + posLabel(p) + ')'); }));
  var dropSel = h('select', { id: 'w-drop', 'aria-label': 'Player to drop' }, h('option', { value: '' }, 'No drop'), roster.map(function (r) { var p = pm[r.playerId]; return h('option', { value: r.playerId }, p ? p.name : r.playerId); }));
  var bid = h('input', { type: 'number', id: 'w-bid', min: w.faabMin, step: w.faabIncrement, value: w.faabMin, 'aria-label': 'Bid' });
  var wlog = App.ui.wlog || [];
  main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, w.type === 'free' ? 'Free agent claims' : 'Waiver claims'),
    h('p', { class: 'muted small' }, { faab: 'FAAB: highest bid wins. Ties go to the better waiver priority.', rolling: 'Rolling list: best priority wins and then drops to last.', reverse: 'Reverse standings: the worst record picks first.', free: 'First come, first served.' }[w.type]),
    h('div', { class: 'toolbar' }, h('label', { class: 'f' }, h('span', null, 'Team'), teamSelect(mine, function (v) { App.ui.wteam = v; render(); }, 'w-team')),
      h('label', { class: 'f' }, h('span', null, 'Add'), addSel), h('label', { class: 'f' }, h('span', null, 'Drop'), dropSel),
      w.type === 'faab' ? h('label', { class: 'f', style: 'max-width:110px' }, h('span', null, 'Bid ($, ' + L.teams.find(function (t) { return t.id === mine; }).faab + ' left)'), bid) : null,
      h('button', { class: 'btn', disabled: !fa.length, on: { click: function () { L.waiverClaims.push({ team: mine, add: addSel.value, drop: dropSel.value || null, bid: +bid.value || 0, ts: Date.now() }); save(); render(); } } }, 'Add claim')),
    L.waiverClaims.length ? table(['Team', 'Add', 'Drop', w.type === 'faab' ? 'Bid' : null, ''].filter(Boolean), L.waiverClaims.map(function (c, i) {
      return h('tr', null, h('td', null, teamName(c.team)), h('td', null, (pm[c.add] || {}).name), h('td', null, c.drop ? (pm[c.drop] || {}).name : ''), w.type === 'faab' ? h('td', { class: 'n' }, '$' + c.bid) : null,
        h('td', null, h('button', { class: 'btn ghost danger', on: { click: function () { L.waiverClaims.splice(i, 1); save(); render(); } } }, 'Remove'))); })) : h('div', { class: 'empty' }, 'No pending claims.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', disabled: !L.waiverClaims.length, on: { click: function () {
      if (w.type === 'reverse') Engine.setReversePriority(L);
      App.ui.wlog = Engine.processWaivers(L, L.waiverClaims).map(function (r) { var c = r.claim; return (r.ok ? 'Won: ' : 'Lost: ') + teamName(c.team) + ' for ' + (pm[c.add] || {}).name + (r.ok ? '' : ' (' + r.reason + ')'); });
      L.waiverClaims = []; save(); render(); } } }, 'Process claims')),
    wlog.length ? h('ul', { class: 'issues' }, wlog.map(function (x) { return h('li', { style: /^Won/.test(x) ? 'background:var(--accent-soft);color:var(--good)' : null }, x); })) : null));

  /* Trades */
  var ta = App.ui.ta && L.teams.some(function (t) { return t.id === App.ui.ta; }) ? App.ui.ta : L.teams[0].id, tb = App.ui.tb && App.ui.tb !== ta && L.teams.some(function (t) { return t.id === App.ui.tb; }) ? App.ui.tb : L.teams.find(function (t) { return t.id !== ta; }).id;
  var give = App.ui.give || {}, get = App.ui.get || {};
  function checks(teamId, store) {
    return h('div', { class: 'stack', style: 'gap:4px' }, (L.rosters[teamId] || []).map(function (r) {
      var p = pm[r.playerId]; return h('label', { class: 'f row' }, h('input', { type: 'checkbox', checked: !!store[r.playerId], on: { change: function (e) { store[r.playerId] = e.target.checked; App.ui.give = give; App.ui.get = get; } } }), h('span', null, (p ? p.name : r.playerId) + ' ', h('span', { class: 'muted' }, p ? posLabel(p) : '')));
    }));
  }
  var faabA = h('input', { type: 'number', min: 0, value: 0, 'aria-label': 'FAAB from team A', id: 'trade-faab-a' }), faabB = h('input', { type: 'number', min: 0, value: 0, 'aria-label': 'FAAB from team B', id: 'trade-faab-b' });
  var tradeIssues = App.ui.tradeIssues || [];
  main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Trade'),
    S.trades.enabled ? null : note('Trading is switched off in Settings.'),
    h('div', { class: 'grid wide' },
      h('div', { class: 'stack' }, h('label', { class: 'f' }, h('span', null, 'Team A sends'), teamSelect(ta, function (v) { App.ui.ta = v; App.ui.give = {}; render(); }, 'trade-a')), checks(ta, give),
        S.trades.allowFaab ? h('label', { class: 'f' }, h('span', null, 'FAAB from A ($)'), faabA) : null),
      h('div', { class: 'stack' }, h('label', { class: 'f' }, h('span', null, 'Team B sends'), teamSelect(tb, function (v) { App.ui.tb = v; App.ui.get = {}; render(); }, 'trade-b')), checks(tb, get),
        S.trades.allowFaab ? h('label', { class: 'f' }, h('span', null, 'FAAB from B ($)'), faabB) : null)),
    tradeIssues.length ? h('ul', { class: 'issues' }, tradeIssues.map(function (x) { return h('li', null, x); })) : null,
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', on: { click: function () {
      var trade = { a: { team: ta, players: Object.keys(give).filter(function (k) { return give[k]; }), picks: [], faab: +faabA.value || 0 }, b: { team: tb, players: Object.keys(get).filter(function (k) { return get[k]; }), picks: [], faab: +faabB.value || 0 } };
      if (!trade.a.players.length && !trade.b.players.length && !trade.a.faab && !trade.b.faab) { App.ui.tradeIssues = ['Pick at least one player or some FAAB to trade.']; return render(); }
      try { Engine.executeTrade(L, trade); App.ui.tradeIssues = []; App.ui.give = {}; App.ui.get = {}; save(); render(); toast('Trade completed'); }
      catch (e) { App.ui.tradeIssues = e.message.split('; '); render(); } } } }, 'Complete trade'))));

  var tx = L.transactions.slice().reverse().slice(0, 30);
  if (tx.length) main.appendChild(h('div', { class: 'panel stack' }, h('h3', null, 'Recent transactions'), table(['Type', 'Detail'], tx.map(function (t) {
    return h('tr', null, h('td', null, t.type), h('td', { class: 'muted' }, t.type === 'trade' ? teamName(t.trade.a.team) + ' and ' + teamName(t.trade.b.team) : t.type === 'drop' ? teamName(t.team) + ' dropped ' + ((pm[t.playerId] || {}).name || t.playerId) : '')); }))));
};
