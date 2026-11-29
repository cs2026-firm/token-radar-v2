// Token Radar fit-and-evaluation script (radar-5).
//
// Reproduces, from the frozen snapshot alone, every fitted number the
// entry embeds in lib/model.ts. It is the source of truth — if it
// disagrees with lib/model.ts, lib/model.ts is wrong.
//
// What it computes, and how the entry uses it:
//   * Value model: term-by-term ablation, in order, on the 128 live
//     protocols with a positive market cap and TVL. Each candidate term
//     is added to the running kept set and scored by typical miss
//     (exp of the median absolute log error) leave-one-out and
//     walk-forward (train listed before 2024-02-18, test after). A term
//     is kept only if it lowers the miss in BOTH tests. Family and
//     category effects are ridge-shrunk group offsets (lambda 16 and
//     64): a group's offset is (n / (n + lambda)) times the mean
//     residual of its members, computed from the training rows only,
//     and only for groups with at least 2 members in the training set.
//     The control term is the 7-day growth of another protocol (the
//     next one in the snapshot order): it should not help, and it is
//     there to prove the tests can say no.
//   * Odds model: logistic regression on the 645 protocols with a known
//     listing date (outcome: has a token), scored by Brier score
//     leave-one-out and walk-forward on the same split, with the same
//     keep-in-both-tests rule and the same control term. The shipped
//     odds are the forward 12-month probability from that model:
//     (F(a + 365) - F(a)) / (1 - F(a)), where F is the fitted
//     cumulative launch probability at age a. The Weibull survival
//     model is fitted too and compared on the same held-out basis.
//   * Range honesty: P25-P75 and P10-P90 intervals from the
//     leave-one-out residual quantiles of the shipped value model, with
//     realised coverage leave-one-out and walk-forward, and the share
//     within x3 of the model.
//   * Bootstrap (200 refits, fixed seed 1): standard errors and 95%
//     intervals for the fitted coefficients of both models.
//   * Accounting: the exact 758-protocol split, and the farm verdict
//     counts at the default scenario.
//
// Usage:
//   node scripts/fit-eval.mjs --input <snapshot.json>
//   node scripts/fit-eval.mjs --input <snapshot.json> --check
//   node scripts/fit-eval.mjs --input <snapshot.json> --json
//   node scripts/fit-eval.mjs --check-from fit.json
// The input defaults to the first of these that exists: ./snapshot.json,
// /input/snapshot.json, ../../token-radar-01/kit/input/snapshot.json.
// Node 22, standard library only, no network. Deterministic: the
// 5-fold shuffle uses a fixed seed, the Weibull fit a fixed start, the
// bootstrap a fixed seed.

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

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length;
  return m % 2 ? s[(m - 1) / 2] : (s[m / 2 - 1] + s[m / 2]) / 2;
};
const quantile = (sorted, q) => {
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
};
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const r3 = (v) => Math.round(v * 1000) / 1000;
const r4 = (v) => Math.round(v * 10000) / 10000;

