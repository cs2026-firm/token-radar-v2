// Token Radar fit-and-evaluation script (radar-3).
//
// Reproduces, from the frozen snapshot alone, every fitted number the
// entry embeds in lib/model.ts: the OLS coefficients, the category
// median mcap/TVL ratios, the in-sample R^2, the walk-forward held-out
// R^2 / log RMSE, the 5-fold log RMSE, the drop-one table, the radar-2
// baseline on the same splits, and the Weibull launch-time fit used
// for the survival odds. If a number here disagrees with lib/model.ts,
// lib/model.ts is wrong — this script is the source of truth.
//
// Usage:
//   node scripts/fit-eval.mjs --input <snapshot.json>
// The input defaults to the first of these that exists: ./snapshot.json,
// /input/snapshot.json, ../../token-radar-01/kit/input/snapshot.json
// (the competition kit's frozen snapshot, relative to this repo).
// Node 22, standard library only, no network. Deterministic: the
// 5-fold shuffle uses a fixed seed, the Weibull fit a fixed start.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function arg(name, fallback) {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1];
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

// --- drift check: compare the embedded constants in lib/model.ts with a
// fresh fit. Every constant in model.ts is rounded to 3-4 decimals, so a
// match means "equal within rounding" (tolerance 5.1e-4 on 3-decimal values).
//   node scripts/fit-eval.mjs --input snapshot.json --check
//   node scripts/fit-eval.mjs --check-from out.json   (out.json = a saved --json run; no snapshot needed)
// Exit 0 when everything matches, 1 on any mismatch.
async function compareToModel(o) {
  const m = await import(pathToFileURL(join(here, '..', 'lib', 'model.ts')).href);
  const TOL = 5.1e-4;
  const bad = [];
  let checked = 0;
  const num = (label, modelValue, fresh, tol = TOL) => {
    checked++;
    if (typeof modelValue !== 'number' || typeof fresh !== 'number' || !Number.isFinite(fresh) || Math.abs(modelValue - fresh) > tol) {
      bad.push(`${label}: model.ts ${modelValue} vs script ${fresh}`);
    }
  };
  const map = (label, modelMap, freshMap) => {
    const mk = Object.keys(modelMap), fk = Object.keys(freshMap);
    const onlyModel = mk.filter((k) => !(k in freshMap)), onlyFresh = fk.filter((k) => !(k in modelMap));
    checked++;
    if (onlyModel.length || onlyFresh.length) bad.push(`${label}: key sets differ (model.ts only: ${onlyModel.join(', ') || '-'}; script only: ${onlyFresh.join(', ') || '-'})`);
    for (const k of mk) if (k in freshMap) num(`${label}[${k}]`, modelMap[k], freshMap[k]);
  };
  const f = o.model, h = o.hazard;
  if (!f) { bad.push('the fit output has no "model" block (saved by an older version of this script?): regenerate it'); return { bad, checked: 1 }; }
  num('FIT.intercept', m.FIT.intercept, f.intercept);
  num('FIT.logTvl', m.FIT.logTvl, f.logTvl);
  num('FIT.trainN', m.FIT.trainN, f.trainN, 0);
  num('FIT.inSampleR2', m.FIT.inSampleR2, f.inSampleR2);
  num('FIT.inSampleRmse', m.FIT.inSampleRmse, f.inSampleRmse);
  num('FIT.walkForwardR2', m.FIT.walkForwardR2, f.walkForwardR2);
  num('FIT.walkForwardRmse', m.FIT.walkForwardRmse, f.walkForwardRmse);
  num('FIT.walkForwardTrainN', m.FIT.walkForwardTrainN, f.walkForwardTrainN, 0);
  num('FIT.walkForwardTestN', m.FIT.walkForwardTestN, f.walkForwardTestN, 0);
  num('FIT.fiveFoldRmse', m.FIT.fiveFoldRmse, f.fiveFoldRmse);
  num('FIT.meanOnlyWalkForwardR2', m.FIT.meanOnlyWalkForwardR2, f.meanOnlyWalkForwardR2);
  num('FIT.meanOnlyWalkForwardRmse', m.FIT.meanOnlyWalkForwardRmse, f.meanOnlyWalkForwardRmse);
  num('FIT.meanOnlyFiveFoldRmse', m.FIT.meanOnlyFiveFoldRmse, f.meanOnlyFiveFoldRmse);
  num('FIT.baselineWalkForwardR2', m.FIT.baselineWalkForwardR2, f.baselineWalkForwardR2);
  num('FIT.baselineWalkForwardRmse', m.FIT.baselineWalkForwardRmse, f.baselineWalkForwardRmse);
  num('FIT.baselineFiveFoldRmse', m.FIT.baselineFiveFoldRmse, f.baselineFiveFoldRmse);
  checked++;
  if (m.ABLATION.length !== o.ablation.length) bad.push(`ABLATION: ${m.ABLATION.length} rows in model.ts vs ${o.ablation.length} from the script`);
  m.ABLATION.forEach((row, i) => {
    const fresh = o.ablation[i];
    if (!fresh || fresh.name !== row.name) { bad.push(`ABLATION[${i}]: name "${row.name}" vs "${fresh?.name}"`); return; }
    num(`ABLATION[${row.name}].walkForwardR2`, row.walkForwardR2, fresh.walkForwardR2);
    num(`ABLATION[${row.name}].walkForwardRmse`, row.walkForwardRmse, fresh.walkForwardRmse);
    num(`ABLATION[${row.name}].fiveFoldRmse`, row.fiveFoldRmse, fresh.fiveFoldRmse);
  });
  num('BOOTSTRAP.reps', m.BOOTSTRAP.reps, o.bootstrap.reps, 0);
  num('BOOTSTRAP.seed', m.BOOTSTRAP.seed, o.bootstrap.seed, 0);
  for (const [k, field] of [['walkForwardR2', 'shareAboveZero'], ['logTvl', 'shareAboveZero']]) {
    num(`BOOTSTRAP.${k}.lo`, m.BOOTSTRAP[k].lo, o.bootstrap[k].lo);
    num(`BOOTSTRAP.${k}.hi`, m.BOOTSTRAP[k].hi, o.bootstrap[k].hi);
    num(`BOOTSTRAP.${k}.${field}`, m.BOOTSTRAP[k][field], o.bootstrap[k][field]);
  }
  num('HAZARD.lambdaDays', m.HAZARD.lambdaDays, h.weibullLambda, 0.051);
  num('HAZARD.k', m.HAZARD.k, h.weibullK, 5.1e-5);
  num('HAZARD.logLikelihood', m.HAZARD.logLikelihood, h.weibullLogLikelihood, 0.051);
  num('HAZARD.knownAgeN', m.HAZARD.knownAgeN, h.knownAgeN, 0);
  num('HAZARD.unknownAgeOdds', m.HAZARD.unknownAgeOdds, h.unknownAgeOdds);
  map('HAZARD_KAPPA', m.HAZARD_KAPPA, h.kappa);
  num('INTERVAL_FACTOR', m.INTERVAL_FACTOR, f.intervalFactor, 5e-3);
  return { bad, checked };
}
function reportCheck({ bad, checked }, source) {
  if (bad.length === 0) {
    process.stdout.write(`fit-eval --check: OK, ${checked} comparisons, lib/model.ts matches ${source}\n`);
    return 0;
  }
  process.stdout.write(`fit-eval --check: FAILED, ${bad.length} of ${checked} comparisons differ from ${source}\n${bad.map((b) => `  ${b}`).join('\n')}\n`);
  return 1;
}
if (arg('check-from', '') !== '') {
  const saved = JSON.parse(readFileSync(resolve(arg('check-from', '')), 'utf8'));
  process.exit(reportCheck(await compareToModel(saved), resolve(arg('check-from', ''))));
}

