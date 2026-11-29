// Token Radar dashboard, radar-3. Reads window.RADAR (data.js beside
// dashboard/) and renders the ranked board, the live-token and excluded
// accounts, filters, a per-protocol detail drawer with the fitted model's
// inputs, launch odds and a costed farm verdict. No network.
//
// The dashboard recomputes the fitted terms and the farm plan from the
// snapshot figures itself, so the numbers it shows can be checked against
// board.json without trusting the build: the same constants live in
// lib/model.ts, and the detail view prints the recomputation.
(function () {
  'use strict';
  var DATA = window.RADAR;
  if (!DATA) return;
  var FIT = DATA.fit;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watchOnly: false, verdict: 'all', tab: 'ranked', sort: 'implied', dir: -1, selected: null };
  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B'; if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M'; if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K'; return usd.format(n); }
  function fmtPct(n) { if (n === null || n === undefined || !isFinite(n)) return 'n/a'; return (n > 0 ? '+' : '') + n.toFixed(2) + '%'; }
  function fmtAge(d) { if (d === null || d === undefined) return 'unknown'; if (d >= 365) return (d / 365).toFixed(1) + 'y'; return Math.max(0, Math.round(d)) + 'd'; }
  function impliedOf(row) {
    return Math.max(1, Math.round(Math.exp(FIT.intercept + FIT.logTvl * Math.log(Math.max(1, row.tvl_usd)))));
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (k === 'class') node.className = attrs[k]; else if (k === 'text') node.textContent = attrs[k]; else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]); else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]); });
    for (var i = 2; i < arguments.length; i++) { var child = arguments[i]; if (child === null || child === undefined) continue; if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); }); else if (typeof child === 'string') node.appendChild(document.createTextNode(child)); else node.appendChild(child); }
    return node;
  }
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function capitalFor(p) { if (p.tvl_usd >= 5e9) return 250; if (p.tvl_usd >= 1e9) return 150; if (p.tvl_usd >= 1e8) return 100; return 50; }
  function holdDaysFor(age) { if (age === null || age === undefined) return 30; if (age < 180) return 60; if (age < 365) return 45; return 30; }
  function actionFor(p, capital, chain) {
    var c = (p.category || '').toLowerCase(); var name = p.name;
    if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the position open.';
    if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0) return 'Provide $' + capital + ' of liquidity to ' + name + "'s main pool on " + chain + ' and keep the position open.';
    if (c.indexOf('bridge') >= 0) return 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return "Stake $" + capital + " of the chain's staking asset through " + name + ' and keep the receipt.';
    if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0) return 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    if (c.indexOf('prediction') >= 0) return 'Fund $' + capital + ' and place one market position on ' + name + '.';
    if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0) return 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    if (c.indexOf('stable') >= 0) return 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    if (c.indexOf('rwa') >= 0) return "Mint $" + capital + " of the protocol's yield asset on " + chain + ' and hold it.';
    if (c.indexOf('insurance') >= 0) return 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    return 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
  }
  function farmSteps(p) {
    var chain = chainOf(p); var capital = capitalFor(p); var hold = holdDaysFor(p.age_days);
    var second = p.chains.length > 1 ? 'Use ' + p.name + ' on ' + p.chains[1] + ' as well, with $' + Math.max(25, Math.floor(capital / 2)) + ' of USDC, so the activity spans two chains.' : 'Make a second, different action on ' + p.name + ' — a swap, a borrow or a vote — so the wallet is not a single-deposit address.';
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
      { text: actionFor(p, capital, chain), cost: '$' + capital + ' of capital and about $' + (capital >= 150 ? 8 : 4) + ' of gas', time: '15 minutes to set up' },
      { text: second, cost: 'about $' + (capital >= 150 ? 4 : 2) + ' of gas', time: '10 minutes' },
      { text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.', cost: 'about $2 of gas a week', time: '10 minutes a week' },
      { text: 'Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
      { text: "Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.", cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
      { text: 'Write the wallet, the dates and every transaction in a farm log, then plan the exit before the token launches so you are not forced to sell on day one.', cost: 'nothing but the log', time: '10 minutes' }
    ].map(function (s) { var t = s.text + ' Cost: ' + s.cost + '. Time: ' + s.time + '.'; return t.length > 600 ? t.slice(0, 596) + '...' : t; });
  }
  function farmVerdictOf(row) {
    var capital = capitalFor(row); var hold = holdDaysFor(row.age_days); var weeks = Math.max(1, Math.floor(hold / 7));
    var gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks + (capital >= 150 ? 4 : 2);
    var hours = Math.round((1.5 + (weeks * 10) / 60) * 100) / 100;
    var pool = row.implied_value_usd * row.launch_odds * DATA.farm.cohortShare;
    var expected = Math.round((pool / DATA.farm.cohortFarmers) * 100) / 100;
    var expected10000 = Math.round((pool / DATA.farm.cohortFarmersAlt) * 100) / 100;
    var net = Math.round(((expected - gas) / hours) * 100) / 100;
    var net10000 = Math.round(((expected10000 - gas) / hours) * 100) / 100;
    var verdictFor = function (n) { return n > DATA.farm.farmThreshold ? 'farm' : n > 0 ? 'watch' : 'skip'; };
    return { expected: expected, expected10000: expected10000, gas: gas, hours: hours, net: net, net10000: net10000, verdict: verdictFor(net), verdict10000: verdictFor(net10000), breakeven: Math.max(0, Math.round(pool / (DATA.farm.farmThreshold * hours + gas))), breakevenZero: Math.max(0, Math.round(pool / gas)) };
  }
  function weibullS(age) { var h = DATA.hazard; return Math.exp(-Math.pow(Math.max(age, 0.5) / h.lambdaDays, h.k)); }
  function hazardOddsOf(row) {
    if (row.age_days === null || row.age_days === undefined) return DATA.hazard.unknownAgeOdds;
    var kap = DATA.hazard.kappa[row.category] || 1;
    return 1 - Math.pow(weibullS(row.age_days + DATA.hazard.horizonDays) / weibullS(row.age_days), kap);
  }
  function intervalOf(row) { return [Math.max(1, Math.round(row.implied_value_usd / DATA.intervalFactor)), Math.max(row.implied_value_usd, Math.round(row.implied_value_usd * DATA.intervalFactor))]; }
  function isWatch(r) { return (DATA.watchlist_slugs || []).indexOf(r.slug) >= 0; }
  function readHash() { var hash = window.location.hash.replace(/^#/, ''); if (!hash) return; var params = new URLSearchParams(hash); if (params.get('q')) state.q = params.get('q'); if (params.get('p')) state.selected = params.get('p'); if (params.get('category')) state.category = params.get('category'); if (params.get('chain')) state.chain = params.get('chain'); if (params.get('tab')) state.tab = params.get('tab'); }
  function writeHash() { var params = new URLSearchParams(); if (state.q) params.set('q', state.q); if (state.category !== 'all') params.set('category', state.category); if (state.chain !== 'all') params.set('chain', state.chain); if (state.tab !== 'ranked') params.set('tab', state.tab); if (state.selected) params.set('p', state.selected); var next = params.toString(); if (next) window.history.replaceState(null, '', '#' + next); else window.history.replaceState(null, '', window.location.pathname + window.location.search); }
  function rows() { var q = state.q.trim().toLowerCase(); return DATA.rows.filter(function (r) { if (state.watchOnly && !isWatch(r)) return false; if (state.verdict !== 'all' && r.verdict !== state.verdict) return false; if (state.category !== 'all' && r.category !== state.category) return false; if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false; if (!q) return true; var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase(); return hay.indexOf(q) >= 0; }); }
  function sortedRows(list) { return list.slice().sort(function (a, b) { var av, bv, key = state.sort; if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); } else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; } else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; } else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; } else if (key === 'odds') { av = a.launch_odds; bv = b.launch_odds; } else if (key === 'perhour') { av = a.net_per_hour; bv = b.net_per_hour; } else { av = a.implied_value_usd; bv = b.implied_value_usd; } if (av < bv) return -state.dir; if (av > bv) return state.dir; return a.slug < b.slug ? -1 : 1; }); }
  function framing() { return el('section', { class: 'framing' }, el('p', null, el('b', { text: 'A rough ranking tool — not a value estimate, not investment advice. ' }), document.createTextNode('“Implied value” is a fitted ordering score, not a price: it ranks protocols by the size of the economy a token would tax. The ±1 log-RMSE interval on every value is about ×/÷ ' + DATA.intervalFactor.toFixed(2) + ', because the model is weak: TVL is the only signal it has, and held out it explains close to none of the variance in market cap (walk-forward R² ' + FIT.walkForwardR2 + '). Launch odds are the chance of a launch in the next 12 months, given no token yet. Farm $/h is a scenario under a stated 1% assumption, not a return.'))); }
  function header() { return el('header', { class: 'top' }, el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })), el('div', { class: 'top-meta' }, el('span', { text: 'Snapshot ' + DATA.as_of }), el('span', { text: 'DefiLlama protocol index' }), el('span', { text: DATA.model_version + ' model · fitted' }))); }
  function lede() { return el('section', { class: 'lede' }, el('div', null, el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by fitted implied value' }), el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The board ranks every rankable pre-token protocol — not a hand-picked few — and accounts for all ' + DATA.total_protocols + ' protocols in the snapshot: ranked, live-token, and excluded with a reason. Implied value is a fitted ranking score, not a promise of worth.' })), el('div', { class: 'facts' }, el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })), el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows ranked' }), el('b', { text: String(DATA.board_size) })), el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_total) })), el('div', { class: 'fact' }, el('span', { text: 'Excluded, with a reason' }), el('b', { text: String(DATA.excluded_size) })))); }
  function kpis() {
    var sorted = DATA.rows.slice().sort(function (a, b) { return a.implied_value_usd - b.implied_value_usd; });
    var median = sorted[Math.floor(sorted.length / 2)].implied_value_usd;
    var farm = DATA.rows.filter(function (r) { return r.verdict === 'farm'; }).length;
    var farm10k = DATA.rows.filter(function (r) { return r.verdict_10000 === 'farm'; }).length;
    return el('div', { class: 'kpis' },
      el('div', { class: 'kpi' }, el('span', { text: 'Protocols accounted for' }), el('b', { text: String(DATA.total_protocols) + ' / ' + DATA.total_protocols })),
      el('div', { class: 'kpi' }, el('span', { text: 'Top ranking score' }), el('b', { text: fmtUsd(DATA.rows[0].implied_value_usd) })),
      el('div', { class: 'kpi' }, el('span', { text: 'Median ranking score' }), el('b', { text: fmtUsd(median) })),
      el('div', { class: 'kpi' }, el('span', { text: 'Top 12-month launch odds' }), el('b', { text: Math.round(Math.max.apply(null, DATA.rows.map(function (r) { return r.launch_odds; })) * 100) + '%' })),
      el('div', { class: 'kpi' }, el('span', { text: 'Farm @ 1,000 farmers' }), el('b', { text: String(farm) })),
      el('div', { class: 'kpi' }, el('span', { text: 'Farm @ 10,000 farmers' }), el('b', { text: String(farm10k) })));
  }
  function ablationTable() {
    var tbody = el('tbody');
    DATA.ablation.forEach(function (a) { tbody.appendChild(el('tr', null, el('td', { text: a.name }), el('td', { class: 'num', text: a.walkForwardR2.toFixed(3) }), el('td', { class: 'num', text: a.walkForwardRmse.toFixed(3) }), el('td', { class: 'num', text: a.fiveFoldRmse.toFixed(3) }))); });
    return el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Held out, with nothing leaking from the test rows: which terms earn their place. The shipped model is “log TVL only”.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Model' }), el('th', { scope: 'col', text: 'Walk-forward R²' }), el('th', { scope: 'col', text: 'Walk-forward log RMSE' }), el('th', { scope: 'col', text: '5-fold log RMSE' }))), tbody));
  }
  function integrity() {
    return el('section', { class: 'integrity' },
      el('h2', { text: 'Integrity: what the model can and cannot do' }),
      el('p', null, el('b', { text: 'Rough ranking tool, not a value estimate: ' }), document.createTextNode('“implied value” orders protocols; it does not say what a token would be worth, and nothing here is investment advice. Reproduce every fitted number with scripts/fit-eval.mjs — coefficients, held-out R² and RMSE figures, bootstrap intervals and the launch-time fit — and check them against the code with its --check mode.')),
      el('p', null, el('b', { text: 'Fitted on the peers’ record, one term: ' }), document.createTextNode('log(market cap) regressed on log(TVL) alone, over the ' + FIT.trainN + ' live-token protocols with a positive market cap. The board is therefore ordered by TVL; the fitted line only gives the ranking a scale. Held out, with nothing leaking from the test rows: walk-forward R² ' + FIT.walkForwardR2 + ' on ' + FIT.walkForwardTestN + ' test protocols (log RMSE ' + FIT.walkForwardRmse + '), and 5-fold log RMSE ' + FIT.fiveFoldRmse + ' against ' + FIT.meanOnlyFiveFoldRmse + ' for simply predicting the mean. TVL is a real signal; it is a weak one. The hand-tuned radar-2 formula scored R² ' + FIT.baselineWalkForwardR2 + ' on the same split.')),
      el('p', null, el('b', { text: 'What was tried and dropped: ' }), document.createTextNode('an earlier version also used the category’s median market-cap/TVL and the 7-day TVL change. Held out, the category multiplier made predictions worse and growth added nothing, so both are gone; age, chain count and a productive-category bonus did not help either. The table below shows each variant.')),
      ablationTable(),
      el('p', null, el('b', { text: 'Bootstrap — how much evidence is there: ' }), document.createTextNode(DATA.bootstrap.reps.toLocaleString('en-US') + ' resamples, fixed seed ' + DATA.bootstrap.seed + ': walk-forward R² 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of resamples, so held-out skill is not distinguishable from zero on ' + FIT.walkForwardTestN + ' test protocols. Log-TVL coefficient 95% CI [' + DATA.bootstrap.logTvl.lo + ', ' + DATA.bootstrap.logTvl.hi + '], above zero in ' + Math.round(DATA.bootstrap.logTvl.shareAboveZero * 100) + '% of resamples: more TVL does go with more market cap.')),
      el('p', null, el('b', { text: 'Prediction interval, not a point: ' }), document.createTextNode('every implied value carries a ±1 log-RMSE interval — the point divided and multiplied by ' + DATA.intervalFactor.toFixed(2) + ', about a 68% interval — because the walk-forward log RMSE is ' + FIT.walkForwardRmse + '. The interval is wide because the model is weak, and the board shows it rather than hiding it.')),
      el('p', null, el('b', { text: 'Launch odds are survival, not a share: ' }), document.createTextNode('the chance of launching in the next ' + DATA.hazard.horizonDays + ' days, given no token yet, from a Weibull curve fitted on the 645 protocols with a known listing date (λ ' + DATA.hazard.lambdaDays + ' days, k ' + DATA.hazard.k + '), with a category hazard multiplier. No launch dates exist in the snapshot, so launch ages are only known to be at or before the current age. The snapshot holds only protocols that still had ≥ $5M TVL on ' + DATA.as_of + ', so protocols that launched and died are absent. The fitted hazard falls with age: going years without a token makes a launch in the next year less likely, not more.')),
      el('p', null, el('b', { text: 'Farm verdicts are scenarios: ' }), document.createTextNode('expected airdrop per farmer assumes the early-farmer cohort gets 1% of launch value, split among 1,000 farmers in the base case and 10,000 in the harsher scenario. The board shows net $/h and the verdict under both, plus the farmer count at which the $10/h bar breaks even.')));
  }
  function spotlight() { var top = DATA.rows.slice(0, 5); return el('div', { class: 'spot' }, top.map(function (r) { return el('div', { class: 'spot-card', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter') openDetail(r.slug); } }, el('span', { text: '#' + r.rank + ' · ' + (r.category || 'Other') }), el('b', { text: r.name }), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) + ' implied · ' + Math.round(r.launch_odds * 100) + '% launch odds' })); })); }
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.reduce(function (a, r) { return a.concat(r.chains || []); }, []))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var cat = el('select', { id: 'category', 'aria-label': 'Filter by category' }, el('option', { value: 'all', text: 'All categories' }), categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); }));
    cat.addEventListener('change', function () { state.category = cat.value; writeHash(); render(); });
    var ch = el('select', { id: 'chain', 'aria-label': 'Filter by chain' }, el('option', { value: 'all', text: 'All chains' }), chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); }));
    ch.addEventListener('change', function () { state.chain = ch.value; writeHash(); render(); });
    var vd = el('select', { id: 'verdict', 'aria-label': 'Filter by farm verdict' }, el('option', { value: 'all', text: 'All verdicts' }), ['farm', 'watch', 'skip'].map(function (v) { return el('option', { value: v, text: v, selected: v === state.verdict ? 'selected' : null }); }));
    vd.addEventListener('change', function () { state.verdict = vd.value; render(); });
    var watch = el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: state.watchOnly ? 'checked' : null, onclick: function () { state.watchOnly = !state.watchOnly; render(); } }), document.createTextNode('Watchlist only'));
    var ranked = el('button', { type: 'button', 'aria-pressed': state.tab === 'ranked' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'ranked'; writeHash(); render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; writeHash(); render(); } });
    var excl = el('button', { type: 'button', 'aria-pressed': state.tab === 'excluded' ? 'true' : 'false', text: 'Excluded', onclick: function () { state.tab = 'excluded'; writeHash(); render(); } });
    var csvBtn = el('button', { class: 'button export', type: 'button', text: 'Download CSV', onclick: function () { downloadCsv(); } });
    var countText = state.tab === 'ranked' ? rows().length + ' rows shown' : state.tab === 'live' ? DATA.live_total + ' live-token protocols (top ' + DATA.live.length + ' shown)' : DATA.excluded.length + ' excluded protocols';
    return el('div', { class: 'controls' }, el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search), el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), cat), el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), ch), el('div', { class: 'field' }, el('label', { for: 'verdict', text: 'Farm verdict' }), vd), watch, el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Scope' }), el('div', { class: 'tabs' }, ranked, live, excl)), csvBtn, el('span', { class: 'count', text: countText }));
  }
  function sortHeader(key, label) { return el('th', { scope: 'col' }, el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = -1; } render(); } }, label, state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null)); }
  function verdictBadge(v) { return el('span', { class: 'badge ' + (v === 'farm' ? 'farm' : v === 'watch' ? 'watchv' : 'skip'), text: v }); }
  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) return el('div', { class: 'panel' }, el('div', { class: 'empty' }, el('h2', { text: 'No protocol matches that filter' }), el('p', { text: 'Clear the search or pick another category to see the board again.' }), el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.verdict = 'all'; state.watchOnly = false; writeHash(); render(); } })));
    var max = list[0].implied_value_usd || 1;
    var tbody = el('tbody');
    list.forEach(function (r) { var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d); var gc = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg'; tbody.appendChild(el('tr', { 'data-selected': state.selected === r.slug ? 'true' : 'false', tabindex: '0', onclick: function () { openDetail(r.slug); }, onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } } }, el('td', { class: 'num', text: String(r.rank) }), el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }), el('td', { class: 'num ' + gc, text: growth }), el('td', { class: 'num', text: fmtAge(r.age_days) }), el('td', null, el('div', { class: 'implied' }, el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })), el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })), el('div', { class: 'sub', text: fmtUsd(r.implied_low_usd) + ' – ' + fmtUsd(r.implied_high_usd) })), el('td', { class: 'num', text: Math.round(r.launch_odds * 100) + '%' }), el('td', { class: 'num', text: '$' + r.net_per_hour.toFixed(2) + '/h' }, el('div', { class: 'sub', text: '$' + r.net_per_hour_10000.toFixed(2) + '/h @10k' })), el('td', null, verdictBadge(r.verdict), el('div', { class: 'sub', text: '@10k: ' + r.verdict_10000 })), el('td', null, isWatch(r) ? el('span', { class: 'badge watch', text: 'watchlist' }) : el('span', { class: 'badge', text: 'early' })))); });
    return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols, largest implied value first, which is the same as largest TVL first. The range under each value is its ±1 log-RMSE prediction interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + ', about 68%). Farm $/h shows the base case at 1,000 farmers, then the harsher scenario at 10,000 farmers. Select a row for its model, launch odds and farm verdict.' }), el('thead', null, el('tr', null, sortHeader('implied', 'Rank'), sortHeader('name', 'Protocol'), sortHeader('tvl', 'TVL'), sortHeader('growth', '7d'), sortHeader('age', 'Age'), sortHeader('implied', 'Implied value'), sortHeader('odds', 'Launch odds'), sortHeader('perhour', 'Farm $/h'), el('th', { scope: 'col', text: 'Verdict' }), el('th', { scope: 'col', text: 'Scope' }))), tbody)));
  }
  function liveTable() { var tbody = el('tbody'); DATA.live.forEach(function (r) { tbody.appendChild(el('tr', null, el('td', { class: 'num', text: 'live' }), el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }), el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }), el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }), el('td', null, el('span', { class: 'badge', text: 'already trades' })))); }); return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. The top 24 by market cap are shown here; all ' + DATA.live_total + ' with a token record are accounted for in the data.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))), tbody))); }
  function excludedTable() { var tbody = el('tbody'); DATA.excluded.forEach(function (r) { tbody.appendChild(el('tr', null, el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') }))), el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }), el('td', null, el('span', { class: 'sub', text: r.reason })))); }); return el('div', { class: 'panel' }, el('div', { class: 'table-wrap' }, el('table', null, el('caption', { class: 'sub', text: 'Pre-token protocols set aside from the ranking, each with the reason. Together with the ranked board and the live-token set, every one of the 758 protocols in the snapshot is accounted for.' }), el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: 'Why excluded' }))), tbody))); }
  function modelPanel() { var m = FIT; return el('section', { class: 'panel model' }, el('h2', { text: 'How implied value is computed — fitted, not guessed' }), el('p', { class: 'sub', text: 'Every row is scored by one function fitted on the ' + m.trainN + ' live-token protocols in this snapshot. No protocol name is special-cased, and no row is hand-picked. It is a rough ranking tool, not a value estimate.' }), el('div', { class: 'formula' }, 'implied = exp(' + m.intercept + ' + ' + m.logTvl + ' x ln(tvl_usd))'), el('p', { class: 'sub', text: 'The score depends on TVL alone, so the board is ordered by TVL and the fitted line only gives it a scale. The 7-day TVL change and the category were tested held out and dropped: growth added nothing and the category multiplier made predictions worse. The range on every value is a ±1 log-RMSE prediction interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + '), not a price band. Launch odds are the chance of a launch in the next ' + DATA.hazard.horizonDays + ' days given no token yet, from a Weibull survival curve (λ ' + DATA.hazard.lambdaDays + ' days, k ' + DATA.hazard.k + ') with a category hazard multiplier — not the share of protocols that already have a token. Farm verdicts are scenarios at 1,000 and 10,000 farmers under a stated 1% cohort assumption.' }), el('p', { class: 'sub', text: 'Held out, walk-forward R² is ' + m.walkForwardR2 + ' on ' + m.walkForwardTestN + ' test protocols (bootstrap 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of ' + DATA.bootstrap.reps.toLocaleString('en-US') + ' resamples), and 5-fold log RMSE is ' + m.fiveFoldRmse + ' against ' + m.meanOnlyFiveFoldRmse + ' for predicting the mean. The log-TVL coefficient is solidly positive (95% CI [' + DATA.bootstrap.logTvl.lo + ', ' + DATA.bootstrap.logTvl.hi + ']); little else here is established.' })); }
  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });
  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0]; if (!row) return;
    state.selected = slug; writeHash(); dialog.textContent = '';
    var steps = farmSteps(row);
    var v = farmVerdictOf(row);
    dialog.appendChild(el('div', { class: 'detail-head' }, el('div', null, el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (isWatch(row) ? ' · watchlist' : ' · early') }), el('h2', { id: 'detail-title', text: row.name }), el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })), el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Implied value — fitted ranking score' }), el('div', { class: 'equation' }, el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })), el('div', null, el('span', { text: 'Seven-day growth (shown, not scored)' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })), el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })), el('div', null, el('span', { text: 'Log-TVL term (' + FIT.logTvl + ' x ln TVL)' }), el('b', { class: 'num', text: (FIT.logTvl * Math.log(Math.max(1, row.tvl_usd))).toFixed(2) })), el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) })), el('div', null, el('span', { text: '±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + ', ~68%)' }), el('b', { class: 'num', text: fmtUsd(row.implied_low_usd) + ' – ' + fmtUsd(row.implied_high_usd) })), el('div', null, el('span', { text: 'Launch odds (next ' + DATA.hazard.horizonDays + ' days, given no token yet)' }), el('b', { class: 'num', text: Math.round(row.launch_odds * 100) + '%' }))), el('p', { class: 'sub', text: 'Model ' + DATA.model_version + ': the same fitted function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row)) + (impliedOf(row) === row.implied_value_usd ? ', the same number board.json carries' : ', which differs from the board: the data would be stale.') + ', the interval as ' + fmtUsd(intervalOf(row)[0]) + ' – ' + fmtUsd(intervalOf(row)[1]) + ', and the launch odds as ' + Math.round(hazardOddsOf(row) * 100) + '% from the Weibull curve. This is a rough ranking score, not a value estimate and not investment advice.' }), el('p', { class: 'sub', text: 'Launch odds come from a Weibull survival curve fitted on the peers’ current ages (λ ' + DATA.hazard.lambdaDays + ' days, k ' + DATA.hazard.k + '), with a category hazard multiplier. No launch dates exist in the snapshot, so a launch age is only known to be at or before the current age; the snapshot holds only protocols that still had ≥ $5M TVL on ' + DATA.as_of + '. The fitted hazard falls with age — going years without a token makes a launch in the next year less likely, not more.' }), el('p', { class: 'sub', text: 'Held out, this score has little demonstrated skill beyond TVL itself: walk-forward R² ' + FIT.walkForwardR2 + ' on ' + FIT.walkForwardTestN + ' test protocols (bootstrap 95% CI [' + DATA.bootstrap.walkForwardR2.lo + ', ' + DATA.bootstrap.walkForwardR2.hi + '], above zero in ' + Math.round(DATA.bootstrap.walkForwardR2.shareAboveZero * 100) + '% of resamples), 5-fold log RMSE ' + FIT.fiveFoldRmse + ' against ' + FIT.meanOnlyFiveFoldRmse + ' for predicting the mean.' })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm verdict — scenarios' }), el('div', null, el('span', { class: 'verdict ' + row.verdict, text: row.verdict.toUpperCase() + ' @ 1,000 farmers — $' + row.net_per_hour.toFixed(2) + ' / hour' }), el('span', { class: 'verdict ' + row.verdict_10000, text: row.verdict_10000.toUpperCase() + ' @ 10,000 farmers — $' + row.net_per_hour_10000.toFixed(2) + ' / hour' })), el('div', { class: 'equation' }, el('div', null, el('span', { text: 'Expected airdrop per farmer @ 1,000' }), el('b', { class: 'num', text: '$' + v.expected.toFixed(2) })), el('div', null, el('span', { text: 'Expected airdrop per farmer @ 10,000' }), el('b', { class: 'num', text: '$' + v.expected10000.toFixed(2) })), el('div', null, el('span', { text: 'Gas for the plan' }), el('b', { class: 'num', text: '$' + v.gas })), el('div', null, el('span', { text: 'Hours for the plan' }), el('b', { class: 'num', text: String(v.hours) })), el('div', null, el('span', { text: 'Net per hour @ 1,000' }), el('b', { class: 'num', text: '$' + v.net.toFixed(2) })), el('div', null, el('span', { text: 'Net per hour @ 10,000' }), el('b', { class: 'num', text: '$' + v.net10000.toFixed(2) })), el('div', null, el('span', { text: 'Breakeven farmers ($10/h bar)' }), el('b', { class: 'num', text: v.breakeven.toLocaleString('en-US') })), el('div', null, el('span', { text: 'Breakeven farmers ($0/h)' }), el('b', { class: 'num', text: v.breakevenZero.toLocaleString('en-US') }))), el('p', { class: 'sub', text: 'Assumes the early-farmer cohort gets 1% of launch value, split among 1,000 farmers in the base case and 10,000 in the harsher scenario. Farm above $10/h, watch from $0, skip below $0, in each scenario separately. A verdict is a scenario under that assumption, not a return.' })));
    dialog.appendChild(el('section', { class: 'detail-section' }, el('h3', { text: 'Farm plan' }), el('ol', { class: 'steps' }, steps.map(function (s) { var at = s.indexOf(' Cost: '); var action = at >= 0 ? s.slice(0, at) : s; var tail = at >= 0 ? s.slice(at + 1) : ''; return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail })); })), el('p', { class: 'sub', text: 'The plan above is generated from the snapshot figures for this protocol; it is a starting checklist, not a guarantee of an airdrop.' }), el('button', { class: 'button', type: 'button', text: 'Copy farm plan', onclick: function () { copyFarmPlan(row.slug); } })));
    if (typeof dialog.showModal === 'function') { if (!dialog.open) dialog.showModal(); } else dialog.setAttribute('open', '');
  }
  function csvCell(value) {
    if (value === null || value === undefined) return '';
    var text = String(value);
    if (text.indexOf(',') >= 0 || text.indexOf('"') >= 0 || text.indexOf('\n') >= 0) return '"' + text.replace(/"/g, '""') + '"';
    return text;
  }
  function csvOf(list) {
    var header = ['rank', 'slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'age_days', 'implied_value_usd', 'implied_low_usd', 'implied_high_usd', 'launch_odds', 'net_per_hour', 'net_per_hour_10000', 'verdict', 'verdict_10000', 'breakeven_farmers', 'scope'].join(',');
    var lines = list.map(function (r) {
      return [r.rank, r.slug, r.name, r.category || '', (r.chains || []).join(';'), r.tvl_usd, r.change_7d === null ? '' : r.change_7d, r.age_days === null ? '' : r.age_days, r.implied_value_usd, r.implied_low_usd, r.implied_high_usd, r.launch_odds, r.net_per_hour, r.net_per_hour_10000, r.verdict, r.verdict_10000, r.breakeven_farmers, isWatch(r) ? 'watchlist' : 'early'].map(csvCell).join(',');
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
    var text = row.name + ' farm plan (' + DATA.model_version + ')\n' + farmSteps(row).map(function (s, i) { return (i + 1) + '. ' + s; }).join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text);
  }
  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header()); shell.appendChild(framing()); shell.appendChild(lede()); shell.appendChild(kpis()); shell.appendChild(integrity());
    if (state.tab === 'ranked') shell.appendChild(spotlight());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'ranked' ? boardTable() : state.tab === 'live' ? liveTable() : excludedTable());
    if (state.tab === 'ranked') shell.appendChild(modelPanel());
    shell.appendChild(el('p', { class: 'foot', text: 'Snapshot ' + DATA.as_of + ' · Source: DefiLlama protocol index · A rough ranking tool, not a value estimate and not investment advice. Implied values carry a ±1 log-RMSE interval (×/÷ ' + DATA.intervalFactor.toFixed(2) + '). Farm verdicts are scenarios at 1,000 and 10,000 farmers under a stated 1% cohort assumption.' }));
    app.appendChild(shell); app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }
  readHash(); render();
  window.addEventListener('keydown', function (e) { if (e.key === 'Escape' && dialog.open) dialog.close(); });
})();