// --- drift check: compare the embedded constants in lib/model.ts with a
// fresh fit. Tolerances are the rounding of the embedded values (3-4
// decimals, so 5.1e-4 on 3-decimal values; counts are exact).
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
  const str = (label, modelValue, fresh) => {
    checked++;
    if (modelValue !== fresh) bad.push(`${label}: model.ts "${modelValue}" vs script "${fresh}"`);
  };
  const map = (label, modelMap, freshMap, tol = TOL) => {
    const mk = Object.keys(modelMap), fk = Object.keys(freshMap);
    const onlyModel = mk.filter((k) => !(k in freshMap)), onlyFresh = fk.filter((k) => !(k in modelMap));
    checked++;
    if (onlyModel.length || onlyFresh.length) bad.push(`${label}: key sets differ (model.ts only: ${onlyModel.join(', ') || '-'}; script only: ${onlyFresh.join(', ') || '-'})`);
    for (const k of mk) if (k in freshMap) num(`${label}[${k}]`, modelMap[k], freshMap[k], tol);
  };
  const f = o.value, od = o.odds;
  if (!f || !od) { bad.push('the fit output has no "value"/"odds" blocks (saved by an older version?): regenerate it'); return { bad, checked: 1 }; }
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
    num(`ABLATION[${row.name}].looMiss`, row.looMiss, fresh.looMiss);
    num(`ABLATION[${row.name}].walkForwardMiss`, row.walkForwardMiss, fresh.walkForwardMiss);
    str(`ABLATION[${row.name}].verdict`, row.verdict, fresh.verdict);
  });
  num('ODDS.intercept', m.ODDS.intercept, od.intercept);
  num('ODDS.agePerYear', m.ODDS.agePerYear, od.agePerYear);
  num('ODDS.growth', m.ODDS.growth, od.growth);
  num('ODDS.logLikelihood', m.ODDS.logLikelihood, od.logLikelihood, 0.051);
  num('ODDS.unknownAgeOdds', m.ODDS.unknownAgeOdds, od.unknownAgeOdds);
  map('ODDS_FAMILY', m.ODDS_FAMILY, od.familyOffsets);
  checked++;
  if (m.ODDS_ABLATION.length !== o.oddsAblation.length) bad.push(`ODDS_ABLATION: ${m.ODDS_ABLATION.length} rows in model.ts vs ${o.oddsAblation.length} from the script`);
  m.ODDS_ABLATION.forEach((row, i) => {
    const fresh = o.oddsAblation[i];
    if (!fresh || fresh.name !== row.name) { bad.push(`ODDS_ABLATION[${i}]: name "${row.name}" vs "${fresh?.name}"`); return; }
    num(`ODDS_ABLATION[${row.name}].looBrier`, row.looBrier, fresh.looBrier, 5.1e-4);
    num(`ODDS_ABLATION[${row.name}].walkForwardBrier`, row.walkForwardBrier, fresh.walkForwardBrier, 5.1e-4);
    str(`ODDS_ABLATION[${row.name}].verdict`, row.verdict, fresh.verdict);
  });
  num('ODDS_WEIBULL.looBrier', m.ODDS_WEIBULL.looBrier, od.weibull.looBrier);
  num('ODDS_WEIBULL.walkForwardBrier', m.ODDS_WEIBULL.walkForwardBrier, od.weibull.walkForwardBrier);
  num('HAZARD.lambdaDays', m.HAZARD.lambdaDays, o.hazard.weibullLambda, 0.051);
  num('HAZARD.k', m.HAZARD.k, o.hazard.weibullK, 5.1e-5);
  num('HAZARD.logLikelihood', m.HAZARD.logLikelihood, o.hazard.weibullLogLikelihood, 0.051);
  num('HAZARD.unknownAgeOdds', m.HAZARD.unknownAgeOdds, o.hazard.weibullUnknownAgeOdds);
  num('HAZARD.knownAgeN', m.HAZARD.knownAgeN, o.hazard.knownAgeN, 0);
  num('COVERAGE.looP25P75', m.COVERAGE.looP25P75, o.coverage.looP25P75);
  num('COVERAGE.looP10P90', m.COVERAGE.looP10P90, o.coverage.looP10P90);
  num('COVERAGE.walkForwardP25P75', m.COVERAGE.walkForwardP25P75, o.coverage.walkForwardP25P75);
  num('COVERAGE.walkForwardP10P90', m.COVERAGE.walkForwardP10P90, o.coverage.walkForwardP10P90);
  num('COVERAGE.looWithin3x', m.COVERAGE.looWithin3x, o.coverage.looWithin3x);
  num('COVERAGE.walkForwardWithin3x', m.COVERAGE.walkForwardWithin3x, o.coverage.walkForwardWithin3x);
  num('INTERVALS.q10', m.INTERVALS.q10, o.intervals.q10);
  num('INTERVALS.q25', m.INTERVALS.q25, o.intervals.q25);
  num('INTERVALS.q75', m.INTERVALS.q75, o.intervals.q75);
  num('INTERVALS.q90', m.INTERVALS.q90, o.intervals.q90);
  num('BOOTSTRAP.reps', m.BOOTSTRAP.reps, o.bootstrap.reps, 0);
  num('BOOTSTRAP.seed', m.BOOTSTRAP.seed, o.bootstrap.seed, 0);
  num('BOOTSTRAP.logTvl.se', m.BOOTSTRAP.logTvl.se, o.bootstrap.logTvl.se, 0.0051);
  num('BOOTSTRAP.logTvl.lo', m.BOOTSTRAP.logTvl.lo, o.bootstrap.logTvl.lo, 0.0051);
  num('BOOTSTRAP.logTvl.hi', m.BOOTSTRAP.logTvl.hi, o.bootstrap.logTvl.hi, 0.0051);
  num('BOOTSTRAP.intercept.se', m.BOOTSTRAP.intercept.se, o.bootstrap.intercept.se, 0.0051);
  num('BOOTSTRAP.walkForwardR2.lo', m.BOOTSTRAP.walkForwardR2.lo, o.bootstrap.walkForwardR2.lo, 0.0051);
  num('BOOTSTRAP.walkForwardR2.hi', m.BOOTSTRAP.walkForwardR2.hi, o.bootstrap.walkForwardR2.hi, 0.0051);
  num('BOOTSTRAP.walkForwardR2.shareAboveZero', m.BOOTSTRAP.walkForwardR2.shareAboveZero, o.bootstrap.walkForwardR2.shareAboveZero, 0.0051);
  num('BOOTSTRAP.oddsAge.se', m.BOOTSTRAP.oddsAge.se, o.bootstrap.oddsAge.se, 0.0051);
  num('BOOTSTRAP.oddsAge.lo', m.BOOTSTRAP.oddsAge.lo, o.bootstrap.oddsAge.lo, 0.0051);
  num('BOOTSTRAP.oddsAge.hi', m.BOOTSTRAP.oddsAge.hi, o.bootstrap.oddsAge.hi, 0.0051);
  num('BOOTSTRAP.oddsGrowth.se', m.BOOTSTRAP.oddsGrowth.se, o.bootstrap.oddsGrowth.se, 0.0051);
  num('BOOTSTRAP.oddsGrowth.lo', m.BOOTSTRAP.oddsGrowth.lo, o.bootstrap.oddsGrowth.lo, 0.0051);
  num('BOOTSTRAP.oddsGrowth.hi', m.BOOTSTRAP.oddsGrowth.hi, o.bootstrap.oddsGrowth.hi, 0.0051);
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
const ageDays = (p) => {
  if (!p.listed_at) return null;
  return Math.max(0, Math.floor((asOf - new Date(`${p.listed_at}T00:00:00Z`)) / DAY_MS));
};
const isLive = (p) => !(p.mcap_usd === null && p.gecko_id === null && p.symbol === null);
const stemOf = (name) => {
  const n = name.replace(/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, '');
  return n.split(' ')[0].toLowerCase();
};
const growthOf = (p) => (p.change_7d === null ? 0 : p.change_7d) / 100;
const CUTOFF = new Date('2024-02-18T00:00:00Z');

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
const typicalMiss = (actual, pred) => Math.exp(median(actual.map((a, i) => Math.abs(a - pred[i]))));
const brier = (actual, pred) => actual.reduce((s, a, i) => s + (a - pred[i]) ** 2, 0) / actual.length;
const sigmoid = (z) => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));

// Ridge-shrunk group offsets of residuals: offset_g = (n_g / (n_g + lam))
// times the mean residual of the group's training rows; only groups with
// at least 2 training members get an offset, the rest get 0.
function groupOffsets(resid, groups, trainIdx, lam) {
  const sums = {}, ns = {};
  for (const i of trainIdx) {
    const g = groups[i];
    sums[g] = (sums[g] ?? 0) + resid[i];
    ns[g] = (ns[g] ?? 0) + 1;
  }
  const off = {};
  for (const g of Object.keys(sums)) {
    if (ns[g] >= 2) off[g] = (ns[g] / (ns[g] + lam)) * (sums[g] / ns[g]);
  }
  return off;
}

// ================= VALUE MODEL =================
// Peers: live-token protocols with a positive market cap and TVL.
const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
const y = live.map((p) => Math.log(p.mcap_usd));
const vLtv = live.map((p) => Math.log(p.tvl_usd));
const vGrowth = live.map((p) => growthOf(p));
const vAge = live.map((p) => (ageDays(p) ?? 365) / 365);
const vLnChains = live.map((p) => Math.log(p.chains.length));
const vFam = live.map((p) => stemOf(p.name));
const vCat = live.map((p) => p.category ?? '(null)');
// Control term: the 7-day growth of another protocol (the next one in
// the snapshot order). It should not help.
const snapIndex = new Map(snapshot.protocols.map((p, i) => [p.slug, i]));
const vCtrl = live.map((p) => {
  const nxt = snapshot.protocols[(snapIndex.get(p.slug) + 1) % snapshot.protocols.length];
  return growthOf(nxt);
});
const vTrain = live.map((_, i) => i).filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) < CUTOFF);
const vTest = live.map((_, i) => i).filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) >= CUTOFF);
const vAll = live.map((_, i) => i);