const candidates = [
  arg('input', ''),
  './snapshot.json',
  '/input/snapshot.json',
  join(here, '..', '..', '..', 'token-radar-01', 'kit', 'input', 'snapshot.json'),
].filter(Boolean);
const inputFile = candidates.find((c) => existsSync(resolve(c)));
if (!inputFile) {
  process.stderr.write('fit-eval: no snapshot found; pass --input <snapshot.json>\n');
  process.exit(2);
}
const snapshot = JSON.parse(readFileSync(resolve(inputFile), 'utf8'));
const DAY_MS = 86_400_000;
const asOf = new Date(`${snapshot.as_of}T00:00:00Z`);

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length;
  return m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
};
const ageDays = (p) => {
  if (!p.listed_at) return null;
  return Math.max(0, Math.floor((asOf - new Date(`${p.listed_at}T00:00:00Z`)) / DAY_MS));
};
const isLive = (p) => !(p.mcap_usd === null && p.gecko_id === null && p.symbol === null);

// --- ordinary least squares (normal equations, Gaussian elimination) ---
function ols(X, y) {
  const n = X.length, k = X[0].length;
  const A = Array.from({ length: k }, () => Array(k).fill(0));
  const b = Array(k).fill(0);
  for (let i = 0; i < n; i++) {
    for (let a = 0; a < k; a++) {
      b[a] += X[i][a] * y[i];
      for (let c = 0; c < k; c++) A[a][c] += X[i][a] * X[i][c];
    }
  }
  for (let c = 0; c < k; c++) {
    let p = c;
    for (let r = c + 1; r < k; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < k; r++) {
      const f = A[r][c] / A[c][c];
      for (let cc = c; cc < k; cc++) A[r][cc] -= f * A[c][cc];
      b[r] -= f * b[c];
    }
  }
  const beta = Array(k).fill(0);
  for (let c = k - 1; c >= 0; c--) {
    let t = b[c];
    for (let cc = c + 1; cc < k; cc++) t -= A[c][cc] * beta[cc];
    beta[c] = t / A[c][c];
  }
  return beta;
}
function r2Rmse(actual, pred) {
  const n = actual.length;
  const mean = actual.reduce((a, b) => a + b, 0) / n;
  let ssTot = 0, ssRes = 0;
  for (let i = 0; i < n; i++) {
    ssTot += (actual[i] - mean) ** 2;
    ssRes += (actual[i] - pred[i]) ** 2;
  }
  return { r2: 1 - ssRes / ssTot, rmse: Math.sqrt(ssRes / n) };
}

