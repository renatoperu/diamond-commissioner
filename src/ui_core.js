/* ============================================================
   UI core: state, storage, DOM helpers, tab routing
   ============================================================ */
var App = { league: null, tab: 'settings', sub: {}, ui: {} };
var KEY = 'diamond-commissioner-v1';

/* ---------- DOM helper (all text goes through textContent) ---------- */
function h(tag, attrs) {
  var el = document.createElement(tag), kids = Array.prototype.slice.call(arguments, 2);
  if (attrs) for (var k in attrs) {
    var v = attrs[k];
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'on') for (var ev in v) el.addEventListener(ev, v[ev]);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'disabled' || k === 'selected' || k === 'hidden') el[k] = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  (function add(list) {
    list.forEach(function (c) {
      if (c == null || c === false) return;
      if (Array.isArray(c)) return add(c);
      el.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    });
  })(kids);
  return el;
}
function $(sel, root) { return (root || document).querySelector(sel); }
function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }

/* ---------- settings path access: 'scoring.minIP.value' ---------- */
function getPath(o, path) { return path.split('.').reduce(function (a, k) { return a == null ? a : a[k]; }, o); }
function setPath(o, path, v) {
  var ks = path.split('.'), last = ks.pop(), t = ks.reduce(function (a, k) { return a[k]; }, o);
  t[last] = v;
}

/* ---------- Storage: localStorage autosave, wrapped because it may be unavailable ---------- */
var saveTimer = null;
function saveNow() {
  try { localStorage.setItem(KEY, JSON.stringify(App.league)); setStatus('Saved in this browser ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })); }
  catch (e) { setStatus('Not saved: browser storage is unavailable. Use Backup to keep your league.'); }
}
function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); setStatus('Unsaved changes...'); }
function loadSaved() {
  try { var raw = localStorage.getItem(KEY); if (raw) { var L = JSON.parse(raw); L.settings = Engine.normalizeSettings(L.settings); return L; } } catch (e) {}
  return null;
}
function setStatus(t) { var s = $('#status'); if (s) s.textContent = t; }
function toast(msg) {
  var old = document.querySelector('.toast'); if (old) old.remove();
  var t = h('div', { class: 'toast', role: 'status' }, msg); document.body.appendChild(t);
  setTimeout(function () { t.remove(); }, 2600);
}
function newLeagueFrom(settings) {
  var L = Engine.newLeague(settings);
  L.players = []; return L;
}

/* ---------- Small field builders bound to league.settings paths ---------- */
function bind(path, opts) {
  opts = opts || {};
  var S = App.league.settings, cur = getPath(S, path);
  function done() { save(); if (opts.rerender) render(); if (opts.after) opts.after(); }
  if (opts.type === 'check') {
    return h('input', { type: 'checkbox', checked: cur, on: { change: function (e) { setPath(S, path, e.target.checked); done(); } } });
  }
  if (opts.options) {
    var sel = h('select', { on: { change: function (e) {
      var v = e.target.value; if (opts.num) v = +v; if (opts.bool) v = v === 'true'; setPath(S, path, v); done(); } } },
      opts.options.map(function (o) { var val = Array.isArray(o) ? o[0] : o, lab = Array.isArray(o) ? o[1] : o; return h('option', { value: val, selected: String(val) === String(cur) }, lab); }));
    return sel;
  }
  var num = opts.type === 'number';
  return h('input', { type: num ? 'number' : (opts.type || 'text'), value: cur == null ? '' : cur, min: opts.min, max: opts.max, step: opts.step,
    on: { change: function (e) {
      var v = e.target.value; if (num) { v = parseFloat(v); if (isNaN(v)) v = 0; if (opts.min != null && v < opts.min) v = opts.min; if (opts.max != null && v > opts.max) v = opts.max; e.target.value = v; }
      setPath(S, path, v); done(); } } });
}
function field(label, path, opts) {
  opts = opts || {};
  var ctl = bind(path, opts);
  if (opts.type === 'check') return h('label', { class: 'f row' }, ctl, h('span', null, label), opts.hint ? h('span', { class: 'hint' }, opts.hint) : null);
  return h('label', { class: 'f' }, h('span', null, label), ctl, opts.hint ? h('span', { class: 'hint' }, opts.hint) : null);
}
function note(text, kind) { return h('div', { class: 'note' + (kind ? ' ' + kind : '') }, text); }
function table(headers, rows, opts) {
  opts = opts || {};
  return h('div', { class: 'tablewrap', style: opts.maxHeight ? 'max-height:' + opts.maxHeight + 'px;overflow:auto' : null },
    h('table', null, h('thead', null, h('tr', null, headers.map(function (x) {
      var isObj = x && typeof x === 'object' && !x.nodeType; return h('th', { class: isObj && x.n ? 'n' : null }, isObj ? x.t : x); }))),
      h('tbody', null, rows)));
}
function teamName(id) { var t = App.league.teams.find(function (x) { return x.id === id; }); return t ? t.name : '-'; }
function playerById(id) { return App.league.players.find(function (p) { return p.id === id; }); }
function pmap() { var m = {}; App.league.players.forEach(function (p) { m[p.id] = p; }); return m; }
function teamSelect(value, onchange, id) {
  return h('select', { id: id, on: { change: function (e) { onchange(e.target.value); } } },
    App.league.teams.map(function (t) { return h('option', { value: t.id, selected: t.id === value }, t.name); }));
}
function periodList() {
  var n = App.league.schedule.length || App.league.settings.schedule.periods, out = [];
  for (var i = 1; i <= n; i++) out.push(i); return out;
}