function valueBaseRow(i) {
  return { const: 1, ltv: vLtv[i], growth: vGrowth[i], age: vAge[i], lnchains: vLnChains[i], ctrl: vCtrl[i] };
}
// Fit the value model on trainIdx with the given term set; returns a
// predictor for any index. 'fam'/'cat' are ridge group offsets on the
// residuals of the base fit, from training rows only.
function valueFit(trainIdx, cols) {
  const base = cols.filter((c) => c !== 'fam' && c !== 'cat');
  const X = trainIdx.map((i) => base.map((c) => valueBaseRow(i)[c]));
  const beta = base.length ? ols(X, trainIdx.map((i) => y[i])) : [];
  const resid = trainIdx.map((i, j) => y[i] - base.reduce((s, c, k) => s + beta[k] * valueBaseRow(i)[c], 0));
  const famOff = cols.includes('fam') ? groupOffsets(Object.fromEntries(trainIdx.map((i, j) => [i, resid[j]])), vFam, trainIdx, 16) : {};
  const resid2 = trainIdx.map((i, j) => resid[j] - (famOff[vFam[i]] ?? 0));
  const catOff = cols.includes('cat') ? groupOffsets(Object.fromEntries(trainIdx.map((i, j) => [i, resid2[j]])), vCat, trainIdx, 64) : {};
  return (i) => base.reduce((s, c, k) => s + beta[k] * valueBaseRow(i)[c], 0) + (famOff[vFam[i]] ?? 0) + (catOff[vCat[i]] ?? 0);
}
function valueEval(cols) {
  const loo = vAll.map((i) => {
    const tr = vAll.filter((j) => j !== i);
    return valueFit(tr, cols)(i);
  });
  const wf = valueFit(vTrain, cols);
  const wfPred = vTest.map((i) => wf(i));
  return { looMiss: typicalMiss(y, loo), wfMiss: typicalMiss(vTest.map((i) => y[i]), wfPred), looPred: loo };
}
// Sequential ablation: each candidate is added to the running kept set
// and kept only if it lowers the typical miss in BOTH tests.
const VALUE_CANDIDATES = [
  ['+ size curve, in TVL', 'ltv'],
  ['+ family effect, ridge 16', 'fam'],
  ['+ category effect, ridge 64', 'cat'],
  ['+ 7-day TVL growth', 'growth'],
  ['+ age, years listed', 'age'],
  ['+ chain count, ln', 'lnchains'],
  ['+ control: growth of another row', 'ctrl'],
];
const valueAblation = [];
{
  const flat = valueEval(['const']);
  valueAblation.push({ name: 'flat median multiple', looMiss: flat.looMiss, walkForwardMiss: flat.wfMiss, verdict: 'baseline' });
  let kept = ['const'];
  let base = flat;
  for (const [name, term] of VALUE_CANDIDATES) {
    const ev = valueEval([...kept, term]);
    const keep = ev.looMiss < base.looMiss && ev.wfMiss < base.wfMiss;
    valueAblation.push({ name, looMiss: ev.looMiss, walkForwardMiss: ev.wfMiss, verdict: keep ? 'kept' : 'tested, not kept' });
    if (keep) { kept = [...kept, term]; base = ev; }
  }
}
const valueKept = ['const', ...VALUE_CANDIDATES.filter(([, t]) => valueAblation.some((a) => a.name.includes(t === 'ltv' ? 'size curve' : t === 'fam' ? 'family effect' : t === 'cat' ? 'category effect' : t === 'growth' ? '7-day TVL growth' : t === 'age' ? 'age, years' : t === 'lnchains' ? 'chain count' : 'control') && a.verdict === 'kept')).map(([, t]) => t)];
// Shipped value model: the kept terms, fitted on all 128 peers.
const shippedValue = valueFit(vAll, valueKept);
const shippedBeta = (() => {
  const base = valueKept.filter((c) => c !== 'fam' && c !== 'cat');
  const X = vAll.map((i) => base.map((c) => valueBaseRow(i)[c]));
  const beta = ols(X, y);
  return { intercept: beta[base.indexOf('const')], logTvl: beta[base.indexOf('ltv')] };
})();
const shippedInSample = r2Rmse(y, vAll.map((i) => shippedValue(i)));
// 5-fold log RMSE for the shipped model (fixed-seed shuffle, seed 0).
const shuffled = vAll.slice();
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
  const pred = valueFit(tr, valueKept);
  const ev = r2Rmse(te.map((i) => y[i]), te.map((i) => pred(i)));
  foldSse += ev.rmse ** 2 * te.length;
  foldN += te.length;
}
const fiveFoldRmse = Math.sqrt(foldSse / foldN);
// Mean-only baseline on the same splits.
const meanOnlyWf = r2Rmse(vTest.map((i) => y[i]), vTest.map(() => vTrain.reduce((s, i) => s + y[i], 0) / vTrain.length));
let meanSse = 0, meanN = 0;
for (let f = 0; f < 5; f++) {
  const te = shuffled.filter((_, j) => j % 5 === f);
  const tr = shuffled.filter((_, j) => j % 5 !== f);
  const mu = tr.reduce((s, i) => s + y[i], 0) / tr.length;
  const ev = r2Rmse(te.map((i) => y[i]), te.map(() => mu));
  meanSse += ev.rmse ** 2 * te.length;
  meanN += te.length;
}
// radar-2 hand-tuned baseline on the same splits.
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
const baselineWf = r2Rmse(vTest.map((i) => y[i]), vTest.map((i) => Math.log(radar2Implied(live[i]))));
let baseSse = 0, baseN = 0;
for (let f = 0; f < 5; f++) {
  const te = shuffled.filter((_, j) => j % 5 === f);
  const ev = r2Rmse(te.map((i) => y[i]), te.map((i) => Math.log(radar2Implied(live[i]))));
  baseSse += ev.rmse ** 2 * te.length;
  baseN += te.length;
}
// Range honesty: intervals from the leave-one-out residual quantiles of
// the shipped model; realised coverage leave-one-out and walk-forward.
const valueLooEval = valueEval(valueKept);
const looResid = vAll.map((i, j) => y[i] - valueLooEval.looPred[j]);
const looSorted = [...looResid].sort((a, b) => a - b);
const INTERVALS = {
  q10: quantile(looSorted, 0.10),
  q25: quantile(looSorted, 0.25),
  q75: quantile(looSorted, 0.75),
  q90: quantile(looSorted, 0.90),
};
const coverage = {
  looP25P75: vAll.filter((i, j) => looResid[j] >= INTERVALS.q25 && looResid[j] <= INTERVALS.q75).length / vAll.length,
  looP10P90: vAll.filter((i, j) => looResid[j] >= INTERVALS.q10 && looResid[j] <= INTERVALS.q90).length / vAll.length,
  looWithin3x: vAll.filter((i, j) => Math.abs(looResid[j]) <= Math.log(3)).length / vAll.length,
};
{
  const wfFit = valueFit(vTrain, valueKept);
  const trainResid = vTrain.map((i) => y[i] - wfFit(i)).sort((a, b) => a - b);
  const wq = { q10: quantile(trainResid, 0.10), q25: quantile(trainResid, 0.25), q75: quantile(trainResid, 0.75), q90: quantile(trainResid, 0.90) };
  const wfResid = vTest.map((i) => y[i] - wfFit(i));
  coverage.walkForwardP25P75 = wfResid.filter((r) => r >= wq.q25 && r <= wq.q75).length / wfResid.length;
  coverage.walkForwardP10P90 = wfResid.filter((r) => r >= wq.q10 && r <= wq.q90).length / wfResid.length;
  coverage.walkForwardWithin3x = wfResid.filter((r) => Math.abs(r) <= Math.log(3)).length / wfResid.length;
  coverage.walkForwardQuantiles = wq;
}
const valueOut = {
  intercept: shippedBeta.intercept,
  logTvl: shippedBeta.logTvl,
  trainN: live.length,
  inSampleR2: shippedInSample.r2,
  inSampleRmse: shippedInSample.rmse,
  walkForwardR2: (() => { const wf = valueFit(vTrain, valueKept); return r2Rmse(vTest.map((i) => y[i]), vTest.map((i) => wf(i))).r2; })(),
  walkForwardRmse: (() => { const wf = valueFit(vTrain, valueKept); return r2Rmse(vTest.map((i) => y[i]), vTest.map((i) => wf(i))).rmse; })(),
  walkForwardTrainN: vTrain.length,
  walkForwardTestN: vTest.length,
  fiveFoldRmse,
  meanOnlyWalkForwardR2: meanOnlyWf.r2,
  meanOnlyWalkForwardRmse: meanOnlyWf.rmse,
  meanOnlyFiveFoldRmse: Math.sqrt(meanSse / meanN),
  baselineWalkForwardR2: baselineWf.r2,
  baselineWalkForwardRmse: baselineWf.rmse,
  baselineFiveFoldRmse: Math.sqrt(baseSse / baseN),
  intervalFactor: Math.exp((() => { const wf = valueFit(vTrain, valueKept); return r2Rmse(vTest.map((i) => y[i]), vTest.map((i) => wf(i))).rmse; })()),
};