// --- training set: live-token protocols with a positive market cap and TVL ---
const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
const byCat = {};
for (const p of live) (byCat[p.category ?? '(null)'] ??= []).push(p.mcap_usd / p.tvl_usd);
const overallMedian = median(live.map((p) => p.mcap_usd / p.tvl_usd));
const catMedian = {};
for (const [c, arr] of Object.entries(byCat)) if (arr.length >= 3) catMedian[c] = median(arr);
const catMultOf = (p) => {
  const m = catMedian[p.category];
  const ratio = m === undefined ? overallMedian : m;
  return clamp(ratio / overallMedian, 0.20, 4.00);
};
// Growth enters the fit unclamped (change_7d / 100, null -> 0); the clamp
// in lib/model.ts applies only when the fitted model scores a protocol.
const growthOf = (p) => (p.change_7d === null ? 0 : p.change_7d) / 100;
const y = live.map((p) => Math.log(p.mcap_usd));
const yOff = live.map((p, i) => y[i] - Math.log(catMultOf(p)));

function fitRows(idxs, cols) {
  const X = idxs.map((i) => {
    const p = live[i];
    const all = [1, Math.log(p.tvl_usd), growthOf(p), ageDays(p) ?? 365, p.chains.length, PRODUCTIVE.has(p.category) ? 1 : 0];
    return cols.map((c) => all[c]);
  });
  return ols(X, idxs.map((i) => yOff[i]));
}
function predictRows(beta, idxs, cols) {
  return idxs.map((i) => {
    const p = live[i];
    const all = [1, Math.log(p.tvl_usd), growthOf(p), ageDays(p) ?? 365, p.chains.length, PRODUCTIVE.has(p.category) ? 1 : 0];
    let v = Math.log(catMultOf(p));
    cols.forEach((c, j) => { v += beta[j] * all[c]; });
    return v;
  });
}
const PRODUCTIVE = new Set(['Lending', 'Dexs', 'Yield', 'Perpetuals', 'Derivatives', 'Curator', 'Allocator', 'Leveraged Farming']);
const allIdx = live.map((_, i) => i);

// --- the fitted model ---
const beta = fitRows(allIdx, [0, 1, 2]);
const inSample = r2Rmse(y, predictRows(beta, allIdx, [0, 1, 2]));

// --- drop-one: the full candidate model and each term removed ---
// R^2 is on log(market cap), the same basis as the in-sample R^2 above.
const fullBeta = fitRows(allIdx, [0, 1, 2, 3, 4, 5]);
const fullR2 = r2Rmse(y, predictRows(fullBeta, allIdx, [0, 1, 2, 3, 4, 5])).r2;
const dropOne = {};
for (const [name, drop] of [['logTvl', 1], ['growth', 2], ['age', 3], ['chains', 4], ['productive', 5]]) {
  const cols = [0, 1, 2, 3, 4, 5].filter((c) => c !== drop);
  const b = fitRows(allIdx, cols);
  dropOne[name] = r2Rmse(y, predictRows(b, allIdx, cols)).r2 - fullR2;
}

