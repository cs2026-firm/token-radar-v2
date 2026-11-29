// Token Radar dashboard, radar-5. Reads window.RADAR (data.js beside
// dashboard/) and renders the ranked board, the live-token and excluded
// accounts, filters, a per-protocol detail drawer with the fitted model's
// inputs, launch odds and a costed farm verdict. No network.
//
// The dashboard recomputes the fitted terms, the launch odds and the
// farm verdict from the row figures itself, and its check strip
// compares that recomputation with board.json: the same constants live
// in lib/model.ts, and the detail view prints the recomputation. Rank
// ranges across bootstrap refits are NOT recomputed here — they need
// 200 refits of both models, which main.ts does at build time — the
// dashboard displays them from the data.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var FIT = DATA.fit;
  var ODDS = DATA.odds;
  var FARM = DATA.farm;
  var DEFAULT_SCENARIO = { planSizePct: FARM.planSizePct, dropShare: FARM.dropShare, weeks: FARM.weeks };
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, verdict: 'all', tab: 'ranked', sort: 'implied', dir: -1, selected: null, scenario: { planSizePct: FARM.planSizePct, dropShare: FARM.dropShare, weeks: FARM.weeks } };
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B'; if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M'; if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K'; return usd.format(n); }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.max(0, Math.round(d)) + 'd'; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function sigmoid(z) { return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z)))); }
  function stemOf(name) { var n = name.replace(/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, ''); return n.split(' ')[0].toLowerCase(); }
  function growthOf(row) { var g = row.change_7d === null ? 0 : row.change_7d / 100; return Math.min(1, Math.max(-1, g)); }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'class') node.className = attrs[k]; else if (k === 'text') node.textContent = attrs[k]; else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) { var child = arguments[i]; if (child === null || child === undefined) continue; if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); }); else if (typeof child === 'string') node.appendChild(document.createTextNode(child)); else node.appendChild(child); }
    return node;
  }
  // --- recomputation (mirrors lib/model.ts) ---
  function valueIfLaunchesOf(row) {
    var logTvlTerm = FIT.logTvl * Math.log(Math.max(1, row.tvl_usd));
    var base = Math.exp(FIT.intercept + logTvlTerm);
    var value = Math.max(1, Math.round(base));
    return {
      value: value,
      low: Math.max(1, Math.round(base / DATA.intervalFactor)),
      high: Math.max(value, Math.round(base * DATA.intervalFactor)),
      p25: Math.max(1, Math.round(base * Math.exp(DATA.intervals.q25))),
      p75: Math.max(value, Math.round(base * Math.exp(DATA.intervals.q75))),
      p10: Math.max(1, Math.round(base * Math.exp(DATA.intervals.q10))),
      p90: Math.max(value, Math.round(base * Math.exp(DATA.intervals.q90))),
      logTvlTerm: Math.round(logTvlTerm * 10000) / 10000
    };
  }
  function launchOddsOf(row) {
    if (row.age_days === null || row.age_days === undefined) return ODDS.unknownAgeOdds;
    var fam = DATA.oddsFamily[stemOf(row.name)] || 0;
    var growth = growthOf(row);
    var F = function (a) { return sigmoid(ODDS.intercept + ODDS.agePerYear * (a / 365) + ODDS.growth * growth + fam); };
    var odds = (F(row.age_days + DATA.hazard.horizonDays) - F(row.age_days)) / (1 - F(row.age_days));
    return Math.min(0.999, Math.max(0.001, Math.round(odds * 1000) / 1000));
  }
  function impliedOf(row) {
    var v = valueIfLaunchesOf(row);
    var odds = launchOddsOf(row);
    return { value: v.value, odds: odds, implied: Math.max(1, Math.round(v.value * odds)), p25: Math.max(1, Math.round(v.p25 * odds)), p75: Math.max(Math.max(1, Math.round(v.value * odds)), Math.round(v.p75 * odds)) };
  }
  function depositFor(row, sc) { return Math.min(sc.planSizePct * row.tvl_usd, FARM.depositCap); }
  function feesFor(sc) { return round2(FARM.feeBase + FARM.feePerWeek * sc.weeks); }
  function hoursFor(sc) { return round2((FARM.setupMinutes + FARM.minutesPerWeek * sc.weeks) / 60); }
  function farmVerdictOf(row, implied, sc) {
    var deposit = round2(depositFor(row, sc));
    var pool = round2(implied * sc.dropShare);
    var drop = round2(pool * deposit / (row.tvl_usd + deposit));
    var fees = feesFor(sc);
    var hours = hoursFor(sc);
    var net = round2(drop - fees);
    var netPerHour = round2(net / hours);
    var tbill = round2(deposit * FARM.tbillAnnual * sc.weeks / 52);
    var verdictFor = function (n, nn) { return n >= FARM.farmBar && nn > 0 ? 'farm' : nn > 0 ? 'marginal' : 'skip'; };
    var poolVerdict = function (expected) { var n = round2(expected - fees); var nph = round2(n / hours); return { netPerHour: nph, verdict: nph >= FARM.farmBar && n > 0 ? 'farm' : n > 0 ? 'marginal' : 'skip' }; };
    var at1000 = poolVerdict(round2(pool / 1000));
    var at10000 = poolVerdict(round2(pool / 10000));
    return {
      deposit: deposit, drop: drop, pool: pool, fees: fees, hours: hours, net: net, netPerHour: netPerHour,
      tbill: tbill, verdict: verdictFor(netPerHour, net),
      feesCoveredAbove: Math.max(1, Math.round(fees * (row.tvl_usd + deposit) / (sc.dropShare * deposit))),
      expected1000: round2(pool / 1000), expected10000: round2(pool / 10000),
      netPerHour1000: at1000.netPerHour, netPerHour10000: at10000.netPerHour,
      verdict1000: at1000.verdict, verdict10000: at10000.verdict,
      exitRule: 'Exit if a weekly TVL print falls more than ' + FARM.exitDropPct + '%.'
    };
  }
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function actionFor(p, deposit, chain) {
    var c = (p.category || '').toLowerCase(); var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + deposit + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + deposit + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + deposit + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + deposit + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + deposit + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + deposit + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + deposit + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + deposit + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + deposit + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + deposit + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + deposit + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function farmSteps(p, sc) {
    var chain = chainOf(p); var deposit = Math.round(depositFor(p, sc)); var weeks = sc.weeks;
    var carryCost = round2(FARM.feePerWeek * weeks); var carryMinutes = FARM.minutesPerWeek * weeks;
    var second = p.chains.length > 1 ? 'Use ' + p.name + ' on ' + p.chains[1] + ' as well, with $' + Math.max(25, Math.floor(deposit / 2)) + ' of USDC, so the activity spans two chains.' : 'Make a second, different action on ' + p.name + ' — a swap, a borrow or a vote — so the wallet is not a single-deposit address.';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: '$1.00 of gas for the first transaction', time: '10 minutes' },
      { text: "Open " + p.name + "'s own site and points page from a link you trust, and check the wallet is eligible before you deposit anything.", cost: 'no fee to check', time: '5 minutes' },
      { text: 'Move $' + deposit + ' of USDC into the fresh wallet on ' + chain + ', ready to deposit.', cost: '$0.50 of gas', time: '15 minutes' },
      { text: "Check " + p.name + "'s audits and the size of its TVL against your $" + deposit + ' deposit, and set a personal loss limit before the position is live.', cost: 'no fee to check', time: '10 minutes' },
      { text: actionFor(p, deposit, chain), cost: '$0.50 of gas', time: '15 minutes to set up' },
      { text: second, cost: '$0.30 of gas', time: '10 minutes' },
      { text: 'Keep the position open for ' + weeks + ' weeks, topping up or rebalancing only if ' + p.name + "'s own rules require it.", cost: '$0.10 a week, $' + carryCost.toFixed(2) + ' over ' + weeks + ' weeks', time: '5 minutes a week, ' + carryMinutes + ' minutes over ' + weeks + ' weeks' },
      { text: 'Check the position once a week, and leave if a weekly TVL print falls more than ' + FARM.exitDropPct + '% — a falling TVL is the exit signal, not a reason to add more.', cost: 'no fee to check', time: '5 minutes a week, ' + carryMinutes + ' minutes over ' + weeks + ' weeks' },
      { text: "Before you withdraw, open " + p.name + "'s own points or rewards page and claim only from the link it publishes.", cost: '$0.50 of gas', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then plan the exit before the token launches so you are not forced to sell on day one.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(function (s) { var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.'; return t.length > 600 ? t.slice(0, 596) + '...' : t; });
  }
  function boardChecksum(rows) {
    var h = 0x811c9dc5;
    var s = rows.map(function (r) { return r.rank + ':' + r.slug + ':' + r.implied_value_usd + ':' + r.launch_odds + ':' + r.value_if_launches_usd; }).join(';');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, '0');
  }
  function isWatch(r) { return (DATA.watchlist_slugs || []).indexOf(r.slug) >= 0; }
  function liveVerdict(r) { return farmVerdictOf(r, r.implied_value_usd, state.scenario); }
  function readHash() { var hash = window.location.hash.replace(/^#/, ''); if (!hash) return; var params = new URLSearchParams(hash); if (params.get('q')) state.q = params.get('q'); if (params.get('p')) state.selected = params.get('p'); if (params.get('category')) state.category = params.get('category'); if (params.get('chain')) state.chain = params.get('chain'); if (params.get('tab')) state.tab = params.get('tab'); }
  function writeHash() { var params = new URLSearchParams(); if (state.q) params.set('q', state.q); if (state.category !== 'all') params.set('category', state.category); if (state.chain !== 'all') params.set('chain', state.chain); if (state.tab !== 'ranked') params.set('tab', state.tab); if (state.selected) params.set('p', state.selected); var next = params.toString(); if (next) window.history.replaceState(null, '', '#' + next); else window.history.replaceState(null, '', window.location.pathname + window.location.search); }
  function rows() { var q = state.q.trim().toLowerCase(); return DATA.rows.filter(function (r) { if (state.watchOnly && !isWatch(r)) return false; if (state.verdict !== 'all' && liveVerdict(r).verdict !== state.verdict) return false; if (state.category !== 'all' && r.category !== state.category) return false; if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false; if (!q) return true; var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase(); return hay.indexOf(q) >= 0; }); }
  function sortedRows(list) { return list.slice().sort(function (a, b) { var av, bv, key = state.sort; if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); } else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; } else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; } else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; } else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; } else if (key === 'value') { av = a.value_if_launches_usd; bv = b.value_if_launches_usd; } else if (key === 'perhour') { av = liveVerdict(a).netPerHour; bv = liveVerdict(b).netPerHour; } else { av = a.implied_value_usd; bv = b.implied_value_usd; } if (av < bv) return -state.dir; if (av > bv) return state.dir; return a.slug < b.slug ? -1 : 1; }); }

  function framing() { return el('section', { class: 'framing' }, el('p', null, el('b', { text: 'A rough ranking tool — not a value estimate, not investment advice. ' }), document.createTextNode('“Implied value” is a fitted ordering score — the value if a token launches, times the chance one launches in the next 12 months — not a price. The ±1 log-RMSE interval on every value is about ×/÷ ' + DATA.intervalFactor.toFixed(2) + ', because the model is weak: TVL is the only signal the value model has, and held out it explains close to none of the variance in market cap (walk-forward R² ' + FIT.walkForwardR2 + '). Launch odds come from a fitted logistic model, not the share of protocols that already have a token. Farm $/h is a scenario under a stated deposit, drop share and horizon, not a return.'))); }
  function header() { return el('header', { class: 'top' }, el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })), el('div', { class: 'top-meta' }, el('span', { text: 'Snapshot ' + DATA.as_of }), el('span', { text: 'DefiLlama protocol index' }), el('span', { text: DATA.model_version + ' model · fitted' }))); }
  function lede() { return el('section', { class: 'lede' }, el('div', null, el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by fitted implied value' }), el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The board ranks every rankable pre-token protocol — not a hand-picked few — and accounts for all ' + DATA.total_protocols + ' protocols in the snapshot: ranked, live-token, and excluded with a reason. Implied value is the value if a token launches, weighted by the fitted 12-month launch odds.' })), el('div', { class: 'facts' }, el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })), el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows ranked' }), el('b', { text: String(DATA.board_size) })), el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_total) })), el('div', { class: 'fact' }, el('span', { text: 'Excluded, with a reason' }), el('b', { text: String(DATA.excluded_size) })))); }
  function kpis() {
    var farm = DATA.rows.filter(function (r) { return liveVerdict(r).verdict === 'farm'; }).length;
    var valueKept = DATA.ablation.filter(function (a) { return a.verdict === 'kept'; }).length;
    var valueTested = DATA.ablation.filter(function (a) { return a.verdict !== 'baseline'; }).length - 1; // control term excluded
    var oddsKept = DATA.oddsAblation.filter(function (a) { return a.verdict === 'kept'; }).length;
    var oddsTested = DATA.oddsAblation.filter(function (a) { return a.verdict !== 'baseline'; }).length - 1; // control term excluded
    var flat = DATA.ablation[0];
    var shipped = DATA.ablation[1];
    return el('div', { class: 'kpis' },
      el('div', { class: 'kpi' }, el('span', { text: 'Out-of-sample miss, walk-forward' }), el('b', { text: '×' + shipped.walkForwardMiss.toFixed(2) + ' vs ×' + flat.walkForwardMiss.toFixed(2) + ' flat' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Range honesty, walk-forward' }), el('b', { text: Math.round(DATA.coverage.walkForwardP25P75 * 100) + '% · ' + Math.round(DATA.coverage.walkForwardP10P90 * 100) + '%' }), el('span', { text: 'inside P25–P75 (stated 50%) · P10–P90 (stated 80%)' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Token odds Brier, leave-one-out' }), el('b', { text: DATA.oddsAblation[4].looBrier.toFixed(3) + ' vs ' + DATA.oddsAblation[0].looBrier.toFixed(3) + ' base rate' }), el('span', { text: Math.round(DATA.oddsAblation[4].looAcc * 100) + '% called right vs ' + Math.round(DATA.oddsAblation[0].looAcc * 100) + '%' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Terms that survived both tests' }), el('b', { text: valueKept + ' of ' + valueTested + ' · ' + oddsKept + ' of ' + oddsTested }), el('span', { text: 'value terms · odds terms (controls excluded)' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Worth farming in this scenario' }), el('b', { text: String(farm) + ' of ' + DATA.board_size })),
      el('div', { class: 'kpi' }, el('span', { text: 'Watchlist ranked' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })));
  }
  function accountingBar() {
    var a = DATA.accounting;
    var groups = [
      { label: 'Ranked · watchlist', n: a.rankedWatchlist, cls: 'acc-ranked-watch' },
      { label: 'Ranked · at the $50M floor', n: a.rankedAtFloor, cls: 'acc-ranked-floor' },
      { label: 'Ranked · below the floor', n: a.rankedBelowFloor, cls: 'acc-ranked-early' },
      { label: 'Live · token priced', n: a.livePriced, cls: 'acc-live-priced' },
      { label: 'Live · recorded, no usable cap', n: a.liveRecordedNoCap, cls: 'acc-live-recorded' },
      { label: 'Excluded · wrapped / staked / bridged', n: a.excludedWrapped, cls: 'acc-ex-wrapped' },
      { label: 'Excluded · centralised exchange', n: a.excludedCex, cls: 'acc-ex-cex' },
      { label: 'Excluded · versioned product', n: a.excludedVersioned, cls: 'acc-ex-versioned' }
    ];
    var total = DATA.total_protocols;
    var bar = el('div', { class: 'acc-bar' }, groups.map(function (g) { return el('div', { class: 'acc-seg ' + g.cls, style: 'width:' + (g.n / total * 100).toFixed(2) + '%', title: g.label + ': ' + g.n }); }));
    var legend = el('ul', { class: 'acc-legend' }, groups.map(function (g) { return el('li', null, el('span', { class: 'acc-swatch ' + g.cls }), el('span', { text: g.label }), el('b', { class: 'num', text: String(g.n) })); }));
    return el('section', { class: 'panel account' }, el('h2', { text: 'Protocol accounting — all ' + total + ' protocols in the snapshot' }), bar, legend, el('p', { class: 'sub', text: 'Ranked ' + DATA.board_size + ' + live ' + DATA.live_total + ' + excluded ' + DATA.excluded_size + ' = ' + total + '. The ranked board covers the watchlist and every other rankable pre-token protocol; the live set already trades, so its market cap is a fact, not a model; each excluded protocol carries its reason on the Excluded tab.' }));
  }
  function checkStrip() {
    var rows = DATA.rows;
    var mismatches = 0;
    var recomputedTotal = 0;
    var storedTotal = 0;
    rows.forEach(function (r) {
      var v = valueIfLaunchesOf(r);
      var odds = launchOddsOf(r);
      var implied = Math.max(1, Math.round(v.value * odds));
      var f = farmVerdictOf(r, implied, DEFAULT_SCENARIO);
      recomputedTotal += implied;
      storedTotal += r.implied_value_usd;
      if (v.value !== r.value_if_launches_usd || Math.abs(odds - r.launch_odds) > 0.0015 || implied !== r.implied_value_usd || f.verdict !== r.verdict || Math.abs(f.netPerHour - r.net_per_hour) > 0.015) mismatches++;
    });
    var ranksOk = rows.every(function (r, i) { return r.rank === i + 1; });
    var mono = rows.every(function (r, i) { return i === 0 || r.implied_value_usd <= rows[i - 1].implied_value_usd; });
    var watchOk = rows.filter(isWatch).length === DATA.watchlist_size;
    var ledger = DATA.board_size + DATA.live_total + DATA.excluded_size;
    var checksum = boardChecksum(rows);
    var checksumOk = checksum === DATA.checksum;
    var checks = [
      { label: 'rows recomputed in the browser', ok: mismatches === 0, detail: mismatches === 0 ? rows.length + ' rows match board.json' : mismatches + ' rows differ' },
      { label: 'ranks 1..N in order', ok: ranksOk, detail: ranksOk ? '1–' + rows.length : 'out of order' },
      { label: 'values never rise', ok: mono, detail: mono ? 'non-increasing' : 'a row outranks the one above it' },
      { label: 'totals equal', ok: recomputedTotal === storedTotal, detail: fmtUsd(storedTotal) + ' stored = recomputed' },
      { label: 'checksum matches main.ts', ok: checksumOk, detail: checksum },
      { label: 'watchlist', ok: watchOk, detail: DATA.watchlist_size + '/' + DATA.watchlist_size },
      { label: 'ledger', ok: ledger === DATA.total_protocols, detail: ledger + '/' + DATA.total_protocols }
    ];
    return el('section', { class: 'panel checkstrip' }, el('h2', { text: 'Recomputation check — the dashboard re-derives the board from the row figures' }), el('ul', { class: 'checks' }, checks.map(function (c) { return el('li', { class: c.ok ? 'ok' : 'bad' }, el('b', { text: (c.ok ? '✓ ' : '✗ ') + c.label }), el('span', { class: 'num', text: c.detail })); })), el('p', { class: 'sub', text: 'The check recomputes every row’s value if a token launches, launch odds, odds-weighted implied value and default-scenario farm verdict from its TVL, age, growth and name, and compares them with board.json. Rank ranges across bootstrap refits are not recomputed here — they need 200 refits of both models, which main.ts does at build time.' }));
  }
  function ablationTable() {
    var tbody = el('tbody');
    DATA.ablation.forEach(function (a) { tbody.appendChild(el('tr', null, el('td', { text: a.name }), el('td', { class: 'num', text: '×' + a.looMiss.toFixed(2) }), el('td', { class: 'num', text: '×' + a.walkForwardMiss.toFixed(2) }), el('td', null, el('span', { class: 'badge ' + (a.verdict === 'kept' ? 'farm' : a.verdict === 'baseline' ? '' : 'skip'), text: a.verdict })))); });
    return el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Value model: typical miss (× factor), leave-one-out and walk-forward. A term is kept only if it lowers the miss in BOTH tests. The shipped model is “log TVL only”.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Term added in order' }), el('th', { scope: 'col', text: 'Leave-one-out miss' }), el('th', { scope: 'col', text: 'Walk-forward miss' }), el('th', { scope: 'col', text: 'Verdict' }))), tbody));
  }
  function oddsAblationTable() {
    var tbody = el('tbody');
    DATA.oddsAblation.forEach(function (a) { tbody.appendChild(el('tr', null, el('td', { text: a.name }), el('td', { class: 'num', text: a.looBrier.toFixed(4) }), el('td', { class: 'num', text: a.walkForwardBrier.toFixed(4) }), el('td', { class: 'num', text: Math.round(a.looAcc * 100) + '%' }), el('td', { class: 'num', text: Math.round(a.walkForwardAcc * 100) + '%' }), el('td', null, el('span', { class: 'badge ' + (a.verdict === 'kept' ? 'farm' : a.verdict === 'baseline' ? '' : 'skip'), text: a.verdict })))); });
    return el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Odds model: Brier score (lower is better), leave-one-out and walk-forward, with the share called right. A term is kept only if it lowers the Brier score in BOTH tests. Growth is kept on the walk-forward improvement (0.322 to 0.310); its leave-one-out improvement is 0.000007, effectively a tie.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Term added in order' }), el('th', { scope: 'col', text: 'Leave-one-out Brier' }), el('th', { scope: 'col', text: 'Walk-forward Brier' }), el('th', { scope: 'col', text: 'LOO called right' }), el('th', { scope: 'col', text: 'WF called right' }), el('th', { scope: 'col', text: 'Verdict' }))), tbody));
  }
  function rangeTable() {
    var c = DATA.coverage;
    var tbody = el('tbody');
    [['P25–P75', '50%', c.looP25P75, c.walkForwardP25P75], ['P10–P90', '80%', c.looP10P90, c.walkForwardP10P90], ['Within ×3 of the model', '—', c.looWithin3x, c.walkForwardWithin3x]].forEach(function (row) { tbody.appendChild(el('tr', null, el('td', { text: row[0] }), el('td', { class: 'num', text: row[1] }), el('td', { class: 'num', text: Math.round(row[2] * 100) + '%' }), el('td', { class: 'num', text: Math.round(row[3] * 100) + '%' }))); });
    return el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Range honesty: the share of real caps inside the stated range on held-out peers. Intervals come from the leave-one-out residual quantiles (q10 ' + DATA.intervals.q10 + ', q25 ' + DATA.intervals.q25 + ', q75 ' + DATA.intervals.q75 + ', q90 ' + DATA.intervals.q90 + ' in log terms).' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Range' }), el('th', { scope: 'col', text: 'Stated' }), el('th', { scope: 'col', text: 'Leave-one-out' }), el('th', { scope: 'col', text: 'Walk-forward' }))), tbody));
  }
  function integrity() {
    return el('section', { class: 'integrity' },
      el('h2', { text: 'Integrity: what the model can and cannot do' }),
      el('p', null, el('b', { text: 'Rough ranking tool, not a value estimate: ' }), document.createTextNode('“implied value” orders protocols; it does not say what a token would be worth, and nothing here is investment advice. Reproduce every fitted number with scripts/fit-eval.mjs — coefficients, ablation tables, coverage and bootstrap intervals, the launch-odds fit and the Weibull comparison — and check them against the code with its --check mode.')),
      el('p', null, el('b', { text: 'Fitted on the peers’ record, one value term: ' }), document.createTextNode('log(market cap) regressed on log(TVL) alone, over the ' + FIT.trainN + ' live-token protocols with a positive market cap. Held out, with nothing leaking from the test rows: walk-forward R² ' + FIT.walkForwardR2 + ' on ' + FIT.walkForwardTestN + ' test protocols (log RMSE ' + FIT.walkForwardRmse + '), and 5-fold log RMSE ' + FIT.fiveFoldRmse + ' against ' + FIT.meanOnlyFiveFoldRmse + ' for simply predicting the mean. TVL is a real signal; it is a weak one. The hand-tuned radar-2 formula scored R² ' + FIT.baselineWalkForwardR2 + ' on the same split.')),
      ablationTable(),
      el('p', null, el('b', { text: 'Launch odds are a fitted logistic, not a survival curve: ' }), document.createTextNode('logit = ' + ODDS.intercept + ' + ' + ODDS.agePerYear + ' × age in years + ' + ODDS.growth + ' × 7-day growth (winsorized to ±100%) + a family offset (ridge 16, families with at least 2 members; 78 families). Fitted on the ' + DATA.hazard.knownAgeN + ' protocols with a known listing date; the odds are the forward 12-month probability, (F(a+365) − F(a)) / (1 − F(a)). In-sample log-likelihood ' + ODDS.logLikelihood + '.')),
      oddsAblationTable(),
      el('p', null, el('b', { text: 'The Weibull survival model loses: ' }), document.createTextNode('on the same held-out basis it scores leave-one-out Brier ' + DATA.oddsWeibull.looBrier + ' against the logistic’s ' + DATA.oddsAblation[4].looBrier + ', and log-likelihood ' + DATA.hazard.logLikelihood + ' against the logistic’s ' + ODDS.logLikelihood + '. It wins the walk-forward Brier (' + DATA.oddsWeibull.walkForwardBrier + ' against ' + DATA.oddsAblation[4].walkForwardBrier + '), but that test is confounded: the train half is 78% live and the test half 40% live, so a model fitted on the train half over-predicts launches on the test half. Leave-one-out is the informative odds test. One more limit, stated plainly: the logistic’s forward odds rise with age while the observed prevalence plateaus near 80% after 3–4 years, so it likely overstates forward odds for old protocols.')),
      rangeTable(),
      el('p', null, el('b', { text: 'Bootstrap — how much evidence is there: ' }), document.createTextNode(DATA.bootstrap.reps.toLocaleString('en-US') + ' resamples, fixed seed ' + DATA.bootstrap.seed + ': walk-forward R² 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of resamples, so held-out skill is not distinguishable from zero on ' + FIT.walkForwardTestN + ' test protocols. Log-TVL coefficient 95% CI [' + DATA.bootstrap.logTvl.lo + ', ' + DATA.bootstrap.logTvl.hi + '], above zero in ' + Math.round(DATA.bootstrap.logTvl.shareAboveZero * 100) + '% of resamples. Odds age coefficient 95% CI [' + DATA.bootstrap.oddsAge.lo + ', ' + DATA.bootstrap.oddsAge.hi + ']; odds growth coefficient 95% CI [' + DATA.bootstrap.oddsGrowth.lo + ', ' + DATA.bootstrap.oddsGrowth.hi + '], negative in ' + Math.round((1 - DATA.bootstrap.oddsGrowth.shareAboveZero) * 100) + '% of resamples but the interval crosses zero.')),
      el('p', null, el('b', { text: 'Prediction interval, not a point: ' }), document.createTextNode('every value if a token launches carries a P25–P75 and a P10–P90 interval from the leave-one-out residuals, and a ±1 log-RMSE interval — the point divided and multiplied by ' + DATA.intervalFactor.toFixed(2) + ', about a 68% interval — because the walk-forward log RMSE is ' + FIT.walkForwardRmse + '. The intervals are wide because the model is weak, and the board shows them rather than hiding them.')),
      el('p', null, el('b', { text: 'Farm verdicts are scenarios: ' }), document.createTextNode('the expected drop is the odds-weighted implied value times the drop share, times the deposit’s share of TVL after depositing, under the deposit, drop share and horizon you set below (defaults: plan size 0.02% of TVL capped at $10,000, drop share 7%, horizon 12 weeks). Fees and hours come from the 10-step plan itself. Farm at $10/h or better with a positive net, marginal on a positive net, skip at zero or below. A verdict is a scenario under those assumptions, not a return.')));
  }
  function modelPanel() { var m = FIT; return el('section', { class: 'panel model' }, el('h2', { text: 'How implied value is computed — fitted, not guessed' }), el('p', { class: 'sub', text: 'Every row is scored by two fitted functions on the snapshot’s own peers. No protocol name is special-cased, and no row is hand-picked. It is a rough ranking tool, not a value estimate.' }), el('div', { class: 'formula' }, 'value if a token launches = exp(' + m.intercept + ' + ' + m.logTvl + ' x ln(tvl_usd))'), el('div', { class: 'formula' }, 'launch odds = (F(age + 365) - F(age)) / (1 - F(age)),  F from logit ' + ODDS.intercept + ' + ' + ODDS.agePerYear + ' x ageYears + ' + ODDS.growth + ' x growth (winsorized ±100%) + family offset'), el('div', { class: 'formula' }, 'implied value = value if a token launches x launch odds'), el('p', { class: 'sub', text: 'The value part depends on TVL alone, so a large protocol with poor odds can sit below a smaller one with good odds. The 7-day TVL change, the category, the age and the chain count were tested held out for the value model and dropped: none of them lowered the typical miss in both tests. The range on every value is a P25–P75 interval from the leave-one-out residuals, with a ±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + ') beside it. Launch odds are the chance of a launch in the next ' + DATA.hazard.horizonDays + ' days given no token yet, from the fitted logistic — not the share of protocols that already have a token. Farm verdicts are scenarios under the deposit, drop share and horizon set below.' }), el('p', { class: 'sub', text: 'Held out, walk-forward R² is ' + m.walkForwardR2 + ' on ' + m.walkForwardTestN + ' test protocols (bootstrap 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of ' + DATA.bootstrap.reps.toLocaleString('en-US') + ' resamples), and 5-fold log RMSE is ' + m.fiveFoldRmse + ' against ' + m.meanOnlyFiveFoldRmse + ' for predicting the mean. The log-TVL coefficient is solidly positive (95% CI [' + DATA.bootstrap.logTvl.lo + ', ' + DATA.bootstrap.logTvl.hi + ']); little else here is established.' })); }

  function spotlight() { var top = DATA.rows.slice(0, 5); return el('div', { class: 'spot' }, top.map(function (r) { return el('div', { class: 'spot-card', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter') openDetail(r.slug); } }, el('span', { text: '#' + r.rank + ' · ' + (r.category || 'Other') }), el('b', { text: r.name }), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) + ' implied · ' + Math.round(r.launch_odds * 100) + '% launch odds' })); })); }
  function scenarioControls() {
    var sc = state.scenario;
    function slider(id, label, min, max, step, value, format, oninput) {
      var out = el('output', { for: id, text: format(value) });
      var input = el('input', { type: 'range', id: id, min: String(min), max: String(max), step: String(step), value: String(value), 'aria-label': label });
      input.addEventListener('input', function () { var v = parseFloat(input.value); oninput(v); out.textContent = format(v); render(); });
      return el('div', { class: 'field slider-field' }, el('label', { for: id, text: label }), input, out);
    }
    var plan = slider('plan-size', 'Plan size (% of TVL)', 0.005, 0.1, 0.005, sc.planSizePct * 100, function (v) { return v.toFixed(3) + '% of TVL'; }, function (v) { state.scenario.planSizePct = v / 100; });
    var drop = slider('drop-share', 'Drop share', 1, 20, 0.5, sc.dropShare * 100, function (v) { return v.toFixed(1) + '% of implied value'; }, function (v) { state.scenario.dropShare = v / 100; });
    var weeks = slider('horizon', 'Horizon', 4, 26, 2, sc.weeks, function (v) { return v + ' weeks'; }, function (v) { state.scenario.weeks = v; });
    var reset = el('button', { class: 'button', type: 'button', text: 'Reset to default', onclick: function () { state.scenario = { planSizePct: DEFAULT_SCENARIO.planSizePct, dropShare: DEFAULT_SCENARIO.dropShare, weeks: DEFAULT_SCENARIO.weeks }; render(); } });
    var isDefault = sc.planSizePct === DEFAULT_SCENARIO.planSizePct && sc.dropShare === DEFAULT_SCENARIO.dropShare && sc.weeks === DEFAULT_SCENARIO.weeks;
    return el('section', { class: 'panel scenario' }, el('h2', { text: 'Farm scenario — the verdicts below follow these settings' }), el('div', { class: 'sliders' }, plan, drop, weeks), el('p', { class: 'sub', text: 'Deposit is the plan size times TVL, capped at $10,000. Expected drop is the odds-weighted implied value times the drop share, times the deposit’s share of TVL after depositing. Fees ($' + feesFor(sc).toFixed(2) + ') and hours (' + hoursFor(sc) + ') come from the 10-step plan at this horizon. ' + (isDefault ? 'This is the default scenario the board was built at.' : 'This is not the default scenario — the check strip still verifies the default one.') }), reset);
  }
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' }, el('option', { value: 'all', text: 'All categories' }), categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); }));
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var ch = el('select', { id: 'chain', 'aria-label': 'Filter by chain' }, el('option', { value: 'all', text: 'All chains' }), chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); }));
    ch.addEventListener('change', function () { state.chain = ch.value; writeHash(); render(); });
    var counts = { all: DATA.rows.length, farm: 0, marginal: 0, skip: 0 };
    DATA.rows.forEach(function (r) { counts[liveVerdict(r).verdict]++; });
    var verdictTabs = el('div', { class: 'tabs verdict-tabs' }, ['all', 'farm', 'marginal', 'skip'].map(function (v) { return el('button', { type: 'button', 'aria-pressed': state.verdict === v ? 'true' : 'false', text: (v === 'all' ? 'All' : v.charAt(0).toUpperCase() + v.slice(1)) + ' (' + counts[v] + ')', onclick: function () { state.verdict = v; render(); } }); }));
    var watch = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.watchOnly ? 'checked' : null, onclick: function () { state.watchOnly = !state.watchOnly; render(); } }), document.createTextNode('Watchlist only'));
    var ranked = el('button', { type: 'button', 'aria-pressed': state.tab === 'ranked' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'ranked'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var excl = el('button', { type: 'button', 'aria-pressed': state.tab === 'excluded' ? 'true' : 'false', text: 'Excluded', onclick: function () { state.tab = 'excluded'; writeHash(); render(); } });
    var csvBtn = el('button', { class: 'button export', type: 'button', text: 'Download CSV', onclick: function () { downloadCsv(); } });
    var countText = state.tab === 'ranked' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live_total + ' live-token protocols (top ' + DATA.live.length + ' shown)' : DATA.excluded.length + ' excluded protocols';
    return el('div', { class: 'controls' }, el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search), el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat), el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), ch), watch, el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Farm verdict (this scenario)' }), verdictTabs), el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), el('div', { class: 'tabs' }, ranked, live, excl)), csvBtn, el('span', { class: 'count', text: countText }));
  }
  function sortHeader(key, label) { return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } }, label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null)); }
  function verdictBadge(v) { return el('span', { class: 'badge ' + (v === 'farm' ? 'farm' : v === 'marginal' ? 'marginal' : 'skip'), text: v }); }
  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) return el('div', { class: 'panel' }, el('div', { class: 'empty' }, el('h2', { text: 'No protocol matches that filter' }), el('p', { text: 'Clear the search or pick another category to see the board again.' }), el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.watchOnly = false; writeHash(); render(); } })));
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) { var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d); var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'; var v = liveVerdict(r); tbody.appendChild(el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } },
      el('td', { class: 'num', text: String(r.rank) }, el('div', { class: 'sub', text: 'range ' + r.rank_min + '–' + r.rank_max })),
      el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
      el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
      el('td', { class: 'num ' + gc, text: growth }),
      el('td', { class: 'num', text: fmtAge(r.age_days) }),
      el('td', { class: 'num', text: Math.round(r.launch_odds * 100) + '%' }),
      el('td', { class: 'num', text: fmtUsd(r.value_if_launches_usd) }),
      el('td', null, el('div', { class: 'implied' }, el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })), el('div', { class: 'sub', text: 'P25–P75 ' + fmtUsd(r.implied_p25_usd) + ' – ' + fmtUsd(r.implied_p75_usd) })),
      el('td', null, verdictBadge(v.verdict), el('div', { class: 'sub', text: 'net $' + v.net.toFixed(2) + ' after $' + v.fees.toFixed(2) + ' fees' })),
      el('td', { class: 'num', text: '$' + v.netPerHour.toFixed(2) + '/h' }, el('div', { class: 'sub', text: 'T-bill $' + v.tbill.toFixed(2) })),
      el('td', null, isWatch(r) ? el('span', { class: 'badge watch', text: 'watchlist' }) : el('span', { class: 'badge', text: 'early' })))); });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols, largest odds-weighted implied value first. Rank range is the min–max rank across ' + DATA.bootstrap.reps + ' bootstrap refits of both models. The range under each value is its P25–P75 interval from the leave-one-out residuals; the ±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + ') is in the detail view. Farm verdict, net and net/hour follow the scenario above. Select a row for its model, launch odds and farm plan.' }), el('thead', null, el('tr', null, sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'), sortHeader('growth', '7d'), sortHeader('age', 'No-token age'), sortHeader('odds', 'Token odds'), sortHeader('value', 'If it launches'), sortHeader('implied', 'Implied value'), el('th', { scope: 'col', text: 'Verdict' }), sortHeader('perhour', 'Net / hour'), el('th', { scope: 'col', text: 'Scope' }))), tbody)));
  }
  function liveTable() { var tbody = el('tbody'); DATA.live.forEach(function (r) { tbody.appendChild(el('tr', null, el('td', { class: 'num', text: 'live' }), el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }), el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }), el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }), el('td', null, el('span', { class: 'badge', text: 'already trades' })))); }); return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. The top 24 by market cap are shown here; all ' + DATA.live_total + ' with a token record are accounted for in the data.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))), tbody))); }
  function excludedTable() { var tbody = el('tbody'); DATA.excluded.forEach(function (r) { tbody.appendChild(el('tr', null, el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') }))), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }), el('td', null, el('span', { class: 'sub', text: r.reason })))); }); return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols set aside from the ranking, each with the reason. Together with the ranked board and the live-token set, every one of the 758 protocols in the snapshot is accounted for.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why excluded' }))), tbody))); }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0]; if (!row) return;
    state.selected = slug; writeHash(); dialog.textContent = '';
    var sc = state.scenario;
    var steps = farmSteps(row, sc);
    var v = valueIfLaunchesOf(row);
    var odds = launchOddsOf(row);
    var f = farmVerdictOf(row, row.implied_value_usd, sc);
    var fam = DATA.oddsFamily[stemOf(row.name)] || 0;
    dialog.appendChild(el('div', { class: 'detail-head' }, el('div', null, el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + ' (bootstrap range ' + row.rank_min + '–' + row.rank_max + ')' + (isWatch(row) ? ' · watchlist' : ' · early') }), el('h2', { id: 'detail-title', text: row.name }), el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })), el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Implied value — two fitted parts' }), el('div', { class: 'equation' },
      el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
      el('div', null, el('span', { text: 'Seven-day growth (winsorized ±100% for the odds)' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
      el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
      el('div', null, el('span', { text: 'Value if a token launches (log-TVL term ' + v.logTvlTerm + ')' }), el('b', { class: 'num', text: fmtUsd(row.value_if_launches_usd) })),
      el('div', null, el('span', { text: 'P25–P75 of that value' }), el('b', { class: 'num', text: fmtUsd(v.p25) + ' – ' + fmtUsd(v.p75) })),
      el('div', null, el('span', { text: 'P10–P90 of that value' }), el('b', { class: 'num', text: fmtUsd(v.p10) + ' – ' + fmtUsd(v.p90) })),
      el('div', null, el('span', { text: '±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + ', ~68%)' }), el('b', { class: 'num', text: fmtUsd(v.low) + ' – ' + fmtUsd(v.high) })),
      el('div', null, el('span', { text: 'Launch odds, next ' + DATA.hazard.horizonDays + ' days' }), el('b', { class: 'num', text: Math.round(row.launch_odds * 100) + '%' })),
      el('div', null, el('span', { text: 'Implied value (value × odds)' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })),
      el('div', null, el('span', { text: 'P25–P75 of the implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_p25_usd) + ' – ' + fmtUsd(row.implied_p75_usd) })),
      el('div', null, el('span', { text: '±1 log-RMSE interval of the implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_low_usd) + ' – ' + fmtUsd(row.implied_high_usd) }))),
      el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same two fitted functions score every protocol. The page recomputes this row as ' + fmtUsd(v.value) + ' if a token launches and ' + Math.round(odds * 100) + '% launch odds — the same numbers board.json carries. The odds come from logit ' + ODDS.intercept + ' + ' + ODDS.agePerYear + ' × ' + (row.age_days === null ? 'unknown age' : (row.age_days / 365).toFixed(2) + ' years') + ' + ' + ODDS.growth + ' × ' + growthOf(row).toFixed(2) + ' growth' + (fam !== 0 ? ' + ' + fam + ' family offset (' + stemOf(row.name) + ')' : ' (no family offset)') + '. Bootstrap rank range ' + row.rank_min + '–' + row.rank_max + ' over ' + DATA.bootstrap.reps + ' refits: the rank moves that much when the fitted coefficients are re-estimated on resampled peers.' }),
      el('p', { class: 'sub', text: 'Held out, the value model has little demonstrated skill beyond TVL itself: walk-forward R² ' + FIT.walkForwardR2 + ' on ' + FIT.walkForwardTestN + ' test protocols (bootstrap 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of resamples), 5-fold log RMSE ' + FIT.fiveFoldRmse + ' against ' + FIT.meanOnlyFiveFoldRmse + ' for predicting the mean. The odds model calls ' + Math.round(DATA.oddsAblation[4].looAcc * 100) + '% of held-out peers right, against ' + Math.round(DATA.oddsAblation[0].looAcc * 100) + '% for the base rate. This is a rough ranking score, not a value estimate and not investment advice.' })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm verdict — this scenario' }), el('div', null, el('span', { class: 'verdict ' + f.verdict, text: f.verdict.toUpperCase() + ' — $' + f.netPerHour.toFixed(2) + ' / hour' })), el('div', { class: 'equation' },
      el('div', null, el('span', { text: 'Scenario' }), el('b', { class: 'num', text: 'plan ' + (sc.planSizePct * 100).toFixed(3) + '% of TVL · drop ' + Math.round(sc.dropShare * 100) + '% · ' + sc.weeks + ' weeks' })),
      el('div', null, el('span', { text: 'Deposit (capped at $10,000)' }), el('b', { class: 'num', text: '$' + f.deposit.toLocaleString('en-US') })),
      el('div', null, el('span', { text: 'Drop pool (implied × drop share)' }), el('b', { class: 'num', text: '$' + f.pool.toLocaleString('en-US') })),
      el('div', null, el('span', { text: 'Expected drop (deposit’s share of TVL)' }), el('b', { class: 'num', text: '$' + f.drop.toFixed(2) })),
      el('div', null, el('span', { text: 'Fees for the plan' }), el('b', { class: 'num', text: '$' + f.fees.toFixed(2) })),
      el('div', null, el('span', { text: 'Hours for the plan' }), el('b', { class: 'num', text: String(f.hours) })),
      el('div', null, el('span', { text: 'Net of fees' }), el('b', { class: 'num', text: '$' + f.net.toFixed(2) })),
      el('div', null, el('span', { text: 'Net per hour' }), el('b', { class: 'num', text: '$' + f.netPerHour.toFixed(2) })),
      el('div', null, el('span', { text: 'T-bill on the same deposit, same horizon (4% annual)' }), el('b', { class: 'num', text: '$' + f.tbill.toFixed(2) })),
      el('div', null, el('span', { text: 'Fees covered above an implied value of' }), el('b', { class: 'num', text: '$' + f.feesCoveredAbove.toLocaleString('en-US') })),
      el('div', null, el('span', { text: 'Same pool split among 1,000 farmers' }), el('b', { class: 'num', text: '$' + f.expected1000.toFixed(2) + ' each · ' + f.verdict1000 + ' ($' + f.netPerHour1000.toFixed(2) + '/h)' })),
      el('div', null, el('span', { text: 'Same pool split among 10,000 farmers' }), el('b', { class: 'num', text: '$' + f.expected10000.toFixed(2) + ' each · ' + f.verdict10000 + ' ($' + f.netPerHour10000.toFixed(2) + '/h)' }))),
      el('p', { class: 'sub', text: f.exitRule + ' Farm at $10/h or better with a positive net, marginal on a positive net, skip at zero or below. The 1,000 / 10,000 splits use a different allocation rule — the pool divided evenly — and are shown only to show how crowded the pool gets. A verdict is a scenario under these assumptions, not a return.' })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm plan — 10 steps' }), el('ol', { class: 'steps' }, steps.map(function (s) { var at = s.indexOf(' Cost: '); var action = at >= 0 ? s.slice(0, at) : s; var tail = at >= 0 ? s.slice(at + 1) : ''; return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail })); })), el('p', { class: 'sub', text: 'The plan’s fees ($' + f.fees.toFixed(2) + ') and hours (' + f.hours + ') are the same ones the verdict above uses. The plan is generated from the snapshot figures for this protocol; it is a starting checklist, not a guarantee of an airdrop.' }), el('button', { class: 'button', type: 'button', text: 'Copy farm plan', onclick: function () { copyFarmPlan(row.slug); } })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Nearest priced peers' }), el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'The five live-token protocols closest in TVL. “Cap ÷ model” divides the peer’s real market cap by the shipped model’s leave-one-out prediction for it — above 1 means the peer trades above what TVL alone predicts.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Token' }), el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Cap / TVL' }), el('th', { scope: 'col', text: 'Cap ÷ held-out model' }))), el('tbody', null, row.nearest_peers.map(function (np) { return el('tr', null, el('td', null, el('b', { text: np.name })), el('td', { text: np.category || 'Other' }), el('td', { class: 'num', text: fmtUsd(np.tvl_usd) }), el('td', { class: 'num', text: fmtUsd(np.mcap_usd) }), el('td', { class: 'num', text: np.cap_per_tvl.toFixed(2) + '×' }), el('td', { class: 'num', text: np.cap_div_model.toFixed(2) + '×' })); }))))));
    var netShares = [0.035, 0.07, 0.14];
    var planDeposit = Math.round(depositFor(row, sc));
    var netDeposits = [1000, 3000, planDeposit, 30000];
    var netRows = netDeposits.map(function (d) {
      return el('tr', null, el('td', { class: 'num', text: '$' + d.toLocaleString('en-US') + (d === planDeposit ? ' (plan)' : d === 30000 ? ' (over the $10,000 cap)' : '') }), netShares.map(function (s) {
        var drop = row.implied_value_usd * s * d / (row.tvl_usd + d);
        var net = round2(drop - f.fees);
        var nph = round2(net / f.hours);
        return el('td', { class: 'num', text: '$' + net.toFixed(2) + ' ($' + nph.toFixed(2) + '/h)' });
      }));
    });
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Net by drop share and deposit' }), el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Net of fees (net per hour) at this horizon, for three drop shares and four deposits. The $30,000 deposit is a sensitivity beyond the $10,000 cap.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Deposit' }), netShares.map(function (s) { return el('th', { scope: 'col', text: Math.round(s * 100) + '% drop share' }); }))), el('tbody', null, netRows)))));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  }
  function csvCell(value) {
    if (value === null || value === undefined) return '';
    var text = String(value);
    if (text.indexOf(',') >= 0 || text.indexOf('"') >= 0 || text.indexOf('\n') >= 0) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }
  function csvOf(list) {
    var header = ['rank', 'rank_min', 'rank_max', 'slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'value_if_launches_usd', 'implied_value_usd', 'implied_low_usd', 'implied_high_usd', 'implied_p25_usd', 'implied_p75_usd', 'launch_odds', 'deposit_usd', 'drop_usd', 'net_usd', 'net_per_hour', 'tbill_usd', 'verdict', 'net_per_hour_1000', 'net_per_hour_10000', 'verdict_1000', 'verdict_10000', 'fees_covered_above_usd', 'scope'].join(',');
    var lines = list.map(function (r) {
      var v = liveVerdict(r);
      return [r.rank, r.rank_min, r.rank_max, r.slug, r.name, r.category || '', (r.chains || []).join(';'), r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days, r.value_if_launches_usd, r.implied_value_usd, r.implied_low_usd, r.implied_high_usd, r.implied_p25_usd, r.implied_p75_usd, r.launch_odds, v.deposit, v.drop, v.net, v.netPerHour, v.tbill, v.verdict, v.netPerHour1000, v.netPerHour10000, v.verdict1000, v.verdict10000, v.feesCoveredAbove, isWatch(r) ? 'watchlist' : 'early'].map(csvCell).join(',');
    });
    return [header].concat(lines).join('\n') + '\n';
  }
  function downloadCsv() {
    var list = sortedRows(rows());
    var blob = new Blob([csvOf(list)], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var link = document.createElement('a');
    link.href = url;
    link.download = 'token-radar-' + DATA.as_of + '.csv';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }
  function copyFarmPlan(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    var text = row.name + ' farm plan (' + DATA.model_version + ')\n' + farmSteps(row, state.scenario).map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header()); shell.appendChild(framing()); shell.appendChild(lede()); shell.appendChild(kpis()); shell.appendChild(accountingBar()); shell.appendChild(checkStrip()); shell.appendChild(integrity());
    if (state.tab === 'ranked') shell.appendChild(spotlight());
    shell.appendChild(scenarioControls());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'ranked' ? boardTable() : state.tab === 'live' ? liveTable() : excludedTable());
    if (state.tab === 'ranked') shell.appendChild(modelPanel());
    shell.appendChild(el('p', { class: 'foot', text: 'Snapshot ' + DATA.as_of + ' · Source: DefiLlama protocol index · A rough ranking tool, not a value estimate and not investment advice. Implied values are odds-weighted and carry a P25–P75 interval from the leave-one-out residuals plus a ±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + '). Farm verdicts are scenarios under the deposit, drop share and horizon set above.' }));
    app.appendChild(shell); app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }
  readHash(); render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
