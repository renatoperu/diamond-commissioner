/* ============================================================
   Baseball league engine, part 1: stat catalog, settings schema,
   presets, stat derivation and scoring.
   Plain script: defines global `Engine`, also module.exports in Node.
   ============================================================ */
var Engine = (typeof Engine !== 'undefined') ? Engine : {};
(function (E) {
  'use strict';

  /* ---------- Stat catalog ----------
     Batting ids start with B_, pitching ids with P_.
     kind 'count' can carry points; kind 'rate' is category-only.
     dir: 1 = higher is better, -1 = lower is better.            */
  var S = [];
  function st(id, label, name, kind, dir, digits, pts) {
    S.push({ id: id, label: label, name: name, side: id[0], kind: kind, dir: dir, digits: digits, pts: pts || 0 });
  }
  // Batting
  st('B_G',   'G',    'Games played',            'count',  1, 0, 0);
  st('B_PA',  'PA',   'Plate appearances',       'count',  1, 0, 0);
  st('B_AB',  'AB',   'At bats',                 'count',  1, 0, 0);
  st('B_R',   'R',    'Runs',                    'count',  1, 0, 1);
  st('B_H',   'H',    'Hits',                    'count',  1, 0, 1);
  st('B_1B',  '1B',   'Singles',                 'count',  1, 0, 1);
  st('B_2B',  '2B',   'Doubles',                 'count',  1, 0, 2);
  st('B_3B',  '3B',   'Triples',                 'count',  1, 0, 3);
  st('B_HR',  'HR',   'Home runs',               'count',  1, 0, 4);
  st('B_XBH', 'XBH',  'Extra-base hits',         'count',  1, 0, 0);
  st('B_TB',  'TB',   'Total bases',             'count',  1, 0, 0);
  st('B_RBI', 'RBI',  'Runs batted in',          'count',  1, 0, 1);
  st('B_BB',  'BB',   'Walks',                   'count',  1, 0, 1);
  st('B_IBB', 'IBB',  'Intentional walks',       'count',  1, 0, 0);
  st('B_HBP', 'HBP',  'Hit by pitch',            'count',  1, 0, 1);
  st('B_SO',  'K',    'Strikeouts (batter)',     'count', -1, 0, -0.5);
  st('B_SB',  'SB',   'Stolen bases',            'count',  1, 0, 2);
  st('B_CS',  'CS',   'Caught stealing',         'count', -1, 0, -1);
  st('B_SBN', 'SB-CS','Net stolen bases',        'count',  1, 0, 0);
  st('B_SF',  'SF',   'Sacrifice flies',         'count',  1, 0, 0);
  st('B_SH',  'SH',   'Sacrifice bunts',         'count',  1, 0, 0);
  st('B_GIDP','GIDP', 'Grounded into DP',        'count', -1, 0, 0);
  st('B_AVG', 'AVG',  'Batting average',         'rate',   1, 3, 0);
  st('B_OBP', 'OBP',  'On-base percentage',      'rate',   1, 3, 0);
  st('B_SLG', 'SLG',  'Slugging percentage',     'rate',   1, 3, 0);
  st('B_OPS', 'OPS',  'On-base plus slugging',   'rate',   1, 3, 0);
  // Pitching
  st('P_G',   'G',    'Games pitched',           'count',  1, 0, 0);
  st('P_GS',  'GS',   'Games started',           'count',  1, 0, 0);
  st('P_IP',  'IP',   'Innings pitched',         'count',  1, 1, 3);
  st('P_W',   'W',    'Wins',                    'count',  1, 0, 5);
  st('P_L',   'L',    'Losses',                  'count', -1, 0, -3);
  st('P_SV',  'SV',   'Saves',                   'count',  1, 0, 5);
  st('P_HLD', 'HLD',  'Holds',                   'count',  1, 0, 2);
  st('P_SVH', 'SV+H', 'Saves + holds',           'count',  1, 0, 0);
  st('P_BS',  'BS',   'Blown saves',             'count', -1, 0, -2);
  st('P_QS',  'QS',   'Quality starts',          'count',  1, 0, 4);
  st('P_CG',  'CG',   'Complete games',          'count',  1, 0, 3);
  st('P_SHO', 'SHO',  'Shutouts',                'count',  1, 0, 3);
  st('P_NH',  'NH',   'No-hitters',              'count',  1, 0, 5);
  st('P_K',   'K',    'Strikeouts (pitcher)',    'count',  1, 0, 1);
  st('P_H',   'H',    'Hits allowed',            'count', -1, 0, -1);
  st('P_R',   'R',    'Runs allowed',            'count', -1, 0, 0);
  st('P_ER',  'ER',   'Earned runs',             'count', -1, 0, -2);
  st('P_BB',  'BB',   'Walks allowed',           'count', -1, 0, -1);
  st('P_HBP', 'HBP',  'Hit batters',             'count', -1, 0, -1);
  st('P_HR',  'HR',   'Home runs allowed',       'count', -1, 0, 0);
  st('P_WP',  'WP',   'Wild pitches',            'count', -1, 0, 0);
  st('P_BK',  'BK',   'Balks',                   'count', -1, 0, 0);
  st('P_ERA', 'ERA',  'Earned run average',      'rate',  -1, 2, 0);
  st('P_WHIP','WHIP', 'Walks + hits per inning', 'rate',  -1, 2, 0);
  st('P_K9',  'K/9',  'Strikeouts per 9',        'rate',   1, 2, 0);
  st('P_BB9', 'BB/9', 'Walks per 9',             'rate',  -1, 2, 0);
  st('P_H9',  'H/9',  'Hits per 9',              'rate',  -1, 2, 0);
  st('P_HR9', 'HR/9', 'Home runs per 9',         'rate',  -1, 2, 0);
  st('P_KBB', 'K/BB', 'Strikeout-to-walk ratio', 'rate',   1, 2, 0);
  st('P_WPCT','W%',   'Win percentage',          'rate',   1, 3, 0);
  E.STATS = S;
  E.STAT_BY_ID = {};
  S.forEach(function (s) { E.STAT_BY_ID[s.id] = s; });

  // Raw fields that can be summed
  E.BAT_RAW = ['G','PA','AB','H','2B','3B','HR','R','RBI','BB','IBB','HBP','SO','SB','CS','SF','SH','GIDP'];
  E.PIT_RAW = ['G','GS','IP','W','L','SV','HLD','BS','QS','CG','SHO','NH','K','H','R','ER','BB','HBP','HR','WP','BK'];

  function d(a, b) { return b > 0 ? a / b : 0; }
  function n(x) { return +x || 0; }

  /* Derive every batting stat from raw counting fields (also works on summed team totals) */
  E.batStats = function (b) {
    b = b || {};
    var o = {};
    E.BAT_RAW.forEach(function (k) { o['B_' + k] = n(b[k]); });
    var s1 = n(b.H) - n(b['2B']) - n(b['3B']) - n(b.HR);
    o.B_1B = s1;
    o.B_TB = s1 + 2 * n(b['2B']) + 3 * n(b['3B']) + 4 * n(b.HR);
    o.B_XBH = n(b['2B']) + n(b['3B']) + n(b.HR);
    o.B_SBN = n(b.SB) - n(b.CS);
    var ab = n(b.AB), obpDen = ab + n(b.BB) + n(b.HBP) + n(b.SF);
    o.B_AVG = d(n(b.H), ab);
    o.B_OBP = d(n(b.H) + n(b.BB) + n(b.HBP), obpDen);
    o.B_SLG = d(o.B_TB, ab);
    o.B_OPS = o.B_OBP + o.B_SLG;
    return o;
  };
  E.pitStats = function (p) {
    p = p || {};
    var o = {};
    E.PIT_RAW.forEach(function (k) { o['P_' + k] = n(p[k]); });
    var ip = n(p.IP);
    o.P_SVH = n(p.SV) + n(p.HLD);
    o.P_ERA = d(n(p.ER) * 9, ip);
    o.P_WHIP = d(n(p.BB) + n(p.H), ip);
    o.P_K9 = d(n(p.K) * 9, ip);
    o.P_BB9 = d(n(p.BB) * 9, ip);
    o.P_H9 = d(n(p.H) * 9, ip);
    o.P_HR9 = d(n(p.HR) * 9, ip);
    o.P_KBB = d(n(p.K), n(p.BB));
    o.P_WPCT = d(n(p.W), n(p.W) + n(p.L));
    return o;
  };
  /* Convert baseball notation "6.1" (6 and 1/3) into true innings */
  E.parseIP = function (x) {
    if (typeof x === 'number' && Number.isInteger(x * 10) === false) return x;
    var s = String(x); var parts = s.split('.');
    var whole = parseInt(parts[0], 10) || 0;
    var frac = parts[1] ? parseInt(parts[1][0], 10) : 0;
    return whole + (frac === 1 ? 1 / 3 : frac === 2 ? 2 / 3 : 0);
  };
  E.fmtIP = function (ip) {
    var outs = Math.round(ip * 3);
    return Math.floor(outs / 3) + '.' + (outs % 3);
  };
  E.addInto = function (acc, line, fields) {
    if (!line) return acc;
    fields.forEach(function (k) { acc[k] = n(acc[k]) + n(line[k]); });
    return acc;
  };
  /* Sum raw lines of many players into team totals */
  E.sumLines = function (lines) {
    var bat = {}, pit = {};
    lines.forEach(function (l) {
      if (!l) return;
      E.addInto(bat, l.bat, E.BAT_RAW);
      E.addInto(pit, l.pit, E.PIT_RAW);
    });
    return { bat: bat, pit: pit };
  };
  E.allStats = function (line) {
    var o = {};
    var b = E.batStats(line && line.bat), p = E.pitStats(line && line.pit);
    for (var k in b) o[k] = b[k];
    for (var j in p) o[j] = p[j];
    return o;
  };
  E.fmtStat = function (id, v) {
    var s = E.STAT_BY_ID[id];
    if (id === 'P_IP') return E.fmtIP(v);
    if (!s) return String(v);
    var out = v.toFixed(s.digits);
    if (s.digits === 3 && v < 1) out = out.replace(/^0/, '');
    return out;
  };

  /* ---------- Positions & lineup slots ---------- */
  E.POSITIONS = ['C','1B','2B','3B','SS','LF','CF','RF','OF','DH','SP','RP'];
  E.SLOT_DEFS = {
    C:  { label: 'Catcher',            accepts: ['C'],                           side: 'H' },
    '1B': { label: 'First base',       accepts: ['1B'],                          side: 'H' },
    '2B': { label: 'Second base',      accepts: ['2B'],                          side: 'H' },
    '3B': { label: 'Third base',       accepts: ['3B'],                          side: 'H' },
    SS: { label: 'Shortstop',          accepts: ['SS'],                          side: 'H' },
    MI: { label: 'Middle infield',     accepts: ['2B','SS'],                     side: 'H' },
    CI: { label: 'Corner infield',     accepts: ['1B','3B'],                     side: 'H' },
    IF: { label: 'Infield',            accepts: ['1B','2B','3B','SS'],           side: 'H' },
    LF: { label: 'Left field',         accepts: ['LF'],                          side: 'H' },
    CF: { label: 'Center field',       accepts: ['CF'],                          side: 'H' },
    RF: { label: 'Right field',        accepts: ['RF'],                          side: 'H' },
    OF: { label: 'Outfield',           accepts: ['OF','LF','CF','RF'],           side: 'H' },
    UT: { label: 'Utility',            accepts: ['C','1B','2B','3B','SS','LF','CF','RF','OF','DH'], side: 'H' },
    SP: { label: 'Starting pitcher',   accepts: ['SP'],                          side: 'P' },
    RP: { label: 'Relief pitcher',     accepts: ['RP'],                          side: 'P' },
    P:  { label: 'Pitcher',            accepts: ['SP','RP'],                     side: 'P' },
    BN: { label: 'Bench',              accepts: null,                            side: '-', bench: true },
    IL: { label: 'Injured list',       accepts: null,                            side: '-', bench: true, il: true },
    NA: { label: 'Minors / not active',accepts: null,                            side: '-', bench: true, minors: true }
  };
  E.SLOT_ORDER = ['C','1B','2B','3B','SS','MI','CI','IF','LF','CF','RF','OF','UT','SP','RP','P','BN','IL','NA'];

  /* ---------- Settings schema (defaults) ---------- */
  function statConfig() {
    var o = {};
    S.forEach(function (s) { o[s.id] = { cat: false, pts: s.pts }; });
    return o;
  }
  E.defaultSettings = function () {
    return {
      version: 1,
      general: {
        name: 'My Baseball League', season: 2027, teams: 12, sport: 'MLB',
        divisions: { enabled: false, count: 2, names: ['East', 'West', 'Central', 'North'] },
        commissioner: '', visibility: 'private'
      },
      scoring: {
        type: 'h2h_each',     // h2h_each | h2h_most | h2h_points | season_points | roto | roto_points
        stats: statConfig(),
        tieHandling: 'tie',   // H2H category ties: 'tie' | 'home' | 'higherSeed'
        rotoTies: 'average',  // roto ties: 'average' | 'split' | 'none'
        minIP: { enabled: false, value: 20, perPeriod: true, penalty: 'forfeitRatios' },
        maxIP: { enabled: false, value: 80, note: 'stored; needs daily data to enforce' },
        maxGS: { enabled: false, value: 8,  note: 'stored; needs daily data to enforce' },
        minAB: { enabled: false, value: 0 },
        decimalPoints: 1
      },
      roster: {
        slots: { C: 1, '1B': 1, '2B': 1, '3B': 1, SS: 1, MI: 0, CI: 0, IF: 0, LF: 0, CF: 0, RF: 0, OF: 3, UT: 1, SP: 0, RP: 0, P: 9, BN: 5, IL: 3, NA: 0 },
        minPlayers: 0, maxPlayers: 0,              // 0 = derive from slots
        eligibility: { minGamesPrev: 20, minGamesCurr: 10, useDH: true, ofSplit: false },
        positionLimits: {},                         // e.g. { C: 3 } max players rostered at a position
        lock: 'weekly',                             // weekly | daily | game
        ilRequiresStatus: true
      },
      schedule: {
        periods: 22, startDate: '2027-03-29', periodDays: 7,
        customPeriods: [],                           // [{n:1,days:10}, ...] overrides
        playoffTeams: 6, playoffWeeks: 3, playoffRoundLength: 1,
        byes: 'top',                                 // top | none
        reseed: false,
        consolation: false,
        divisionGames: 0,                            // 0 = pure round robin
        allPlay: false,
        tiebreakers: ['h2h', 'pf', 'catWins'],       // standings tiebreak order
        playoffTiebreak: 'higherSeed',
        tradeDeadlinePeriod: 17
      },
      waivers: {
        type: 'faab',          // faab | rolling | reverse | free
        faabBudget: 100, faabMin: 0, faabIncrement: 1, faabTie: 'priority',
        waiverDays: 2, claimProcessing: 'daily',
        newPlayerLock: 1,
        maxAddsPerPeriod: 0, maxAddsPerSeason: 0, maxClaimsPerPeriod: 0,
        dropLock: false,
        freeAgentAfterWaivers: 'fcfs'
      },
      trades: {
        enabled: true, review: 'commissioner', // commissioner | league | none
        reviewHours: 24, vetoVotes: 4, allowPicks: true, allowFaab: true,
        maxPicksYears: 2, deadline: true, protectDraftedDays: 0
      },
      draft: {
        type: 'snake',         // snake | linear | third_round_reversal | auction | none
        rounds: 0,             // 0 = derived from roster size
        pickSeconds: 90, auctionSeconds: 30, nominationSeconds: 45,
        order: 'random',       // random | manual | reverseStandings
        manualOrder: [],
        auctionBudget: 260, auctionMinBid: 1, auctionIncrement: 1, auctionNominations: 'rotate',
        tradePicks: true, autoPick: true, queue: true, date: ''
      },
      keepers: {
        enabled: false, maxKeepers: 5,
        cost: 'round',         // round | salary | none
        roundEscalation: 1,    // +n rounds earlier each year
        salaryInflation: 5,    // dollars per year
        maxYears: 3, undraftedRound: 'last',
        firstRoundAllowed: true, deadlinePeriod: 0
      },
      salaryCap: {
        enabled: false, cap: 260, minSalary: 1, hardCap: true,
        contractYearsMax: 3, countIL: false, countMinors: false
      },
      playoffsBracket: { seedingBy: 'record' }
    };
  };

  /* ---------- Presets ---------- */
  function setCats(s, ids) { ids.forEach(function (id) { s.scoring.stats[id].cat = true; }); }
  function setPts(s, map) {
    for (var k in s.scoring.stats) s.scoring.stats[k].pts = 0;
    for (var j in map) s.scoring.stats[j].pts = map[j];
  }
  E.PRESETS = {
    roto5x5: { label: 'Roto 5x5 (classic)', build: function () {
      var s = E.defaultSettings();
      s.scoring.type = 'roto';
      setCats(s, ['B_R','B_HR','B_RBI','B_SB','B_AVG','P_W','P_SV','P_K','P_ERA','P_WHIP']);
      s.roster.slots = { C:2,'1B':1,'2B':1,'3B':1,SS:1,MI:1,CI:1,OF:5,UT:1,SP:0,RP:0,P:9,BN:0,IL:0,NA:0 };
      s.schedule.periods = 26; s.draft.type = 'auction';
      s.general.name = 'Roto 5x5 League';
      return s; } },
    h2h_each: { label: 'H2H Each Category (6x6)', build: function () {
      var s = E.defaultSettings();
      s.scoring.type = 'h2h_each';
      setCats(s, ['B_R','B_HR','B_RBI','B_SBN','B_OBP','B_SLG','P_IP','P_W','P_QS','P_SVH','P_K','P_ERA','P_WHIP']);
      s.scoring.minIP.enabled = true; s.scoring.minIP.value = 30;
      s.general.name = 'H2H Categories League';
      return s; } },
    h2h_most: { label: 'H2H Most Categories (12-cat)', build: function () {
      var s = E.PRESETS.h2h_each.build();
      s.scoring.type = 'h2h_most';
      s.general.name = 'H2H Most Categories League';
      return s; } },
    h2h_points: { label: 'H2H Points (Fantrax-style)', build: function () {
      var s = E.defaultSettings();
      s.scoring.type = 'h2h_points';
      setPts(s, { B_1B:1, B_2B:2, B_3B:3, B_HR:4, B_R:1, B_RBI:1, B_BB:1, B_HBP:1, B_SB:2, B_CS:-1, B_SO:-0.5,
                  P_IP:3, P_K:1, P_W:5, P_L:-3, P_SV:5, P_HLD:2, P_ER:-2, P_H:-1, P_BB:-1, P_HBP:-1, P_QS:4 });
      s.general.name = 'H2H Points League';
      return s; } },
    season_points: { label: 'Season-long Points', build: function () {
      var s = E.PRESETS.h2h_points.build();
      s.scoring.type = 'season_points';
      s.schedule.playoffTeams = 0; s.schedule.playoffWeeks = 0;
      s.general.name = 'Season Points League';
      return s; } },
    blank: { label: 'Blank (start from scratch)', build: function () {
      var s = E.defaultSettings();
      setPts(s, {});
      s.general.name = 'Custom League';
      return s; } }
  };
  E.applyPreset = function (key) { return E.PRESETS[key].build(); };

  /* Fill in any keys a saved/imported settings object is missing (deep merge onto defaults) */
  E.normalizeSettings = function (incoming) {
    var base = E.defaultSettings();
    function merge(t, s) {
      for (var k in s) {
        if (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k]) && t[k] && typeof t[k] === 'object' && !Array.isArray(t[k])) merge(t[k], s[k]);
        else t[k] = s[k];
      }
      return t;
    }
    return merge(base, incoming || {});
  };

  /* ---------- Scoring ---------- */
  E.enabledCats = function (settings) {
    return E.STATS.filter(function (s) { return settings.scoring.stats[s.id] && settings.scoring.stats[s.id].cat; });
  };
  E.pointStats = function (settings) {
    return E.STATS.filter(function (s) {
      var c = settings.scoring.stats[s.id];
      return c && s.kind === 'count' && c.pts !== 0 && c.pts != null;
    });
  };
  /* Fantasy points for one stat set (a player line or a team total) */
  E.pointsFor = function (line, settings) {
    var all = E.allStats(line), total = 0, detail = {};
    E.pointStats(settings).forEach(function (s) {
      var v = all[s.id] * settings.scoring.stats[s.id].pts;
      detail[s.id] = v; total += v;
    });
    var dp = settings.scoring.decimalPoints;
    return { total: Math.round(total * Math.pow(10, dp)) / Math.pow(10, dp), detail: detail };
  };

  /* Head-to-head category result between two team totals */
  E.compareCats = function (totalsA, totalsB, settings) {
    var cats = E.enabledCats(settings), a = 0, b = 0, t = 0, rows = [];
    var minIP = settings.scoring.minIP;
    var failA = minIP.enabled && E.allStats(totalsA).P_IP < minIP.value;
    var failB = minIP.enabled && E.allStats(totalsB).P_IP < minIP.value;
    var sa = E.allStats(totalsA), sb = E.allStats(totalsB);
    cats.forEach(function (c) {
      var va = sa[c.id], vb = sb[c.id], w = 0;
      var ratio = c.side === 'P' && c.kind === 'rate';
      if (ratio && failA && !failB) w = -1;
      else if (ratio && failB && !failA) w = 1;
      else if (ratio && failA && failB) w = 0;
      else {
        var diff = (va - vb) * c.dir;
        w = Math.abs(diff) < 1e-9 ? 0 : (diff > 0 ? 1 : -1);
      }
      if (w > 0) a++; else if (w < 0) b++; else t++;
      rows.push({ id: c.id, a: va, b: vb, w: w });
    });
    return { aWins: a, bWins: b, ties: t, rows: rows };
  };

  /* Roto: rank all teams in each category; returns {teamId: {cats:{id:points}, total}} */
  E.rotoStandings = function (teamTotals, settings) {
    var cats = E.enabledCats(settings), ids = Object.keys(teamTotals);
    var stats = {}; ids.forEach(function (id) { stats[id] = E.allStats(teamTotals[id]); });
    var out = {}; ids.forEach(function (id) { out[id] = { cats: {}, total: 0 }; });
    var N = ids.length;
    cats.forEach(function (c) {
      var sorted = ids.slice().sort(function (x, y) { return (stats[x][c.id] - stats[y][c.id]) * c.dir; });
      // sorted ascending in "goodness": worst first, best last
      var i = 0;
      while (i < N) {
        var j = i;
        while (j + 1 < N && Math.abs(stats[sorted[j + 1]][c.id] - stats[sorted[i]][c.id]) < 1e-9) j++;
        for (var k = i; k <= j; k++) {
          var pts;
          if (settings.scoring.rotoTies === 'none') pts = k + 1;
          else { var sum = 0; for (var m = i; m <= j; m++) sum += m + 1; pts = sum / (j - i + 1); }
          out[sorted[k]].cats[c.id] = pts; out[sorted[k]].total += pts;
        }
        i = j + 1;
      }
    });
    return out;
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = E;
})(Engine);