// --- walk-forward: train on protocols listed before 2024-02-18, test after ---
// Protocols with no listed_at are in neither half. Coefficients are refit
// on the train half; the category medians come from the full 128.
const cutoff = new Date('2024-02-18T00:00:00Z');
const trainIdx = allIdx.filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) < cutoff);
const testIdx = allIdx.filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) >= cutoff);
const wfBeta = fitRows(trainIdx, [0, 1, 2]);
const walkForward = r2Rmse(testIdx.map((i) => y[i]), predictRows(wfBeta, testIdx, [0, 1, 2]));

// --- 5-fold: fixed-seed shuffle (mulberry32, seed 0), fold = position mod 5 ---
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = allIdx.slice();
{
  const rnd = mulberry32(0);
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
}
let foldSse = 0, foldN = 0;
for (let f = 0; f < 5; f++) {
  const te = shuffled.filter((_, j) => j % 5 === f);
  const tr = shuffled.filter((_, j) => j % 5 !== f);
  const b = fitRows(tr, [0, 1, 2]);
  const ev = r2Rmse(te.map((i) => y[i]), predictRows(b, te, [0, 1, 2]));
  foldSse += ev.rmse ** 2 * te.length;
  foldN += te.length;
}
const fiveFoldRmse = Math.sqrt(foldSse / foldN);

// --- radar-2 baseline on the same splits (the hand-tuned formula it replaces) ---
function radar2Implied(p) {
  const growth = clamp(p.change_7d ?? 0, -40, 150);
  const growthMult = 1 + (growth / 100) * 0.70;
  const age = ageDays(p) ?? 365;
  const maturityMult = 0.55 + (Math.min(age, 1460) / 1460) * 0.45;
  const chainMult = 1 + Math.min((p.chains.length || 1) - 1, 4) * 0.025;
  const c = (p.category ?? '').toLowerCase();
  const catMult = ['lend', 'dex', 'yield', 'perpetual', 'derivative', 'curator', 'allocator', 'leveraged farm'].some((k) => c.includes(k)) ? 1.05 : 1.00;
  return Math.max(1, Math.round(p.tvl_usd * 0.30 * growthMult * maturityMult * chainMult * catMult));
}
const baselineWalkForward = r2Rmse(testIdx.map((i) => y[i]), testIdx.map((i) => Math.log(radar2Implied(live[i]))));
let baseSse = 0, baseN = 0;
for (let f = 0; f < 5; f++) {
  const te = shuffled.filter((_, j) => j % 5 === f);
  const ev = r2Rmse(te.map((i) => y[i]), te.map((i) => Math.log(radar2Implied(live[i]))));
  baseSse += ev.rmse ** 2 * te.length;
  baseN += te.length;
}
const baselineFiveFoldRmse = Math.sqrt(baseSse / baseN);

// --- leak-free held-out evaluation ---
// The walk-forward and 5-fold figures above take the category medians
// (and so each protocol's category offset) from all 128 protocols,
// including the held-out ones, so they are slightly optimistic. The
// strict versions below compute the medians from the training rows only.
// They are reported next to the legacy figures, not instead of them:
// the legacy numbers are what lib/model.ts embeds.
// opts switches terms off for the ablation table: cat = category offset,
// growth = 7-day growth term, tvl = log-TVL term. The default is the full
// shipped model. With growth or tvl off, b keeps three slots (the dropped
// slot is 0) so b[1] and b[2] keep their meaning.
function strictFit(trIdx, opts = {}) {
  const useCat = opts.cat !== false, useGrowth = opts.growth !== false, useTvl = opts.tvl !== false;
  const cats = {};
  for (const i of trIdx) (cats[live[i].category ?? '(null)'] ??= []).push(live[i].mcap_usd / live[i].tvl_usd);
  const base = median(trIdx.map((i) => live[i].mcap_usd / live[i].tvl_usd));
  const med = {};
  for (const [c, a] of Object.entries(cats)) if (a.length >= 3) med[c] = median(a);
  const mult = (p) => (useCat ? clamp((med[p.category] ?? base) / base, 0.20, 4.00) : 1);
  const cols = [0, ...(useTvl ? [1] : []), ...(useGrowth ? [2] : [])];
  const row = (p) => [1, Math.log(p.tvl_usd), growthOf(p)];
  const small = ols(trIdx.map((i) => cols.map((c) => row(live[i])[c])), trIdx.map((i) => y[i] - Math.log(mult(live[i]))));
  const b = [0, 0, 0];
  cols.forEach((c, j) => { b[c] = small[j]; });
  const predict = (i) => { const p = live[i]; const r = row(p); return Math.log(mult(p)) + b[0] * r[0] + b[1] * r[1] + b[2] * r[2]; };
  return { b, predict };
}
function strictEval(trIdx, teIdx, opts = {}) {
  const fit = strictFit(trIdx, opts);
  const actual = teIdx.map((i) => y[i]);
  const pred = teIdx.map((i) => fit.predict(i));
  return { actual, pred, ...r2Rmse(actual, pred) };
}
const strictWalkForward = strictEval(trainIdx, testIdx);
let strictSse = 0, strictN = 0;
for (let f = 0; f < 5; f++) {
  const te = shuffled.filter((_, j) => j % 5 === f);
  const tr = shuffled.filter((_, j) => j % 5 !== f);
  const ev = strictEval(tr, te);
  strictSse += ev.rmse ** 2 * te.length;
  strictN += te.length;
}
const strictFiveFoldRmse = Math.sqrt(strictSse / strictN);