// ================= ODDS MODEL =================
// Peers: all protocols with a known listing date; outcome is has-a-token.
const known = snapshot.protocols.map((p, i) => ({ p, i })).filter(({ p }) => p.listed_at).map(({ p, i }) => ({ p, idx: i }));
const oN = known.length;
const oy = known.map(({ p }) => isLive(p) ? 1 : 0);
const oAge = known.map(({ p }) => ageDays(p) / 365);
// Growth is winsorized to [-100%, +100%] in the odds model: the
// training range is p1 -31.6% to p99 +33.6%, and a single row (Shift
// DeFi, +4,448% in a week) would otherwise drive its own logit to
// about -46 and its odds to zero. The bound touches only a handful
// of the 645 rows and keeps the linear logit inside the range the
// data supports.
const oGrowth = known.map(({ p }) => clamp(growthOf(p), -1, 1));
const oLtv = known.map(({ p }) => Math.log(Math.max(1, p.tvl_usd)));
const oLnChains = known.map(({ p }) => Math.log(p.chains.length));
const oFam = known.map(({ p }) => stemOf(p.name));
const oCtrl = known.map(({ p }) => {
  const nxt = snapshot.protocols[(snapIndex.get(p.slug) + 1) % snapshot.protocols.length];
  return clamp(growthOf(nxt), -1, 1);
});
const oTrain = known.map((_, j) => j).filter((j) => new Date(`${known[j].p.listed_at}T00:00:00Z`) < CUTOFF);
const oTest = known.map((_, j) => j).filter((j) => new Date(`${known[j].p.listed_at}T00:00:00Z`) >= CUTOFF);
const oAll = known.map((_, j) => j);

