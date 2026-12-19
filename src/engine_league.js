/* ============================================================
   Baseball league engine, part 2: league state, schedule, standings,
   playoffs, draft, keepers, waivers, trades, roster validation.
   ============================================================ */
(function (E) {
  'use strict';

  function rng(seed) {                       // small deterministic PRNG so tests are repeatable
    var s = seed >>> 0 || 123456789;
    return function () { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  }
  function shuffle(arr, rand) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }
  E.rng = rng; E.shuffle = shuffle;

  /* ---------- League state ---------- */
  E.newLeague = function (settings) {
    var teams = [];
    for (var i = 0; i < settings.general.teams; i++) {
      teams.push({
        id: 't' + (i + 1), name: 'Team ' + (i + 1), owner: '', division: settings.general.divisions.enabled ? i % settings.general.divisions.count : null,
        faab: settings.waivers.faabBudget, waiverPriority: i + 1, budget: settings.draft.auctionBudget
      });
    }
    return {
      settings: settings, teams: teams, players: [],
      rosters: {},          // teamId -> [{playerId, slot, salary, years, acquired}]
      draft: { status: 'pending', order: [], picks: [], rounds: 0, nominations: [], auction: null },
      schedule: [], results: {}, lineups: {}, stats: {},   // stats[period][playerId] = {bat,pit}
      transactions: [], waiverClaims: [], trades: [], keepers: {}, playoffs: null, currentPeriod: 1
    };
  };
  E.resizeTeams = function (league) {
    var want = league.settings.general.teams, have = league.teams.length;
    while (league.teams.length < want) {
      var i = league.teams.length;
      league.teams.push({ id: 't' + (i + 1), name: 'Team ' + (i + 1), owner: '', division: null, faab: league.settings.waivers.faabBudget, waiverPriority: i + 1, budget: league.settings.draft.auctionBudget });
    }
    if (league.teams.length > want) league.teams.length = want;
    var dv = league.settings.general.divisions;
    league.teams.forEach(function (t, i) { t.division = dv.enabled ? (t.division != null && t.division < dv.count ? t.division : i % dv.count) : null; });
  };
  E.rosterSize = function (settings) {
    var slots = settings.roster.slots, total = 0;
    for (var k in slots) total += slots[k] || 0;
    return total;
  };
  E.activeSlots = function (settings) {
    var slots = settings.roster.slots, total = 0;
    for (var k in slots) { var def = E.SLOT_DEFS[k]; if (def && !def.bench) total += slots[k] || 0; }
    return total;
  };

  /* ---------- Position eligibility ---------- */
  E.eligiblePositions = function (player, settings) {
    var el = settings.roster.eligibility, set = {};
    (player.pos || []).forEach(function (p) { set[p] = true; });             // primary / listed positions
    var gp = player.gp || {}, gpPrev = player.gpPrev || {};
    for (var p in gp) if (gp[p] >= el.minGamesCurr) set[p] = true;
    for (var q in gpPrev) if (gpPrev[q] >= el.minGamesPrev) set[q] = true;
    if (el.useDH && (player.pos || []).some(function (x) { return x !== 'SP' && x !== 'RP'; })) set.DH = true;
    return Object.keys(set);
  };
  E.fitsSlot = function (player, slot, settings) {
    var def = E.SLOT_DEFS[slot];
    if (!def) return false;
    if (def.bench) return true;
    var elig = E.eligiblePositions(player, settings);
    return elig.some(function (p) { return def.accepts.indexOf(p) >= 0; });
  };

  /* Check one team's lineup. entries: [{playerId, slot}] */
  E.validateRoster = function (league, teamId) {
    var s = league.settings, issues = [], roster = league.rosters[teamId] || [];
    var counts = {};
    var pmap = {}; league.players.forEach(function (p) { pmap[p.id] = p; });
    roster.forEach(function (r) {
      counts[r.slot] = (counts[r.slot] || 0) + 1;
      var p = pmap[r.playerId];
      if (!p) { issues.push('Unknown player ' + r.playerId); return; }
      if (!E.fitsSlot(p, r.slot, s)) issues.push(p.name + ' is not eligible for ' + r.slot);
      if (r.slot === 'IL' && s.roster.ilRequiresStatus && !p.injured) issues.push(p.name + ' is in IL but is not marked injured');
    });
    for (var k in s.roster.slots) if ((counts[k] || 0) > s.roster.slots[k]) issues.push('Too many players in ' + k + ' (' + counts[k] + '/' + s.roster.slots[k] + ')');
    var max = s.roster.maxPlayers || E.rosterSize(s);
    if (roster.length > max) issues.push('Roster has ' + roster.length + ' players, max is ' + max);
    if (s.roster.minPlayers && roster.length < s.roster.minPlayers) issues.push('Roster has ' + roster.length + ' players, min is ' + s.roster.minPlayers);
    var lim = s.roster.positionLimits || {};
    for (var pos in lim) {
      var c = roster.filter(function (r) { var p = pmap[r.playerId]; return p && (p.pos || []).indexOf(pos) >= 0; }).length;
      if (lim[pos] && c > lim[pos]) issues.push('Too many ' + pos + ' rostered (' + c + '/' + lim[pos] + ')');
    }
    if (s.salaryCap.enabled) {
      var pay = E.payroll(league, teamId);
      if (s.salaryCap.hardCap && pay > s.salaryCap.cap) issues.push('Payroll $' + pay + ' is over the $' + s.salaryCap.cap + ' cap');
    }
    return issues;
  };
  E.payroll = function (league, teamId) {
    var sc = league.settings.salaryCap, tot = 0;
    (league.rosters[teamId] || []).forEach(function (r) {
      if (r.slot === 'IL' && !sc.countIL) return;
      if (r.slot === 'NA' && !sc.countMinors) return;
      tot += r.salary || 0;
    });
    return tot;
  };

  /* Automatically fill the best-fit active lineup from a roster (greedy by slot scarcity) */
  E.autoLineup = function (league, teamId, scoreFn) {
    var s = league.settings, roster = league.rosters[teamId] || [], pmap = {};
    league.players.forEach(function (p) { pmap[p.id] = p; });
    var pool = roster.filter(function (r) { return r.slot !== 'IL' && r.slot !== 'NA'; }).map(function (r) { return r.playerId; });
    var used = {}, out = [];
    var order = E.SLOT_ORDER.filter(function (k) { var d = E.SLOT_DEFS[k]; return d && !d.bench; });
    // fill the scarcest slots first
    order.sort(function (a, b) {
      var ca = pool.filter(function (id) { return E.fitsSlot(pmap[id], a, s); }).length / Math.max(1, s.roster.slots[a] || 1);
      var cb = pool.filter(function (id) { return E.fitsSlot(pmap[id], b, s); }).length / Math.max(1, s.roster.slots[b] || 1);
      return ca - cb;
    });
    order.forEach(function (slot) {
      for (var i = 0; i < (s.roster.slots[slot] || 0); i++) {
        var cands = pool.filter(function (id) { return !used[id] && E.fitsSlot(pmap[id], slot, s); });
        cands.sort(function (x, y) { return (scoreFn ? scoreFn(pmap[y]) - scoreFn(pmap[x]) : 0); });
        if (cands.length) { used[cands[0]] = true; out.push({ playerId: cands[0], slot: slot }); }
      }
    });
    pool.forEach(function (id) { if (!used[id]) out.push({ playerId: id, slot: 'BN' }); });
    roster.filter(function (r) { return r.slot === 'IL' || r.slot === 'NA'; }).forEach(function (r) { out.push({ playerId: r.playerId, slot: r.slot }); });
    return out;
  };

  /* ---------- Schedule (circle method, supports odd teams, division weighting) ---------- */
  E.roundRobin = function (ids) {
    var t = ids.slice(); if (t.length % 2) t.push(null);
    var n = t.length, rounds = [];
    for (var r = 0; r < n - 1; r++) {
      var games = [];
      for (var i = 0; i < n / 2; i++) {
        var a = t[i], b = t[n - 1 - i];
        if (a !== null && b !== null) games.push(r % 2 ? [b, a] : [a, b]);
        else games.push([a === null ? b : a, null]);          // bye
      }
      rounds.push(games);
      t.splice(1, 0, t.pop());
    }
    return rounds;
  };
  E.buildSchedule = function (league, seed) {
    var s = league.settings, ids = league.teams.map(function (t) { return t.id; });
    var rand = rng(seed || 7), order = shuffle(ids, rand);
    var weeks = s.schedule.periods - (s.schedule.playoffTeams ? s.schedule.playoffWeeks * s.schedule.playoffRoundLength : 0);
    if (weeks < 1) weeks = s.schedule.periods;
    var base;
    if (s.schedule.divisionGames > 0 && s.general.divisions.enabled) {
      // each team plays its division rivals extra: divisional rounds are inserted every cycle
      var groups = {};
      league.teams.forEach(function (t) { (groups[t.division] = groups[t.division] || []).push(t.id); });
      var divRounds = [];
      var perDiv = Object.keys(groups).map(function (k) { return E.roundRobin(groups[k]); });
      var maxLen = Math.max.apply(null, perDiv.map(function (r) { return r.length; }));
      for (var i = 0; i < maxLen; i++) divRounds.push([].concat.apply([], perDiv.map(function (r) { return r[i % r.length]; })));
      var all = E.roundRobin(order);
      base = [];
      var ai = 0, di = 0;
      while (base.length < weeks) {
        for (var a = 0; a < Math.max(1, all.length - 1) && base.length < weeks; a++) base.push(all[ai++ % all.length]);
        for (var d = 0; d < s.schedule.divisionGames && base.length < weeks; d++) base.push(divRounds[di++ % divRounds.length]);
      }
    } else {
      var rr = E.roundRobin(order); base = [];
      for (var w = 0; w < weeks; w++) base.push(rr[w % rr.length]);
    }
    league.schedule = base.map(function (games, i) {
      return { period: i + 1, kind: 'regular', games: games.map(function (g) { return { home: g[0], away: g[1] }; }) };
    });
    return league.schedule;
  };

  /* ---------- Results & standings ---------- */
  /* result: {period, home, away, homeScore, awayScore, homeCats, awayCats, ties, kind} */
  E.recordResult = function (league, res) {
    league.results[res.period] = league.results[res.period] || [];
    var list = league.results[res.period];
    var idx = list.findIndex(function (r) { return r.home === res.home && r.away === res.away; });
    if (idx >= 0) list[idx] = res; else list.push(res);
  };
  E.standings = function (league) {
    var rows = {};
    league.teams.forEach(function (t) { rows[t.id] = { id: t.id, name: t.name, division: t.division, w: 0, l: 0, t: 0, pf: 0, pa: 0, catW: 0, catL: 0, catT: 0, h2h: {} }; });
    var type = league.settings.scoring.type;
    Object.keys(league.results).forEach(function (p) {
      league.results[p].forEach(function (r) {
        if (r.kind && r.kind !== 'regular') return;
        if (!r.away) return;
        var H = rows[r.home], A = rows[r.away];
        if (!H || !A) return;
        H.pf += r.homeScore; H.pa += r.awayScore; A.pf += r.awayScore; A.pa += r.homeScore;
        if (r.homeCats != null) { H.catW += r.homeCats; H.catL += r.awayCats; H.catT += r.ties || 0; A.catW += r.awayCats; A.catL += r.homeCats; A.catT += r.ties || 0; }
        var hw = r.homeScore > r.awayScore, aw = r.awayScore > r.homeScore;
        if (type === 'h2h_each') {      // each category counts as a game in the standings
          H.w += r.homeCats; H.l += r.awayCats; H.t += r.ties || 0; A.w += r.awayCats; A.l += r.homeCats; A.t += r.ties || 0;
        } else if (hw) { H.w++; A.l++; } else if (aw) { A.w++; H.l++; } else { H.t++; A.t++; }
        H.h2h[A.id] = (H.h2h[A.id] || 0) + (hw ? 1 : aw ? -1 : 0);
        A.h2h[H.id] = (A.h2h[H.id] || 0) + (aw ? 1 : hw ? -1 : 0);
      });
    });
    var list = Object.keys(rows).map(function (k) { var r = rows[k]; var g = r.w + r.l + r.t; r.pct = g ? (r.w + 0.5 * r.t) / g : 0; return r; });
    var tbs = league.settings.schedule.tiebreakers || [];
    list.sort(function (a, b) {
      if (type === 'season_points') return b.pf - a.pf;
      if (b.pct !== a.pct) return b.pct - a.pct;
      for (var i = 0; i < tbs.length; i++) {
        var tb = tbs[i], x = 0;
        if (tb === 'h2h') x = (b.h2h[a.id] || 0) - (a.h2h[b.id] || 0);
        if (tb === 'pf') x = b.pf - a.pf;
        if (tb === 'pa') x = a.pa - b.pa;
        if (tb === 'catWins') x = b.catW - a.catW;
        if (tb === 'division') x = (a.division === b.division) ? 0 : 0;
        if (x) return x;
      }
      return a.name < b.name ? -1 : 1;
    });
    list.forEach(function (r, i) { r.rank = i + 1; });
    return list;
  };

  /* ---------- Playoffs ---------- */
  function bracketOrder(n) {                // seed order for a power-of-two bracket
    var seeds = [1];
    while (seeds.length < n) {
      var m = seeds.length * 2 + 1, nx = [];
      seeds.forEach(function (s) { nx.push(s, m - s); });
      seeds = nx;
    }
    return seeds;
  }
  E.seedPlayoffs = function (league) {
    var s = league.settings.schedule, rows = E.standings(league), qualified = rows.slice();
    if (league.settings.general.divisions.enabled && s.divisionWinnersSeeded) {
      var winners = {};
      rows.forEach(function (r) { if (winners[r.division] == null) winners[r.division] = r.id; });
      var w = rows.filter(function (r) { return winners[r.division] === r.id; });
      qualified = w.concat(rows.filter(function (r) { return winners[r.division] !== r.id; }));
    }
    return qualified.slice(0, s.playoffTeams).map(function (r, i) { return { seed: i + 1, id: r.id }; });
  };
  E.buildBracket = function (seeded, byes) {
    var N = seeded.length, size = 1;
    while (size < N) size *= 2;
    var order = bracketOrder(size), bySeed = {};
    seeded.forEach(function (x) { bySeed[x.seed] = x.id; });
    var round1 = [];
    for (var i = 0; i < order.length; i += 2) {
      var a = bySeed[order[i]] || null, b = bySeed[order[i + 1]] || null;
      round1.push({ a: a, b: b, bye: !a || !b });
    }
    return { size: size, rounds: [round1], teams: N };
  };
  E.advanceBracket = function (bracket, winners) {      // winners: array of ids from the last round in order
    var next = [];
    for (var i = 0; i < winners.length; i += 2) next.push({ a: winners[i] || null, b: winners[i + 1] || null, bye: !winners[i] || !winners[i + 1] });
    bracket.rounds.push(next);
    return bracket;
  };

  /* ---------- Draft ---------- */
  E.draftRounds = function (settings) {
    return settings.draft.rounds || E.rosterSize(settings) - (settings.roster.slots.IL || 0) - (settings.roster.slots.NA || 0);
  };
  E.draftDirection = function (type, round) {
    if (type === 'linear') return 1;
    if (type === 'third_round_reversal') {
      if (round === 1) return 1; if (round === 2) return -1; if (round === 3) return -1;
      return (round % 2 === 0) ? 1 : -1;
    }
    return round % 2 ? 1 : -1;
  };
  E.buildDraftOrder = function (league, seed) {
    var s = league.settings, ids = league.teams.map(function (t) { return t.id; });
    var base;
    if (s.draft.order === 'manual' && s.draft.manualOrder.length === ids.length) base = s.draft.manualOrder.slice();
    else if (s.draft.order === 'reverseStandings') base = E.standings(league).map(function (r) { return r.id; }).reverse();
    else base = shuffle(ids, rng(seed || 11));
    var rounds = E.draftRounds(s), picks = [], n = base.length, no = 1;
    for (var r = 1; r <= rounds; r++) {
      var dir = E.draftDirection(s.draft.type, r), seq = dir === 1 ? base : base.slice().reverse();
      seq.forEach(function (tid, i) { picks.push({ no: no++, round: r, pick: i + 1, team: tid, owner: tid, playerId: null }); });
    }
    league.draft.order = base; league.draft.picks = picks; league.draft.rounds = rounds;
    return picks;
  };
  E.nextPick = function (league) {
    return league.draft.picks.find(function (p) { return !p.playerId; }) || null;
  };
  E.makePick = function (league, playerId, teamId) {
    var pk = E.nextPick(league);
    if (!pk) throw new Error('Draft is complete');
    if (teamId && pk.owner !== teamId) throw new Error('Not this team\'s pick');
    if (league.draft.picks.some(function (p) { return p.playerId === playerId; })) throw new Error('Player already drafted');
    pk.playerId = playerId;
    league.rosters[pk.owner] = league.rosters[pk.owner] || [];
    league.rosters[pk.owner].push({ playerId: playerId, slot: 'BN', salary: 0, years: 0, acquired: 'draft' });
    league.draft.status = E.nextPick(league) ? 'live' : 'complete';
    return pk;
  };
  /* Auction rules */
  E.maxBid = function (league, teamId) {
    var s = league.settings, t = league.teams.find(function (x) { return x.id === teamId; });
    var need = E.draftRounds(s) - (league.rosters[teamId] || []).length;
    return Math.max(0, t.budget - Math.max(0, need - 1) * s.draft.auctionMinBid);
  };
  E.validBid = function (league, teamId, amount, current) {
    var s = league.settings.draft;
    if (amount < s.auctionMinBid) return 'Minimum bid is $' + s.auctionMinBid;
    if (current != null && amount < current + s.auctionIncrement) return 'Must raise by at least $' + s.auctionIncrement;
    if (amount > E.maxBid(league, teamId)) return 'Max bid for this team is $' + E.maxBid(league, teamId);
    return null;
  };
  E.awardAuction = function (league, playerId, teamId, price) {
    var t = league.teams.find(function (x) { return x.id === teamId; });
    var err = E.validBid(league, teamId, price, null);
    if (err) throw new Error(err);
    t.budget -= price;
    league.rosters[teamId] = league.rosters[teamId] || [];
    league.rosters[teamId].push({ playerId: playerId, slot: 'BN', salary: price, years: 1, acquired: 'auction' });
    league.draft.nominations.push({ playerId: playerId, team: teamId, price: price });
  };

  /* ---------- Keepers ---------- */
  E.keeperCost = function (league, entry) {
    var k = league.settings.keepers;
    if (k.cost === 'none') return { round: null, salary: 0 };
    if (k.cost === 'salary') return { salary: (entry.salary || 1) + k.salaryInflation * (entry.years || 0) };
    var base = entry.draftRound || E.draftRounds(league.settings);
    return { round: Math.max(1, base - k.roundEscalation) };
  };
  E.validateKeepers = function (league, teamId, keeperIds) {
    var k = league.settings.keepers, issues = [];
    if (!k.enabled) return ['Keepers are disabled'];
    if (keeperIds.length > k.maxKeepers) issues.push('Too many keepers (' + keeperIds.length + '/' + k.maxKeepers + ')');
    var roster = league.rosters[teamId] || [], rounds = {};
    keeperIds.forEach(function (id) {
      var e = roster.find(function (r) { return r.playerId === id; });
      if (!e) { issues.push('Player ' + id + ' is not on the roster'); return; }
      if (k.maxYears && (e.years || 0) >= k.maxYears) issues.push(id + ' has used all ' + k.maxYears + ' keeper years');
      var c = E.keeperCost(league, e);
      if (c.round) {
        if (c.round === 1 && !k.firstRoundAllowed) issues.push(id + ' would cost a first-round pick');
        if (rounds[c.round]) issues.push('Two keepers cost the same round (' + c.round + ')');
        rounds[c.round] = true;
      }
    });
    return issues;
  };

  /* ---------- Waivers / free agents ---------- */
  E.ownedIds = function (league) {
    var o = {};
    Object.keys(league.rosters).forEach(function (t) { league.rosters[t].forEach(function (r) { o[r.playerId] = t; }); });
    return o;
  };
  /* claims: [{team, add, drop, bid, ts}] -> processed with the league's waiver rules */
  E.processWaivers = function (league, claims) {
    var s = league.settings.waivers, log = [], owned = E.ownedIds(league);
    var teams = {}; league.teams.forEach(function (t) { teams[t.id] = t; });
    function prio(id) { return teams[id].waiverPriority; }
    var queue = claims.slice().sort(function (a, b) {
      if (s.type === 'faab') {
        if (b.bid !== a.bid) return b.bid - a.bid;
        if (s.faabTie === 'priority' && prio(a.team) !== prio(b.team)) return prio(a.team) - prio(b.team);
        return a.ts - b.ts;
      }
      if (prio(a.team) !== prio(b.team)) return prio(a.team) - prio(b.team);
      return a.ts - b.ts;
    });
    var winners = {};
    queue.forEach(function (c) {
      var t = teams[c.team], res = { claim: c, ok: false, reason: '' };
      var max = league.settings.roster.maxPlayers || E.rosterSize(league.settings);
      var roster = league.rosters[c.team] = league.rosters[c.team] || [];
      if (owned[c.add]) res.reason = 'Player already taken';
      else if (s.type === 'faab' && c.bid > t.faab) res.reason = 'Bid exceeds remaining budget ($' + t.faab + ')';
      else if (s.type === 'faab' && c.bid < s.faabMin) res.reason = 'Below the minimum bid';
      else if (roster.length >= max && !c.drop) res.reason = 'Roster full, no drop given';
      else if (c.drop && !roster.some(function (r) { return r.playerId === c.drop; })) res.reason = 'Drop player not on roster';
      else if (s.maxAddsPerSeason && (t.adds || 0) >= s.maxAddsPerSeason) res.reason = 'Season add limit reached';
      else {
        if (c.drop) { league.rosters[c.team] = roster = roster.filter(function (r) { return r.playerId !== c.drop; }); delete owned[c.drop]; }
        roster.push({ playerId: c.add, slot: 'BN', salary: s.type === 'faab' ? 0 : 0, years: 0, acquired: 'waiver' });
        owned[c.add] = c.team; winners[c.team] = true;
        if (s.type === 'faab') t.faab -= c.bid;
        t.adds = (t.adds || 0) + 1;
        res.ok = true;
      }
      log.push(res);
    });
    if (s.type === 'rolling') {                     // winners drop to the bottom of the list
      var order = league.teams.slice().sort(function (a, b) { return a.waiverPriority - b.waiverPriority; });
      var stay = order.filter(function (t) { return !winners[t.id]; }), go = order.filter(function (t) { return winners[t.id]; });
      stay.concat(go).forEach(function (t, i) { t.waiverPriority = i + 1; });
    }
    return log;
  };
  E.setReversePriority = function (league) {       // reverse-standings waiver order
    var rows = E.standings(league).slice().reverse();
    rows.forEach(function (r, i) { league.teams.find(function (t) { return t.id === r.id; }).waiverPriority = i + 1; });
  };

  /* ---------- Trades ---------- */
  E.validateTrade = function (league, trade) {
    var s = league.settings.trades, issues = [];
    if (!s.enabled) return ['Trading is disabled'];
    if (s.deadline && league.currentPeriod > league.settings.schedule.tradeDeadlinePeriod) issues.push('The trade deadline has passed');
    ['a', 'b'].forEach(function (side) {
      var tid = trade[side].team, send = trade[side].players || [];
      var roster = league.rosters[tid] || [];
      send.forEach(function (id) { if (!roster.some(function (r) { return r.playerId === id; })) issues.push('Player ' + id + ' is not on ' + tid); });
      if (!s.allowPicks && (trade[side].picks || []).length) issues.push('Draft pick trading is disabled');
      if (!s.allowFaab && trade[side].faab) issues.push('FAAB trading is disabled');
      var t = league.teams.find(function (x) { return x.id === tid; });
      if (trade[side].faab > t.faab) issues.push(tid + ' does not have $' + trade[side].faab + ' FAAB');
    });
    var max = league.settings.roster.maxPlayers || E.rosterSize(league.settings);
    var ra = (league.rosters[trade.a.team] || []).length - trade.a.players.length + trade.b.players.length;
    var rb = (league.rosters[trade.b.team] || []).length - trade.b.players.length + trade.a.players.length;
    if (ra > max) issues.push(trade.a.team + ' would be over the roster limit');
    if (rb > max) issues.push(trade.b.team + ' would be over the roster limit');
    return issues;
  };
  E.executeTrade = function (league, trade) {
    var issues = E.validateTrade(league, trade);
    if (issues.length) throw new Error(issues.join('; '));
    function move(from, to, ids) {
      ids.forEach(function (id) {
        var i = league.rosters[from].findIndex(function (r) { return r.playerId === id; });
        var e = league.rosters[from].splice(i, 1)[0]; e.slot = 'BN'; e.acquired = 'trade';
        (league.rosters[to] = league.rosters[to] || []).push(e);
      });
    }
    move(trade.a.team, trade.b.team, trade.a.players);
    move(trade.b.team, trade.a.team, trade.b.players);
    [['a', 'b'], ['b', 'a']].forEach(function (p) {
      var f = trade[p[0]], T = trade[p[1]];
      (f.picks || []).forEach(function (no) {
        var pk = league.draft.picks.find(function (x) { return x.no === no; });
        if (pk) pk.owner = T.team;
      });
      if (f.faab) {
        league.teams.find(function (t) { return t.id === f.team; }).faab -= f.faab;
        league.teams.find(function (t) { return t.id === T.team; }).faab += f.faab;
      }
    });
    league.transactions.push({ type: 'trade', trade: trade, period: league.currentPeriod });
  };

  /* ---------- Period scoring ---------- */
  /* Sum stat lines of a team's starters for one period */
  E.teamTotals = function (league, teamId, period, lineupOverride) {
    var lineup = lineupOverride || (league.lineups[period] && league.lineups[period][teamId]) || league.rosters[teamId] || [];
    var stats = league.stats[period] || {}, lines = [];
    lineup.forEach(function (r) {
      var def = E.SLOT_DEFS[r.slot];
      if (def && def.bench) return;
      if (stats[r.playerId]) lines.push(stats[r.playerId]);
    });
    return E.sumLines(lines);
  };
  /* Score all matchups of a period under the active scoring type */
  E.scorePeriod = function (league, period) {
    var s = league.settings, type = s.scoring.type, sched = league.schedule[period - 1];
    if (!sched) return [];
    var out = [];
    sched.games.forEach(function (g) {
      if (!g.away) return;
      var ta = E.teamTotals(league, g.home, period), tb = E.teamTotals(league, g.away, period);
      var res = { period: period, home: g.home, away: g.away, kind: sched.kind || 'regular' };
      if (type === 'h2h_points' || type === 'season_points') {
        res.homeScore = E.pointsFor(ta, s).total; res.awayScore = E.pointsFor(tb, s).total;
      } else {
        var c = E.compareCats(ta, tb, s);
        res.homeCats = c.aWins; res.awayCats = c.bWins; res.ties = c.ties; res.rows = c.rows;
        if (type === 'h2h_most') {
          res.homeScore = c.aWins > c.bWins ? 1 : c.aWins < c.bWins ? 0 : 0.5;
          res.awayScore = c.bWins > c.aWins ? 1 : c.bWins < c.aWins ? 0 : 0.5;
          if (res.homeScore === 0.5 && s.scoring.tieHandling === 'home') { res.homeScore = 1; res.awayScore = 0; }
        } else { res.homeScore = c.aWins + 0.5 * c.ties; res.awayScore = c.bWins + 0.5 * c.ties; }
      }
      out.push(res);
      E.recordResult(league, res);
    });
    return out;
  };
  /* Season-long roto standings from cumulative stats of all periods */
  E.rotoFromSeason = function (league) {
    var totals = {};
    league.teams.forEach(function (t) { totals[t.id] = { bat: {}, pit: {} }; });
    Object.keys(league.stats).forEach(function (p) {
      league.teams.forEach(function (t) {
        var x = E.teamTotals(league, t.id, +p);
        E.addInto(totals[t.id].bat, x.bat, E.BAT_RAW); E.addInto(totals[t.id].pit, x.pit, E.PIT_RAW);
      });
    });
    return { totals: totals, table: E.rotoStandings(totals, league.settings) };
  };

  /* ---------- Sample player pool for testing and demos (clearly synthetic) ---------- */
  E.samplePlayers = function (count, seed) {
    var rand = rng(seed || 99), players = [];
    var mix = [['C', 0.07], ['1B', 0.07], ['2B', 0.07], ['3B', 0.07], ['SS', 0.07], ['OF', 0.21], ['SP', 0.28], ['RP', 0.16]];
    var first = ['Alex','Ben','Carlos','Diego','Eli','Felix','Gus','Hugo','Ivan','Jon','Kai','Luis','Marco','Nico','Omar','Pablo','Quinn','Raul','Sam','Tomas'];
    var last = ['Alvarez','Brooks','Castillo','Duran','Evans','Flores','Garcia','Hayes','Ibarra','Jensen','Kim','Lopez','Mora','Nunez','Ortiz','Perez','Quispe','Rojas','Silva','Torres'];
    for (var i = 0; i < count; i++) {
      var r = rand(), acc = 0, pos = 'OF';
      for (var m = 0; m < mix.length; m++) { acc += mix[m][1]; if (r <= acc) { pos = mix[m][0]; break; } }
      var q = 0.55 + 0.9 * Math.pow(rand(), 1.6);          // talent factor
      var p = { id: 'p' + (i + 1), name: first[Math.floor(rand() * first.length)] + ' ' + last[Math.floor(rand() * last.length)], team: 'SYN', pos: [pos], sample: true, rank: i + 1, gp: {}, injured: false };
      if (rand() < 0.12 && pos !== 'SP' && pos !== 'RP') p.pos.push(['1B','2B','3B','SS','OF'][Math.floor(rand() * 5)]);
      p.proj = (pos === 'SP' || pos === 'RP') ? { pit: projPit(pos, q, rand) } : { bat: projBat(pos, q, rand) };
      players.push(p);
    }
    players.sort(function (a, b) { return value(b) - value(a); });
    players.forEach(function (p, i) { p.rank = i + 1; });
    return players;
    function value(p) {
      var l = p.proj; return l.bat ? l.bat.HR * 4 + l.bat.R + l.bat.RBI + l.bat.SB * 2 + l.bat.H : l.pit.K + l.pit.W * 5 + l.pit.SV * 5 - l.pit.ER * 2 + l.pit.IP * 2;
    }
  };
  function projBat(pos, q, rand) {
    var ab = Math.round(520 * q + rand() * 40), avg = 0.22 + 0.07 * q + rand() * 0.02, h = Math.round(ab * avg);
    var hr = Math.round((8 + 24 * q) * (0.7 + rand() * 0.6)), d2 = Math.round(h * 0.2), d3 = Math.round(h * 0.02);
    return { G: Math.round(ab / 3.9), PA: Math.round(ab * 1.12), AB: ab, H: h, '2B': d2, '3B': d3, HR: hr, R: Math.round(55 + 40 * q * (0.7 + rand() * 0.6)), RBI: Math.round(50 + 45 * q * (0.7 + rand() * 0.6)),
             BB: Math.round(35 + 40 * rand() * q), IBB: 2, HBP: 4, SO: Math.round(90 + 80 * rand()), SB: Math.round(rand() < 0.3 ? 15 + 25 * rand() : 3 * rand()), CS: 3, SF: 4, SH: 0, GIDP: 10 };
  }
  function projPit(pos, q, rand) {
    var sp = pos === 'SP', ip = sp ? 120 + 70 * q * (0.7 + rand() * 0.5) : 50 + 25 * rand();
    var era = 5.2 - 1.9 * q + rand() * 0.5, er = Math.round(ip * era / 9);
    var k = Math.round(ip * (sp ? 0.8 + 0.3 * q : 1.0 + 0.3 * rand()));
    return { G: sp ? 30 : 60, GS: sp ? 30 : 0, IP: Math.round(ip * 3) / 3, W: Math.round(sp ? 7 + 8 * q * rand() + 3 : 3 * rand() + 2), L: Math.round(5 + 5 * rand()), SV: sp ? 0 : Math.round(rand() < 0.35 ? 15 + 25 * rand() : 3 * rand()),
             HLD: sp ? 0 : Math.round(rand() * 12), BS: 2, QS: sp ? Math.round(10 + 10 * q * rand()) : 0, CG: 0, SHO: 0, NH: 0, K: k, H: Math.round(ip * (1.05 - 0.2 * q + 0.1 * rand())), R: er + 4,
             ER: er, BB: Math.round(ip * (0.28 - 0.1 * q + 0.1 * rand() * 0.3)), HBP: 4, HR: Math.round(ip * 0.13), WP: 3, BK: 0 };
  }
  /* Weekly stat line scaled from a season projection (with noise) for simulations */
  E.simulateWeek = function (player, rand, weeks) {
    var f = (1 / (weeks || 26)) * (0.4 + 1.2 * rand()), out = {};
    ['bat', 'pit'].forEach(function (side) {
      if (!player.proj[side]) return;
      out[side] = {};
      for (var k in player.proj[side]) {
        var v = player.proj[side][k] * f;
        out[side][k] = (k === 'IP') ? Math.round(v * 3) / 3 : Math.floor(v + rand());   // stochastic rounding keeps totals unbiased
      }
    });
    return out;
  };


  /* ---------- Rank players by the league's own scoring ----------
     Points leagues: season points. Category leagues: sum of z-scores over the enabled categories
     (rates are weighted by playing time). No positional scarcity adjustment. */
  E.rankPlayers = function (players, settings) {
    var type = settings.scoring.type, val = {}, stats = {};
    players.forEach(function (p) { val[p.id] = 0; stats[p.id] = E.allStats(p.proj || {}); });
    if (type === 'h2h_points' || type === 'season_points') {
      players.forEach(function (p) { val[p.id] = E.pointsFor(p.proj || {}, settings).total; });
    } else {
      var pools = {
        B: players.filter(function (p) { return p.proj && p.proj.bat && p.proj.bat.AB >= 200; }),
        P: players.filter(function (p) { return p.proj && p.proj.pit && p.proj.pit.IP >= 50; })
      };
      E.enabledCats(settings).forEach(function (c) {
        var pool = pools[c.side]; if (!pool.length) return;
        var xs = pool.map(function (p) { return stats[p.id][c.id]; });
        var mean = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length;
        var sd = Math.sqrt(xs.reduce(function (a, x) { return a + (x - mean) * (x - mean); }, 0) / xs.length);
        if (!sd) return;
        var volId = c.kind === 'rate' ? (c.side === 'B' ? 'B_AB' : (c.id === 'P_WPCT' ? 'P_W' : 'P_IP')) : null;
        var meanVol = volId ? pool.reduce(function (a, p) { return a + stats[p.id][volId]; }, 0) / pool.length : 1;
        players.forEach(function (p) {
          if (!p.proj || !p.proj[c.side === 'B' ? 'bat' : 'pit']) return;
          var z = (stats[p.id][c.id] - mean) / sd * c.dir;
          if (volId && meanVol) z *= stats[p.id][volId] / meanVol;
          val[p.id] += z;
        });
      });
    }
    players.sort(function (a, b) { return val[b.id] - val[a.id]; });
    players.forEach(function (p, i) { p.rank = i + 1; });
    return players;
  };


  /* ---------- Need-aware auto-pick ----------
     Best-ranked available player who fits a starting slot the team has not filled yet;
     once the lineup is full, simply the best-ranked player. Keeps auto-drafted rosters legal. */
  E.openSlots = function (league, teamId) {
    var s = league.settings, lineup = E.autoLineup(league, teamId, function (p) { return -(p.rank || 9999); }), filled = {}, open = [];
    lineup.forEach(function (x) { if (!E.SLOT_DEFS[x.slot].bench) filled[x.slot] = (filled[x.slot] || 0) + 1; });
    E.SLOT_ORDER.forEach(function (k) {
      var def = E.SLOT_DEFS[k]; if (def.bench) return;
      for (var i = (filled[k] || 0); i < (s.roster.slots[k] || 0); i++) open.push(k);
    });
    return open;
  };
  E.autoPickFor = function (league, teamId, available) {
    var open = E.openSlots(league, teamId), s = league.settings;
    if (open.length) {
      var fit = available.find(function (p) { return open.some(function (k) { return E.fitsSlot(p, k, s); }); });
      if (fit) return fit;
    }
    return available[0];
  };

  /* Calendar span of a scoring period: {start,end} as YYYY-MM-DD, from schedule.startDate, customPeriods and periodDays. */
  E.periodRange = function (settings, period) {
    var sc = settings.schedule, custom = {}; (sc.customPeriods || []).forEach(function (c) { custom[c.n] = c.days; });
    var d = new Date(sc.startDate + 'T00:00:00Z'), days;
    for (var i = 1; i < period; i++) d.setUTCDate(d.getUTCDate() + (custom[i] || sc.periodDays || 7));
    var start = d.toISOString().slice(0, 10); days = custom[period] || sc.periodDays || 7;
    d.setUTCDate(d.getUTCDate() + days - 1);
    return { start: start, end: d.toISOString().slice(0, 10), days: days };
  };

  /* Rename player ids everywhere a league refers to them (rosters, lineups, stats, draft, keepers, logs). map = {oldId: newId} */
  E.remapPlayerIds = function (league, map) {
    function walk(v) {
      if (Array.isArray(v)) { for (var i = 0; i < v.length; i++) v[i] = fix(v[i]); }
      else if (v && typeof v === 'object') {
        Object.keys(v).forEach(function (k) {
          var nv = fix(v[k]); if (map.hasOwnProperty(k)) { delete v[k]; v[map[k]] = nv; } else v[k] = nv;
        });
      }
      return v;
    }
    function fix(x) { if (typeof x === 'string') return map.hasOwnProperty(x) ? map[x] : x; return walk(x); }
    ['rosters', 'lineups', 'stats', 'draft', 'keepers', 'transactions', 'waiverClaims', 'trades', 'results', 'schedule', 'playoffs'].forEach(function (k) { if (league[k]) league[k] = fix(league[k]); });
  };

  if (typeof module !== 'undefined' && module.exports) { module.exports = E; }
})(typeof Engine !== 'undefined' ? Engine : (global.Engine = {}));