// Strict ablation: which terms earn their place out of sample? Same split,
// same seeds, medians from the training rows only. "mean only" predicts the
// training mean of log(mcap) for every test row (R^2 <= 0 by construction
// on the test mean, so it is the no-skill floor, not a competitor).
const ABLATIONS = [
  ['mean only (no skill)', { cat: false, growth: false, tvl: false }],
  ['log TVL only', { cat: false, growth: false }],
  ['log TVL + category', { growth: false }],
  ['log TVL + growth', { cat: false }],
  ['full: log TVL + category + growth', {}],
];
const ablation = ABLATIONS.map(([name, opts]) => {
  const wf = strictEval(trainIdx, testIdx, opts);
  let sse = 0, n = 0;
  for (let f = 0; f < 5; f++) {
    const te = shuffled.filter((_, j) => j % 5 === f);
    const tr = shuffled.filter((_, j) => j % 5 !== f);
    const ev = strictEval(tr, te, opts);
    sse += ev.rmse ** 2 * te.length;
    n += te.length;
  }
  return { name, walkForwardR2: wf.r2, walkForwardRmse: wf.rmse, fiveFoldRmse: Math.sqrt(sse / n) };
});

// --- bootstrap: how much evidence is there, really? (fixed seed 1, 2000 reps) ---
// Run for the shipped model (TVL only) and, for the record, for the full
// radar-3 model it replaced, whose growth coefficient is the reason the
// growth term was dropped.
const BOOT = 2000;
const FINAL = { cat: false, growth: false };
const quantile = (sorted, q) => {
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
const ci = (arr) => { const s2 = [...arr].sort((a, b) => a - b); return { lo: quantile(s2, 0.025), hi: quantile(s2, 0.975) }; };
const share = (arr, test) => arr.filter(test).length / arr.length;
function bootstrapFor(opts) {
  const brnd = mulberry32(1);
  const pick = (n) => Math.floor(brnd() * n);
  const wf = strictEval(trainIdx, testIdx, opts);
  // (a) resample the walk-forward test rows: the spread of the held-out R^2
  const wfR2 = [];
  for (let r = 0; r < BOOT; r++) {
    const idx = testIdx.map(() => pick(testIdx.length));
    const ev = r2Rmse(idx.map((j) => wf.actual[j]), idx.map((j) => wf.pred[j]));
    if (Number.isFinite(ev.r2)) wfR2.push(ev.r2);
  }
  // (b) resample all 128 protocols and refit: the spread of each coefficient
  const bLogTvl = [], bGrowth = [];
  for (let r = 0; r < BOOT; r++) {
    const idx = allIdx.map(() => allIdx[pick(allIdx.length)]);
    let b;
    try { b = strictFit(idx, opts).b; } catch { continue; }
    if (b.every(Number.isFinite)) { bLogTvl.push(b[1]); bGrowth.push(b[2]); }
  }
  return {
    reps: BOOT,
    seed: 1,
    walkForwardR2: { ...ci(wfR2), shareAboveZero: share(wfR2, (v) => v > 0) },
    logTvl: { ...ci(bLogTvl), shareAboveZero: share(bLogTvl, (v) => v > 0) },
    growth: { ...ci(bGrowth), shareBelowZero: share(bGrowth, (v) => v < 0) },
  };
}
const bootstrap = bootstrapFor(FINAL);
const bootstrapFull = bootstrapFor({});

// --- Weibull launch-time fit (current-status data) ---
// For each protocol with a known listing date we observe its age A and
// whether it has a token: launched means its (unobserved) launch age
// T <= A. The Weibull survival curve F(t) = 1 - exp(-(t/lambda)^k) is
// fitted by maximum likelihood on those 645 protocols.
const known = snapshot.protocols
  .map((p) => ({ age: ageDays(p), live: isLive(p), category: p.category }))
  .filter((r) => r.age !== null);
function weibullLl(lam, k) {
  let t = 0;
  for (const r of known) {
    const f = clamp(1 - Math.exp(-((Math.max(r.age, 0.5) / lam) ** k)), 1e-9, 0.999999);
    t += r.live ? Math.log(f) : Math.log(1 - f);
  }
  return t;
}
function nelderMead(f, x0) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += 0.1; pts.push(p); }
  let vals = pts.map((p) => f(p));
  for (let it = 0; it < 300; it++) {
    const order = pts.map((_, i) => i).sort((a, b) => vals[b] - vals[a]);
    pts = order.map((i) => pts[i]);
    vals = order.map((i) => vals[i]);
    const cent = Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) cent[j] += pts[i][j] / n;
    const xr = cent.map((c, j) => c + (c - pts[n][j]));
    const fr = f(xr);
    if (fr > vals[0]) {
      const xe = cent.map((c, j) => c + 2 * (c - pts[n][j]));
      const fe = f(xe);
      if (fe > fr) { pts[n] = xe; vals[n] = fe; } else { pts[n] = xr; vals[n] = fr; }
    } else if (fr > vals[n - 1]) { pts[n] = xr; vals[n] = fr; }
    else {
      const xc = cent.map((c, j) => c + 0.5 * (pts[n][j] - c));
      const fc = f(xc);
      if (fc > vals[n]) { pts[n] = xc; vals[n] = fc; }
      else {
        for (let i = 1; i <= n; i++) { pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j])); vals[i] = f(pts[i]); }
      }
    }
    if (Math.abs(vals[0] - vals[n]) < 1e-10) break;
  }
  return { x: pts[0], v: vals[0] };
}
const wb = nelderMead(([ll, lk]) => weibullLl(Math.exp(ll), Math.exp(lk)), [Math.log(1100), Math.log(0.54)]);
const weibullLambda = Math.exp(wb.x[0]);
const weibullK = Math.exp(wb.x[1]);
// For comparison: a logistic curve in log age, fitted by IRLS on the same
// current-status data. The Weibull wins on log-likelihood, so it is the
// one the entry uses; the logistic is reported, not hidden.
function sigmoid(z) { return 1 / (1 + Math.exp(-z)); }
let lg0 = -4, lg1 = 0.6;
for (let it = 0; it < 60; it++) {
  let g0 = 0, g1 = 0, h00 = 0, h01 = 0, h11 = 0;
  for (const r of known) {
    const x = Math.log(r.age + 1);
    const p = sigmoid(lg0 + lg1 * x);
    const w = p * (1 - p);
    const d = (r.live ? 1 : 0) - p;
    g0 += d; g1 += d * x; h00 += w; h01 += w * x; h11 += w * x * x;
  }
  const det = h00 * h11 - h01 * h01;
  const db0 = (h11 * g0 - h01 * g1) / det;
  const db1 = (h00 * g1 - h01 * g0) / det;
  lg0 += db0; lg1 += db1;
  if (Math.abs(db0) < 1e-10 && Math.abs(db1) < 1e-10) break;
}
let logisticLl = 0;
for (const r of known) {
  const f = clamp(sigmoid(lg0 + lg1 * Math.log(r.age + 1)), 1e-9, 0.999999);
  logisticLl += r.live ? Math.log(f) : Math.log(1 - f);
}
const weibullF = (t) => 1 - Math.exp(-((Math.max(t, 0.5) / weibullLambda) ** weibullK));
const weibullS = (t) => Math.exp(-((Math.max(t, 0.5) / weibullLambda) ** weibullK));
// Category hazard multiplier: the category's token rate among known-age
// protocols divided by the overall rate, categories with >= 20 known-age
// protocols, clamped to [0.25, 2.00]; smaller categories get 1.00.
const overallRate = known.filter((r) => r.live).length / known.length;
const byCatKnown = {};
for (const r of known) (byCatKnown[r.category ?? '(null)'] ??= { n: 0, live: 0 }).n++ , (byCatKnown[r.category ?? '(null)'].live += r.live ? 1 : 0);
const kappa = {};
for (const [c, v] of Object.entries(byCatKnown)) {
  if (v.n >= 20) kappa[c] = clamp((v.live / v.n) / overallRate, 0.25, 2.00);
}
const hazardOdds = (age, category) => {
  const kap = kappa[category] ?? 1;
  return 1 - (weibullS(age + 365) / weibullS(age)) ** kap;
};
// Protocols with no listing date get the mean 1-year forward odds over
// the known-age pre-token protocols.
const preKnown = snapshot.protocols.filter((p) => !isLive(p) && p.listed_at);
const unknownAgeOdds = preKnown.reduce((s, p) => s + hazardOdds(ageDays(p), p.category), 0) / preKnown.length;