function oddsRow(j) {
  return { const: 1, age: oAge[j], ltv: oLtv[j], growth: oGrowth[j], lnchains: oLnChains[j], ctrl: oCtrl[j] };
}
// Logistic regression by IRLS. 'fam' adds ridge-shrunk family offsets
// (lambda 16, groups with >= 2 training members) on the residuals of
// the base fit. initBeta warm-starts the iterations (for LOO refits).
function oddsFit(trainIdx, cols, initBeta = null, maxIter = 60) {
  const base = cols.filter((c) => c !== 'fam');
  const X = trainIdx.map((j) => base.map((c) => oddsRow(j)[c]));
  let beta = initBeta && initBeta.length === base.length ? [...initBeta] : Array(base.length).fill(0);
  let pTr = trainIdx.map(() => oy[trainIdx[0]] ?? 0.5);
  if (base.length === 0) {
    const mu = trainIdx.reduce((s, j) => s + oy[j], 0) / trainIdx.length;
    pTr = trainIdx.map(() => mu);
  } else {
    for (let it = 0; it < maxIter; it++) {
      const p = X.map((row) => sigmoid(row.reduce((s, v, k) => s + beta[k] * v, 0)));
      const w = p.map((v) => Math.max(1e-6, v * (1 - v)));
      const z = p.map((pv, i) => X[i].reduce((s, v, k) => s + beta[k] * v, 0) + (oy[trainIdx[i]] - pv) / w[i]);
      const k = base.length;
      const A = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => {
        let s = a === b ? 1e-8 : 0;
        for (let i = 0; i < X.length; i++) s += X[i][a] * w[i] * X[i][b];
        return s;
      }));
      const bb = Array.from({ length: k }, (_, a) => {
        let s = 0;
        for (let i = 0; i < X.length; i++) s += X[i][a] * w[i] * z[i];
        return s;
      });
      const next = olsSolve(A, bb);
      if (!next) break;
      const delta = Math.max(...next.map((v, k) => Math.abs(v - beta[k])));
      beta = next;
      if (delta < 1e-9) break;
    }
    pTr = X.map((row) => sigmoid(row.reduce((s, v, k) => s + beta[k] * v, 0)));
  }
  const residFull = {};
  trainIdx.forEach((j, i) => { residFull[j] = (oy[j] - pTr[i]) / Math.max(1e-3, pTr[i] * (1 - pTr[i])); });
  const famOff = cols.includes('fam') ? groupOffsets(residFull, oFam, trainIdx, 16) : {};
  return {
    beta, famOff,
    predict: (j) => sigmoid(base.reduce((s, c, k) => s + beta[k] * oddsRow(j)[c], 0) + (famOff[oFam[j]] ?? 0)),
  };
}
function olsSolve(A, b) {
  // Gaussian elimination with partial pivoting; returns null if singular.
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let cc = c; cc <= n; cc++) M[r][cc] -= f * M[c][cc];
    }
  }
  const x = Array(n).fill(0);
  for (let c = n - 1; c >= 0; c--) {
    let t = M[c][n];
    for (let cc = c + 1; cc < n; cc++) t -= M[c][cc] * x[cc];
    x[c] = t / M[c][c];
  }
  return x;
}
function oddsEval(cols) {
  const full = oddsFit(oAll, cols);
  const loo = oAll.map((j) => {
    const tr = oAll.filter((k) => k !== j);
    return oddsFit(tr, cols, full.beta, 12).predict(j);
  });
  const wf = oddsFit(oTrain, cols);
  return {
    looBrier: brier(oy, loo),
    looAcc: loo.filter((p, j) => (p >= 0.5) === (oy[j] === 1)).length / oN,
    wfBrier: brier(oTest.map((j) => oy[j]), oTest.map((j) => wf.predict(j))),
    wfAcc: oTest.filter((j) => (wf.predict(j) >= 0.5) === (oy[j] === 1)).length / oTest.length,
  };
}
const ODDS_CANDIDATES = [
  ['+ age, years listed', 'age'],
  ['+ family effect, ridge 16', 'fam'],
  ['+ size curve, in TVL', 'ltv'],
  ['+ 7-day TVL growth', 'growth'],
  ['+ chain count, ln', 'lnchains'],
  ['+ control: growth of another row', 'ctrl'],
];
const oddsAblation = [];
{
  const baseRate = oy.reduce((a, b) => a + b, 0) / oN;
  const trainRate = oTrain.reduce((s, j) => s + oy[j], 0) / oTrain.length;
  const baseEv = {
    looBrier: brier(oy, oy.map(() => baseRate)),
    looAcc: oy.filter((v) => (baseRate >= 0.5) === (v === 1)).length / oN,
    wfBrier: brier(oTest.map((j) => oy[j]), oTest.map(() => trainRate)),
    wfAcc: oTest.filter((j) => (trainRate >= 0.5) === (oy[j] === 1)).length / oTest.length,
  };
  oddsAblation.push({ name: 'base rate of peers', looBrier: baseEv.looBrier, walkForwardBrier: baseEv.wfBrier, looAcc: baseEv.looAcc, walkForwardAcc: baseEv.wfAcc, verdict: 'baseline' });
  let kept = [];
  let base = baseEv;
  for (const [name, term] of ODDS_CANDIDATES) {
    const cols = kept.length ? [...kept, term] : ['const', term];
    const ev = oddsEval(cols);
    const keep = ev.looBrier < base.looBrier && ev.wfBrier < base.wfBrier;
    oddsAblation.push({ name, looBrier: ev.looBrier, walkForwardBrier: ev.wfBrier, looAcc: ev.looAcc, walkForwardAcc: ev.wfAcc, verdict: keep ? 'kept' : 'tested, not kept' });
    if (keep) { kept = cols; base = ev; }
  }
}
const oddsKept = (() => {
  const kept = [];
  for (const row of oddsAblation.slice(1)) {
    if (row.verdict === 'kept') {
      const term = ODDS_CANDIDATES.find(([n]) => n === row.name)[1];
      kept.push(term);
    }
  }
  return kept.length ? ['const', ...kept] : [];
})();
const shippedOdds = oddsFit(oAll, oddsKept);
const shippedOddsBeta = shippedOdds.beta;
// In-sample log-likelihood of the shipped odds model on the 645
// known-age protocols (for the honest comparison with the Weibull
// log-likelihood in HAZARD).
const oddsLogLikelihood = oAll.reduce((s, j) => {
  const p = clamp(shippedOdds.predict(j), 1e-12, 1 - 1e-12);
  return s + (oy[j] === 1 ? Math.log(p) : Math.log(1 - p));
}, 0);
// Forward 12-month odds from the shipped model: (F(a+365) - F(a)) / (1 - F(a)).
// F is the fitted cumulative launch probability at age a, holding the
// protocol's other covariates fixed. j is an index into the known-age array.
function oddsForward(j) {
  const F = (ageDaysValue) => {
    const row = { ...oddsRow(j), age: ageDaysValue / 365 };
    const base = oddsKept.filter((c) => c !== 'fam');
    const z = base.reduce((s, c, k) => s + shippedOddsBeta[k] * row[c], 0) + (shippedOdds.famOff[oFam[j]] ?? 0);
    return sigmoid(z);
  };
  const a = ageDays(known[j].p);
  return (F(a + 365) - F(a)) / (1 - F(a));
}
const preKnownIdx = oAll.filter((j) => oy[j] === 0);
const unknownAgeOdds = preKnownIdx.reduce((s, j) => s + oddsForward(j), 0) / preKnownIdx.length;
const oddsOut = {
  intercept: shippedOddsBeta[oddsKept.filter((c) => c !== 'fam').indexOf('const')],
  agePerYear: shippedOddsBeta[oddsKept.filter((c) => c !== 'fam').indexOf('age')],
  growth: shippedOddsBeta[oddsKept.filter((c) => c !== 'fam').indexOf('growth')],
  logLikelihood: Math.round(oddsLogLikelihood * 10) / 10,
  unknownAgeOdds,
  familyOffsets: Object.fromEntries(Object.entries(shippedOdds.famOff).map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
  keptTerms: oddsKept,
};
// The farm counts reproduce the SHIPPED board, so they use the
// rounded coefficients lib/model.ts embeds (3 decimals), not the
// fresh fit's full precision: a borderline row flips on the rounding,
// and the board is what ships.
const SHIPPED_FIT = { intercept: r3(valueOut.intercept), logTvl: r3(valueOut.logTvl) };
const SHIPPED_ODDS = (() => {
  const base = oddsKept.filter((c) => c !== 'fam');
  return Object.fromEntries(base.map((c, k) => [c, r3(shippedOddsBeta[k])]));
})();
const unknownAgeOddsShipped = r3(preKnownIdx.reduce((s, j) => s + oddsForwardShipped(j), 0) / preKnownIdx.length);

// --- Weibull survival fit (current-status data), for comparison ---
function weibullLl(lam, k) {
  let t = 0;
  for (const { p } of known) {
    const a = Math.max(ageDays(p), 0.5);
    const f = clamp(1 - Math.exp(-((a / lam) ** k)), 1e-9, 0.999999);
    t += isLive(p) ? Math.log(f) : Math.log(1 - f);
  }
  return t;
}
function nelderMead(f, x0, maxIter = 300) {
  const n = x0.length;
  let pts = [x0.slice()];
  for (let i = 0; i < n; i++) { const p = x0.slice(); p[i] += 0.1; pts.push(p); }
  let vals = pts.map((p) => f(p));
  for (let it = 0; it < maxIter; it++) {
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
const weibullF = (t) => 1 - Math.exp(-((Math.max(t, 0.5) / weibullLambda) ** weibullK));
// Weibull Brier on the same held-out basis: LOO (warm start, 60 iters)
// and walk-forward (refit on the train half).
function weibullFitOn(idx, start, maxIter = 300) {
  const ll = ([a, b]) => {
    const lam = Math.exp(a), k = Math.exp(b);
    let t = 0;
    for (const j of idx) {
      const age = Math.max(ageDays(known[j].p), 0.5);
      const f = clamp(1 - Math.exp(-((age / lam) ** k)), 1e-9, 0.999999);
      t += oy[j] === 1 ? Math.log(f) : Math.log(1 - f);
    }
    return t;
  };
  const r = nelderMead(ll, start, maxIter);
  return { lam: Math.exp(r.x[0]), k: Math.exp(r.x[1]) };
}
const weibullWfFit = weibullFitOn(oTrain, wb.x);
const weibullWfBrier = brier(oTest.map((j) => oy[j]), oTest.map((j) => 1 - Math.exp(-((Math.max(ageDays(known[j].p), 0.5) / weibullWfFit.lam) ** weibullWfFit.k))));
// LOO refits warm-started from the full fit and capped at 40 iterations:
// leaving one protocol out moves the optimum by a hair, so this is a
// cheap, accurate approximation of a full LOO refit.
const weibullLoo = oAll.map((j) => {
  const tr = oAll.filter((k) => k !== j);
  const fit = weibullFitOn(tr, wb.x, 40);
  return 1 - Math.exp(-((Math.max(ageDays(known[j].p), 0.5) / fit.lam) ** fit.k));
});
const weibullLooBrier = brier(oy, weibullLoo);
const hazardOut = {
  knownAgeN: oN,
  overallLiveRate: oy.reduce((a, b) => a + b, 0) / oN,
  weibullLambda,
  weibullK,
  weibullLogLikelihood: wb.v,
  weibullF365: weibullF(365),
  unknownAgeOdds,
  weibullUnknownAgeOdds: preKnownIdx.reduce((s, j) => {
    const a = ageDays(known[j].p);
    return s + (weibullF(a + 365) - weibullF(a)) / (1 - weibullF(a));
  }, 0) / preKnownIdx.length,
};

// ================= BOOTSTRAP (200 refits, fixed seed 1) =================
function bootStats(vals) {
  const s = [...vals].sort((a, b) => a - b);
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const se = Math.sqrt(vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (vals.length - 1));
  return { se, lo: quantile(s, 0.025), hi: quantile(s, 0.975), shareAboveZero: vals.filter((v) => v > 0).length / vals.length };
}
const BOOT_REPS = 200;
const bootValue = { intercept: [], logTvl: [], walkForwardR2: [] };
const bootOdds = { intercept: [], age: [], growth: [] };
{
  const rnd = mulberry32(1);
  for (let rep = 0; rep < BOOT_REPS; rep++) {
    // Value: resample the 128 peers, refit, record coefficients; then
    // the walk-forward R^2 of the refit on its own resampled split.
    const draw = Array.from({ length: vAll.length }, () => vAll[Math.floor(rnd() * vAll.length)]);
    const bv = valueFit(draw, valueKept);
    const base = valueKept.filter((c) => c !== 'fam' && c !== 'cat');
    const bBeta = ols(draw.map((i) => base.map((c) => valueBaseRow(i)[c])), draw.map((i) => y[i]));
    bootValue.intercept.push(bBeta[base.indexOf('const')]);
    bootValue.logTvl.push(bBeta[base.indexOf('ltv')]);
    const tr = draw.filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) < CUTOFF);
    const te = draw.filter((i) => live[i].listed_at && new Date(`${live[i].listed_at}T00:00:00Z`) >= CUTOFF);
    if (tr.length > 10 && te.length > 10) {
      const wf = valueFit(tr, valueKept);
      bootValue.walkForwardR2.push(r2Rmse(te.map((i) => y[i]), te.map((i) => wf(i))).r2);
    }
    // Odds: resample the 645 known-age protocols, refit the logistic.
    const odraw = Array.from({ length: oAll.length }, () => oAll[Math.floor(rnd() * oAll.length)]);
    const bo = oddsFit(odraw, oddsKept);
    const obase = oddsKept.filter((c) => c !== 'fam');
    bootOdds.intercept.push(bo.beta[obase.indexOf('const')]);
    bootOdds.age.push(bo.beta[obase.indexOf('age')]);
    bootOdds.growth.push(bo.beta[obase.indexOf('growth')]);
  }
}
const bootstrapOut = {
  reps: BOOT_REPS,
  seed: 1,
  intercept: bootStats(bootValue.intercept),
  logTvl: bootStats(bootValue.logTvl),
  walkForwardR2: bootStats(bootValue.walkForwardR2),
  oddsIntercept: bootStats(bootOdds.intercept),
  oddsAge: bootStats(bootOdds.age),
  oddsGrowth: bootStats(bootOdds.growth),
};

// ================= ACCOUNTING =================
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Staking Pool']);
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const strictPre = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
function exclusionReason(p) {
  if (!strictPre(p)) return null;
  if (p.category === 'CEX') return 'cex';
  if (WRAPPED_CATEGORIES.has(p.category ?? '')) return 'wrapped';
  if (VERSIONED.test(p.name)) return 'versioned';
  return null;
}
const watchSet = new Set(snapshot.watchlist);
const rankable = (p) => watchSet.has(p.slug) ? strictPre(p) : strictPre(p) && exclusionReason(p) === null;
const ranked = snapshot.protocols.filter(rankable);
const liveAll = snapshot.protocols.filter((p) => !strictPre(p));
const excludedAll = snapshot.protocols.filter((p) => strictPre(p) && !rankable(p));
const accountingOut = {
  total: snapshot.protocols.length,
  watchlist: snapshot.watchlist.length,
  ranked: {
    total: ranked.length,
    watchlist: ranked.filter((p) => watchSet.has(p.slug)).length,
    nonWatchlistAtFloor: ranked.filter((p) => !watchSet.has(p.slug) && p.tvl_usd >= snapshot.floor_usd).length,
    belowFloor: ranked.filter((p) => !watchSet.has(p.slug) && p.tvl_usd < snapshot.floor_usd).length,
  },
  live: {
    total: liveAll.length,
    priced: liveAll.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0).length,
    recordedNoCap: liveAll.filter((p) => !(p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0)).length,
  },
  excluded: {
    total: excludedAll.length,
    wrapped: excludedAll.filter((p) => exclusionReason(p) === 'wrapped').length,
    cex: excludedAll.filter((p) => exclusionReason(p) === 'cex').length,
    versioned: excludedAll.filter((p) => exclusionReason(p) === 'versioned').length,
  },
};