/* ---------- Tabs ---------- */
var TABS = [
  ['settings', 'Settings'], ['teams', 'Teams'], ['players', 'Players'], ['draft', 'Draft'], ['rosters', 'Rosters'],
  ['matchups', 'Matchups'], ['standings', 'Standings'], ['playoffs', 'Playoffs'], ['moves', 'Waivers & trades']
];
var RENDERERS = {};
function render() {
  var nav = clear($('#tabs'));
  TABS.forEach(function (t) {
    nav.appendChild(h('button', { role: 'tab', 'aria-selected': App.tab === t[0] ? 'true' : 'false', on: { click: function () { App.tab = t[0]; try { history.replaceState(null, '', '#' + t[0]); } catch (e) {} render(); window.scrollTo(0, 0); } } }, t[1]));
  });
  var main = clear($('#main'));
  var s = App.league.settings;
  $('#brand-sub').textContent = s.general.name + ' · ' + s.general.season + ' · ' + s.general.teams + ' teams · ' + scoringLabel(s.scoring.type);
  RENDERERS[App.tab](main);
}
function scoringLabel(t) {
  return { h2h_each: 'H2H each category', h2h_most: 'H2H most categories', h2h_points: 'H2H points', season_points: 'Season points', roto: 'Rotisserie' }[t] || t;
}


/* ---------- Real MLB data (mlb-latest.json from the daily job, else mlb-2025.json; published beside the page) ---------- */
function mlbToPlayers(data) {
  var v2 = (data.meta && data.meta.schema || 1) >= 2;
  return data.players.map(function (r) {
    var p = { id: r.id, name: r.name, team: r.team, pos: [r.pos], gp: v2 ? (r.gp || {}) : {}, gpPrev: v2 ? (r.gpPrev || {}) : (r.gp || {}), injured: !!r.inj, born: r.born, bats: r.bats, throws: r.throws, mlb: true, proj: {} };
    if (r.bat) p.proj.bat = r.bat; if (r.pit) p.proj.pit = r.pit;
    if (r.cur) { p.cur = r.cur; if (!p.proj.bat && r.cur.bat) p.proj.bat = r.cur.bat; if (!p.proj.pit && r.cur.pit) p.proj.pit = r.cur.pit; }
    return p;
  });
}
function fetchMlbFile() {
  function get(u) { return fetch(u).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }); }
  return get('mlb-latest.json').catch(function () { return get('mlb-2025.json'); });
}
function loadMlbData() {
  return fetchMlbFile().then(function (data) {
    var L = App.league, owned = Engine.ownedIds(L), keep = L.players.filter(function (p) { return owned[p.id]; }), fresh = mlbToPlayers(data), have = {};
    // ids changed from Lahman ids to mlb<id>: point rostered players at their new record (same name and birth year)
    var byKey = {}; fresh.forEach(function (p) { byKey[p.name.toLowerCase() + '|' + (p.born || '')] = p; });
    var freshIds = {}; fresh.forEach(function (p) { freshIds[p.id] = true; });
    var remap = {};
    keep.forEach(function (p) {
      if (freshIds[p.id] || !p.mlb) return;
      var n = byKey[p.name.toLowerCase() + '|' + (p.born || '')]; if (n) remap[p.id] = n.id;
    });
    if (Object.keys(remap).length) Engine.remapPlayerIds(L, remap);
    keep = L.players.filter(function (p) { return Engine.ownedIds(L)[p.id] && !freshIds[p.id]; });
    keep.forEach(function (p) { have[p.id] = true; });
    L.players = keep.concat(fresh);
    L.dataMeta = data.meta; L.mlbTeams = data.teams;
    Engine.rankPlayers(L.players, L.settings);
    save(); return { loaded: data.players.length, keptRostered: keep.length };
  });
}

function boot() {
  App.league = loadSaved();
  var fresh = !App.league;
  if (fresh) { App.league = newLeagueFrom(Engine.applyPreset('h2h_each')); App.league.players = []; }
  var L = App.league;
  var hash = (location.hash || '').replace('#', '');
  if (RENDERERS[hash]) App.tab = hash;
  window.addEventListener('hashchange', function () { var x = location.hash.replace('#', ''); if (RENDERERS[x] && x !== App.tab) { App.tab = x; render(); } });
  render();
  if (fresh) saveNow();
  var onlySamples = L.players.every(function (p) { return p.sample; }), noRosters = Object.keys(L.rosters).every(function (k) { return !L.rosters[k].length; });
  if (!L.dataMeta && onlySamples && noRosters) {            // new league, or one that only holds the synthetic samples: use real players
    setStatus('Loading MLB players...');
    loadMlbData().then(function (r) { render(); toast(r.loaded + ' real MLB players loaded'); saveNow(); },
      function () { if (!L.players.length) { L.players = Engine.samplePlayers(320, 5); save(); render(); } setStatus('MLB data file not found, using sample players'); });
  }
}