// --- the shipped model (radar-4): log(mcap) = a + b * log(tvl), nothing else ---
const finalFit = strictFit(allIdx, FINAL);
const finalInSample = r2Rmse(y, allIdx.map((i) => finalFit.predict(i)));
const ablTvl = ablation.find((a) => a.name === 'log TVL only');
const ablMean = ablation.find((a) => a.name === 'mean only (no skill)');
const modelOut = {
  intercept: finalFit.b[0],
  logTvl: finalFit.b[1],
  trainN: live.length,
  inSampleR2: finalInSample.r2,
  inSampleRmse: finalInSample.rmse,
  walkForwardR2: ablTvl.walkForwardR2,
  walkForwardRmse: ablTvl.walkForwardRmse,
  walkForwardTrainN: trainIdx.length,
  walkForwardTestN: testIdx.length,
  fiveFoldRmse: ablTvl.fiveFoldRmse,
  meanOnlyWalkForwardR2: ablMean.walkForwardR2,
  meanOnlyWalkForwardRmse: ablMean.walkForwardRmse,
  meanOnlyFiveFoldRmse: ablMean.fiveFoldRmse,
  baselineWalkForwardR2: baselineWalkForward.r2,
  baselineWalkForwardRmse: baselineWalkForward.rmse,
  baselineFiveFoldRmse: baselineFiveFoldRmse,
  intervalFactor: Math.exp(ablTvl.walkForwardRmse),
};