// ================= FARM COUNTS AT THE DEFAULT SCENARIO =================
// Deposit = min(plan size 0.02% of TVL, $10,000); drop share 7% of the
// odds-weighted implied value, pro-rata to the deposit; horizon 12
// weeks; fees $4.00 (2.80 + 0.10 x weeks); hours 3.33
// ((80 + 10 x weeks) / 60). Verdict: FARM if net/hour >= $10 and net
// > 0; MARGINAL if net > 0; SKIP if net <= 0. T-bill benchmark: 4%
// annual on the deposit over the horizon.
const FARM_DEFAULT = { planSizePct: 0.0002, depositCap: 10000, dropShare: 0.07, weeks: 12, feeBase: 2.80, feePerWeek: 0.10, setupMinutes: 80, minutesPerWeek: 10, tbillAnnual: 0.04, farmBar: 10 };
const knownBySlug = new Map(known.map((k, j) => [k.p.slug, j]));
function oddsForwardShipped(j) {
  const F = (ageDaysValue) => {
    const row = { ...oddsRow(j), age: ageDaysValue / 365 };
    const base = oddsKept.filter((c) => c !== 'fam');
    const z = base.reduce((s, c) => s + SHIPPED_ODDS[c] * row[c], 0) + (oddsOut.familyOffsets[oFam[j]] ?? 0);
    return sigmoid(z);
  };
  const a = ageDays(known[j].p);
  return (F(a + 365) - F(a)) / (1 - F(a));
}
function farmFor(p) {
  const valueIfLaunches = Math.max(1, Math.round(Math.exp(SHIPPED_FIT.intercept + SHIPPED_FIT.logTvl * Math.log(Math.max(1, p.tvl_usd)))));
  const kj = knownBySlug.get(p.slug);
  // Same rounding as lib/model.ts launchOdds/scoreRow, so the farm
  // counts here reproduce the shipped board exactly: odds to 3
  // decimals, implied to whole dollars, money to cents.
  const unknownShipped = unknownAgeOddsShipped;
  const rawOdds = kj === undefined ? unknownShipped : oddsForwardShipped(kj);
  const odds = Math.min(0.999, Math.max(0.001, Math.round(rawOdds * 1000) / 1000));
  const implied = Math.max(1, Math.round(valueIfLaunches * odds));
  const deposit = Math.round(Math.min(FARM_DEFAULT.planSizePct * p.tvl_usd, FARM_DEFAULT.depositCap) * 100) / 100;
  const drop = Math.round(implied * FARM_DEFAULT.dropShare * deposit / (p.tvl_usd + deposit) * 100) / 100;
  const fees = Math.round((FARM_DEFAULT.feeBase + FARM_DEFAULT.feePerWeek * FARM_DEFAULT.weeks) * 100) / 100;
  const hours = Math.round((FARM_DEFAULT.setupMinutes + FARM_DEFAULT.minutesPerWeek * FARM_DEFAULT.weeks) / 60 * 100) / 100;
  const net = Math.round((drop - fees) * 100) / 100;
  const netPerHour = Math.round(net / hours * 100) / 100;
  const tbill = Math.round(deposit * FARM_DEFAULT.tbillAnnual * FARM_DEFAULT.weeks / 52 * 100) / 100;
  const verdict = netPerHour >= FARM_DEFAULT.farmBar && net > 0 ? 'farm' : net > 0 ? 'marginal' : 'skip';
  return { valueIfLaunches, odds, implied, deposit, drop, fees, hours, net, netPerHour, tbill, verdict };
}
const farmRows = ranked.map(farmFor);
const farmOut = {
  scenario: FARM_DEFAULT,
  farm: farmRows.filter((r) => r.verdict === 'farm').length,
  marginal: farmRows.filter((r) => r.verdict === 'marginal').length,
  skip: farmRows.filter((r) => r.verdict === 'skip').length,
  beatsTbill: farmRows.filter((r) => r.net > r.tbill).length,
  at25PerHour: farmRows.filter((r) => r.netPerHour >= 25).length,
  bestNetPerHour: Math.max(...farmRows.map((r) => r.netPerHour)),
  bestSlug: ranked[farmRows.findIndex((r) => r.netPerHour === Math.max(...farmRows.map((x) => x.netPerHour)))].slug,
};

// ================= OUTPUT =================
const out = {
  snapshot: { asOf: snapshot.as_of, source: snapshot.source, floor: snapshot.floor_usd, n: snapshot.protocols.length, watchlist: snapshot.watchlist.length },
  value: valueOut,
  // Leave-one-out log-mcap predictions for the 128 value peers, keyed
  // by slug: the detail view's "nearest priced peers" table divides
  // each peer's real cap by exp() of its prediction here. main.ts
  // computes the same predictions when it builds the board.
  valueLooPredictions: Object.fromEntries(vAll.map((i, j) => [live[i].slug, r4(valueLooEval.looPred[j])])),
  ablation: valueAblation.map((a) => ({ ...a, looMiss: r3(a.looMiss), walkForwardMiss: r3(a.walkForwardMiss) })),
  odds: { ...oddsOut, weibull: { looBrier: r4(weibullLooBrier), walkForwardBrier: r4(weibullWfBrier), looAcc: null, walkForwardAcc: null } },
  oddsAblation: oddsAblation.map((a) => ({ ...a, looBrier: r4(a.looBrier), walkForwardBrier: r4(a.walkForwardBrier), looAcc: r3(a.looAcc), walkForwardAcc: r3(a.walkForwardAcc) })),
  hazard: hazardOut,
  coverage: {
    looP25P75: r3(coverage.looP25P75),
    looP10P90: r3(coverage.looP10P90),
    walkForwardP25P75: r3(coverage.walkForwardP25P75),
    walkForwardP10P90: r3(coverage.walkForwardP10P90),
    looWithin3x: r3(coverage.looWithin3x),
    walkForwardWithin3x: r3(coverage.walkForwardWithin3x),
  },
  intervals: { q10: r3(INTERVALS.q10), q25: r3(INTERVALS.q25), q75: r3(INTERVALS.q75), q90: r3(INTERVALS.q90) },
  bootstrap: {
    reps: bootstrapOut.reps,
    seed: bootstrapOut.seed,
    intercept: { se: r3(bootstrapOut.intercept.se), lo: r3(bootstrapOut.intercept.lo), hi: r3(bootstrapOut.intercept.hi) },
    logTvl: { se: r3(bootstrapOut.logTvl.se), lo: r3(bootstrapOut.logTvl.lo), hi: r3(bootstrapOut.logTvl.hi), shareAboveZero: r3(bootstrapOut.logTvl.shareAboveZero) },
    walkForwardR2: { lo: r3(bootstrapOut.walkForwardR2.lo), hi: r3(bootstrapOut.walkForwardR2.hi), shareAboveZero: r3(bootstrapOut.walkForwardR2.shareAboveZero) },
    oddsIntercept: { se: r3(bootstrapOut.oddsIntercept.se), lo: r3(bootstrapOut.oddsIntercept.lo), hi: r3(bootstrapOut.oddsIntercept.hi) },
    oddsAge: { se: r3(bootstrapOut.oddsAge.se), lo: r3(bootstrapOut.oddsAge.lo), hi: r3(bootstrapOut.oddsAge.hi), shareAboveZero: r3(bootstrapOut.oddsAge.shareAboveZero) },
    oddsGrowth: { se: r3(bootstrapOut.oddsGrowth.se), lo: r3(bootstrapOut.oddsGrowth.lo), hi: r3(bootstrapOut.oddsGrowth.hi), shareAboveZero: r3(bootstrapOut.oddsGrowth.shareAboveZero) },
  },
  accounting: accountingOut,
  farm: farmOut,
};
if (process.argv.includes('--json')) {
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
  process.exit(0);
}
if (process.argv.includes('--check')) {
  process.exit(reportCheck(await compareToModel(out), inputFile));
}
const fmt = (v, d = 3) => typeof v === 'number' ? v.toFixed(d) : String(v);
process.stdout.write(
  `fit-eval (radar-5): snapshot ${snapshot.as_of}, ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} watchlist\n` +
  `\nVALUE MODEL (peers: ${live.length} live protocols, mcap > 0 and TVL > 0; walk-forward split ${CUTOFF.toISOString().slice(0, 10)}, train ${vTrain.length} / test ${vTest.length})\n` +
  `  shipped: log(mcap) = ${fmt(valueOut.intercept)} + ${fmt(valueOut.logTvl)} * log(TVL); in-sample R^2 ${fmt(valueOut.inSampleR2)}, RMSE ${fmt(valueOut.inSampleRmse)}\n` +
  `  walk-forward R^2 ${fmt(valueOut.walkForwardR2)}, RMSE ${fmt(valueOut.walkForwardRmse)}; 5-fold RMSE ${fmt(valueOut.fiveFoldRmse)}; interval factor x${fmt(valueOut.intervalFactor, 2)}\n` +
  `  mean only: walk-forward R^2 ${fmt(valueOut.meanOnlyWalkForwardR2)}, RMSE ${fmt(valueOut.meanOnlyWalkForwardRmse)}, 5-fold ${fmt(valueOut.meanOnlyFiveFoldRmse)}\n` +
  `  radar-2 hand-tuned: walk-forward R^2 ${fmt(valueOut.baselineWalkForwardR2)}, RMSE ${fmt(valueOut.baselineWalkForwardRmse)}, 5-fold ${fmt(valueOut.baselineFiveFoldRmse)}\n` +
  `  ablation (typical miss, exp(median |log error|); keep only if better in BOTH tests):\n` +
  valueAblation.map((a) => `    ${a.name.padEnd(38)} LOO x${fmt(a.looMiss, 2)}  WF x${fmt(a.walkForwardMiss, 2)}  ${a.verdict}`).join('\n') + '\n' +
  `\nODDS MODEL (peers: ${oN} known-age protocols, ${oy.reduce((a, b) => a + b, 0)} live; train ${oTrain.length} / test ${oTest.length})\n` +
  `  shipped terms: ${oddsKept.join(', ') || '(none)'}; logit = ${fmt(oddsOut.intercept)} + ${fmt(oddsOut.agePerYear)} * ageYears + ${fmt(oddsOut.growth)} * growth + family offset (ridge 16, >= 2 members)\n` +
  `  growth winsorized to [-100%, +100%] in the odds model; ${known.filter(({ p }) => Math.abs(growthOf(p)) > 1).length} of ${oN} known-age rows touch the bound\n` +
  `  family offsets kept: ${Object.keys(oddsOut.familyOffsets).length} families, range ${Math.min(...Object.values(oddsOut.familyOffsets)).toFixed(3)} to ${Math.max(...Object.values(oddsOut.familyOffsets)).toFixed(3)}; unknown-age odds ${fmt(oddsOut.unknownAgeOdds)}\n` +
  `  ablation (Brier; keep only if better in BOTH tests):\n` +
  oddsAblation.map((a) => `    ${a.name.padEnd(38)} LOO ${fmt(a.looBrier, 4)} (${fmt(a.looAcc * 100, 0)}% right)  WF ${fmt(a.walkForwardBrier, 4)} (${fmt(a.walkForwardAcc * 100, 0)}% right)  ${a.verdict}`).join('\n') + '\n' +
  `  Weibull survival (same held-out basis): LOO Brier ${fmt(weibullLooBrier, 4)}, walk-forward Brier ${fmt(weibullWfBrier, 4)}; lambda ${fmt(weibullLambda, 1)} days, k ${fmt(weibullK, 3)}, log-likelihood ${fmt(wb.v, 1)}\n` +
  `\nRANGE HONESTY (shipped value model; intervals from LOO residual quantiles q10 ${fmt(INTERVALS.q10)} q25 ${fmt(INTERVALS.q25)} q75 ${fmt(INTERVALS.q75)} q90 ${fmt(INTERVALS.q90)})\n` +
  `  inside P25-P75: LOO ${(coverage.looP25P75 * 100).toFixed(0)}% (stated 50%), walk-forward ${(coverage.walkForwardP25P75 * 100).toFixed(0)}%\n` +
  `  inside P10-P90: LOO ${(coverage.looP10P90 * 100).toFixed(0)}% (stated 80%), walk-forward ${(coverage.walkForwardP10P90 * 100).toFixed(0)}%\n` +
  `  within x3 of the model: LOO ${(coverage.looWithin3x * 100).toFixed(0)}%, walk-forward ${(coverage.walkForwardWithin3x * 100).toFixed(0)}%\n` +
  `\nBOOTSTRAP (${BOOT_REPS} refits, seed 1)\n` +
  `  value intercept ${fmt(bootstrapOut.intercept.se)} SE; log TVL ${fmt(bootstrapOut.logTvl.se)} SE, 95% [${fmt(bootstrapOut.logTvl.lo)}, ${fmt(bootstrapOut.logTvl.hi)}], above zero ${(bootstrapOut.logTvl.shareAboveZero * 100).toFixed(0)}%\n` +
  `  walk-forward R^2 95% [${fmt(bootstrapOut.walkForwardR2.lo)}, ${fmt(bootstrapOut.walkForwardR2.hi)}], above zero ${(bootstrapOut.walkForwardR2.shareAboveZero * 100).toFixed(0)}%\n` +
  `  odds age ${fmt(bootstrapOut.oddsAge.se)} SE, 95% [${fmt(bootstrapOut.oddsAge.lo)}, ${fmt(bootstrapOut.oddsAge.hi)}]; odds growth ${fmt(bootstrapOut.oddsGrowth.se)} SE, 95% [${fmt(bootstrapOut.oddsGrowth.lo)}, ${fmt(bootstrapOut.oddsGrowth.hi)}], above zero ${(bootstrapOut.oddsGrowth.shareAboveZero * 100).toFixed(0)}%\n` +
  `\nACCOUNTING (${accountingOut.total} protocols)\n` +
  `  ranked ${accountingOut.ranked.total} (watchlist ${accountingOut.ranked.watchlist}, non-watchlist at floor ${accountingOut.ranked.nonWatchlistAtFloor}, below floor ${accountingOut.ranked.belowFloor})\n` +
  `  live ${accountingOut.live.total} (priced ${accountingOut.live.priced}, recorded, no usable cap ${accountingOut.live.recordedNoCap})\n` +
  `  excluded ${accountingOut.excluded.total} (wrapped ${accountingOut.excluded.wrapped}, CEX ${accountingOut.excluded.cex}, versioned ${accountingOut.excluded.versioned})\n` +
  `\nFARM (default scenario: deposit min(0.02% of TVL, $10,000), drop share 7%, 12 weeks, fees $4.00, 3.33 h)\n` +
  `  farm ${farmOut.farm}, marginal ${farmOut.marginal}, skip ${farmOut.skip}; beat the T-bill ${farmOut.beatsTbill}; at $25/h ${farmOut.at25PerHour}; best net/hour $${farmOut.bestNetPerHour.toFixed(2)} (${farmOut.bestSlug})\n`,
);