const out = {
  input: resolve(inputFile),
  as_of: snapshot.as_of,
  model: modelOut,
  radar3Full: {
    trainN: live.length,
    intercept: beta[0],
    logTvl: beta[1],
    growth: beta[2],
    overallMedianRatio: overallMedian,
    categoryMedianRatio: catMedian,
    inSampleR2: inSample.r2,
    inSampleRmse: inSample.rmse,
    walkForwardR2: walkForward.r2,
    walkForwardRmse: walkForward.rmse,
    walkForwardTrainN: trainIdx.length,
    walkForwardTestN: testIdx.length,
    fiveFoldRmse,
    dropOneFullR2: fullR2,
    dropOne,
    baselineWalkForwardR2: baselineWalkForward.r2,
    baselineWalkForwardRmse: baselineWalkForward.rmse,
    baselineFiveFoldRmse,
  },
  hazard: {
    knownAgeN: known.length,
    overallLiveRate: overallRate,
    weibullLambda,
    weibullK,
    weibullLogLikelihood: wb.v,
    logisticLogLikelihood: logisticLl,
    weibullF365: weibullF(365),
    kappa,
    unknownAgeOdds,
    intervalFactor: Math.exp(walkForward.rmse),
  },
  strictFull: {
    walkForwardR2: strictWalkForward.r2,
    walkForwardRmse: strictWalkForward.rmse,
    fiveFoldRmse: strictFiveFoldRmse,
  },
  ablation,
  bootstrap: { reps: bootstrap.reps, seed: bootstrap.seed, walkForwardR2: bootstrap.walkForwardR2, logTvl: bootstrap.logTvl },
  bootstrapFull,
};

if (process.argv.includes('--check')) {
  process.exit(reportCheck(await compareToModel(out), resolve(inputFile)));
}
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
  process.exit(0);
}
const r3 = (v) => Math.round(v * 1000) / 1000;
process.stdout.write(
  `fit-eval: ${inputFile} (as of ${snapshot.as_of}, ${snapshot.protocols.length} protocols)\n` +
  `\n== shipped model (radar-4): log(mcap) = a + b * log(tvl), nothing else ==\n` +
  `model: n=${live.length} live protocols with a positive market cap and TVL\n` +
  `model: log(mcap) = ${r3(modelOut.intercept)} + ${r3(modelOut.logTvl)} * log(tvl)\n` +
  `model: in-sample R^2 ${r3(modelOut.inSampleR2)} (log RMSE ${r3(modelOut.inSampleRmse)})\n` +
  `model: walk-forward R^2 ${r3(modelOut.walkForwardR2)} (log RMSE ${r3(modelOut.walkForwardRmse)}), train ${trainIdx.length} / test ${testIdx.length}; no-skill mean-only R^2 ${r3(modelOut.meanOnlyWalkForwardR2)} (log RMSE ${r3(modelOut.meanOnlyWalkForwardRmse)})\n` +
  `model: 5-fold log RMSE ${r3(modelOut.fiveFoldRmse)} (seeded shuffle, seed 0); no-skill mean-only ${r3(modelOut.meanOnlyFiveFoldRmse)}\n` +
  `model: radar-2 hand-tuned baseline walk-forward R^2 ${r3(baselineWalkForward.r2)} (log RMSE ${r3(baselineWalkForward.rmse)}), 5-fold log RMSE ${r3(baselineFiveFoldRmse)}\n` +
  `model: interval +-1 log-RMSE factor exp(${r3(modelOut.walkForwardRmse)}) = ${r3(modelOut.intervalFactor)} either way\n` +
  `bootstrap (${BOOT} reps, seed 1): walk-forward R^2 95% CI [${r3(bootstrap.walkForwardR2.lo)}, ${r3(bootstrap.walkForwardR2.hi)}], above zero in ${r3(bootstrap.walkForwardR2.shareAboveZero)} of reps (test n=${testIdx.length})\n` +
  `bootstrap: log TVL coefficient 95% CI [${r3(bootstrap.logTvl.lo)}, ${r3(bootstrap.logTvl.hi)}], above zero in ${r3(bootstrap.logTvl.shareAboveZero)} of reps\n` +
  `\n== strict ablation (medians from the training rows only): walk-forward R^2 / walk-forward log RMSE / 5-fold log RMSE ==\n` +
  ablation.map((a) => `  ${a.name.padEnd(36)} ${r3(a.walkForwardR2).toFixed(3).padStart(7)} / ${r3(a.walkForwardRmse).toFixed(3)} / ${r3(a.fiveFoldRmse).toFixed(3)}\n`).join('') +
  `\n== launch odds (Weibull survival) ==\n` +
  `hazard: Weibull lambda ${r3(weibullLambda)} days, k ${r3(weibullK)}, log-likelihood ${wb.v.toFixed(1)} on ${known.length} known-age protocols (logistic-in-log-age comparison: ${logisticLl.toFixed(1)})\n` +
  `hazard: 1-year forward launch odds at age 0 / 180 / 365 / 730 / 1460 days (kappa 1): ` +
  [0, 180, 365, 730, 1460].map((a) => `${a}d ${r3(1 - weibullS(a + 365) / weibullS(a))}`).join(', ') + '\n' +
  `hazard: unknown-age odds ${r3(unknownAgeOdds)} (mean over ${preKnown.length} known-age pre-token protocols)\n` +
  `\n== superseded radar-3 full model (log TVL + growth + category), kept for the record ==\n` +
  `radar3: log(mcap) = ${r3(beta[0])} + ${r3(beta[1])} * log(tvl) + ${r3(beta[2])} * growth + log(category multiplier)\n` +
  `radar3: in-sample R^2 ${r3(inSample.r2)}; walk-forward R^2 ${r3(walkForward.r2)} (log RMSE ${r3(walkForward.rmse)}) and 5-fold log RMSE ${r3(fiveFoldRmse)} with medians from all 128 rows (optimistic); strict walk-forward R^2 ${r3(strictWalkForward.r2)} (log RMSE ${r3(strictWalkForward.rmse)}), strict 5-fold ${r3(strictFiveFoldRmse)}\n` +
  `radar3: drop-one from full model R^2 ${r3(fullR2)}: ` + Object.entries(dropOne).map(([k, v]) => `${k} ${v >= 0 ? '+' : ''}${r3(v)}`).join(', ') + '\n' +
  `radar3: bootstrap growth coefficient 95% CI [${r3(bootstrapFull.growth.lo)}, ${r3(bootstrapFull.growth.hi)}], negative in ${r3(bootstrapFull.growth.shareBelowZero)} of reps; walk-forward R^2 95% CI [${r3(bootstrapFull.walkForwardR2.lo)}, ${r3(bootstrapFull.walkForwardR2.hi)}]\n`,
);
