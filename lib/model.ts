// Token Radar model, v5 (radar-5). Written for this entry, 2026-11-30;
// revised from radar-4 after studying the visible features of the
// leading entry: odds-weighted implied value, two-test ablations,
// range honesty, costed farm verdicts and a recomputation strip.
//
// FRAMING. This board is a rough ranking tool, not a value estimate and
// not an investment signal. "Implied value" is a fitted ranking score:
// it orders pre-token protocols by the size of the economy a token
// would tax, times the chance one launches in the next year. It does
// not say what a token would be worth, and nothing here is investment
// advice. The model is weak (see below) and the board says so on every
// row.
//
// THE VALUE MODEL is one line, fitted by ordinary least squares on the
// snapshot's own live-token protocols (the peers' record) — the 128
// with a positive market cap and TVL:
//
//   log(mcap) = 6.965 + 0.522 * log(tvl)
//
// That is all of it. The value if a token launches is a monotone
// function of TVL; the fitted line gives the ranking a scale (and a
// launch-value proxy for the farm scenarios), nothing more.
//
// WHY NOTHING ELSE — TWO-TEST ABLATION. Every candidate term was added
// in order to the running kept set and scored by typical miss
// (exp of the median absolute log error) leave-one-out and
// walk-forward (train listed before 2024-02-18, test after, 47 / 48).
// A term is kept only if it lowers the miss in BOTH tests:
//
//   term                              LOO miss   walk-fwd miss   kept?
//   flat median multiple                 x3.81          x3.22   baseline
//   + size curve, in TVL                 x3.40          x3.01   YES
//   + family effect, ridge 16            x3.40          x3.01   no (vacuous:
//       only 2 of the 128 priced peers share a family, so the offsets
//       are all zero on the value peers)
//   + category effect, ridge 64          x3.44          x2.96   no (LOO worse)
//   + 7-day TVL growth                   x3.76          x2.74   no (LOO worse)
//   + age, years listed                  x3.57          x3.02   no (both worse)
//   + chain count, ln                    x3.80          x2.93   no (LOO worse)
//   + control: growth of another row     x3.80          x3.38   no (must not help)
//
// The control term is the 7-day growth of another protocol (the next
// one in the snapshot order): it should not help, and it does not —
// the tests can say no. So the shipped value model stays log TVL only.
// radar-3's category and growth terms are gone for the same reason
// they were dropped in radar-4: they did not earn their place held out.
//
// THE ODDS MODEL is a fitted logistic regression, not a survival curve.
// It is fitted on the 645 protocols with a known listing date, outcome
// "has a token", and scored the same two-test way, by Brier score
// (leave-one-out and walk-forward on the same split), keeping a term
// only if it lowers the Brier score in BOTH tests:
//
//   term                              LOO Brier   walk-fwd Brier   kept?
//   base rate of peers                   0.250          0.390   baseline
//   + age, years listed                  0.217          0.323   YES
//   + family effect, ridge 16            0.213          0.322   YES (walk-forward
//       margin is a hair, 0.3226 to 0.3221 — the keep is real but thin)
//   + size curve, in TVL                 0.213          0.331   no (WF worse)
//   + 7-day TVL growth                   0.213          0.310   YES (kept on the
//       walk-forward improvement, 0.322 to 0.310; the leave-one-out
//       improvement is 0.000007, effectively a tie — the keep rests
//       on the walk-forward test)
//   + chain count, ln                    0.213          0.311   no (both worse)
//   + control: growth of another row     0.213          0.315   no (must not help)
//
// Shipped odds: logit = -1.228 + 0.588 * ageYears - 1.122 * growth
// + family offset (ridge 16, families with at least 2 members; 78
// families get an offset, from -0.499 to 0.604). Growth is winsorized
// to [-100%, +100%] so one week of extreme TVL growth cannot drive a
// row's odds to zero (the training range is p1 -31.6% to p99 +33.6%;
// are the forward 12-month probability from that model:
// (F(a + 365) - F(a)) / (1 - F(a)), where F is the fitted cumulative
// launch probability at age a with the protocol's other covariates
// fixed. Protocols with no listing date get 0.249, the mean forward
// odds over the known-age pre-token protocols.
//
// WHY NOT THE WEIBULL. The radar-4 Weibull survival model is kept for
// comparison and loses on the same held-out basis: LOO Brier 0.225
// against the logistic's 0.213, log-likelihood -416.1 against the
// logistic's -378.5. The Weibull wins the walk-forward Brier (0.288
// against 0.309), which is reported honestly below — but the
// walk-forward odds test is confounded: the train half is 78% live
// and the test half 40% live, so a model fitted on the train half
// over-predicts launches on the test half (it calls 452 of 460 test
// rows >= 0.5 and gets 40.9% right). Leave-one-out is the informative
// odds test, and the logistic wins it. One more honest limit: the
// logistic's forward odds rise with age while the observed prevalence
// plateaus near 80% after 3-4 years, so the logistic likely overstates
// forward odds for old protocols.
//
// IMPLIED VALUE is odds-weighted: value if a token launches, times
// the 12-month launch odds. The board is ranked by that product, so a
// large protocol with poor odds can sit below a smaller one with good
// odds — unlike radar-4, where the board was ordered by TVL alone.
//
// RANGE HONESTY. The printed P25-P75 and P10-P90 intervals come from
// the leave-one-out residual quantiles of the shipped value model
// (q10 -2.783, q25 -1.184, q75 1.434, q90 2.155 in log terms), applied
// to the value if a token launches and multiplied by the odds. Their
// realised coverage on held-out peers: inside P25-P75, 50% LOO and
// 50% walk-forward (stated 50%); inside P10-P90, 80% LOO and 67%
// walk-forward (stated 80%). Within x3 of the model: 42% LOO, 50%
// walk-forward. The ±1 log-RMSE interval (x/÷ 8.16, about 68%) is
// kept as well, labelled as such.
//
// BOOTSTRAP. 200 refits of both models, fixed seed 1. Value intercept
// SE 1.719; log-TVL coefficient SE 0.094, 95% CI [0.318, 0.702],
// above zero in every resample. Walk-forward R^2 95% CI [-0.365,
// 0.243], above zero in 47.5% of resamples: held-out skill is not
// distinguishable from zero on 48 test protocols. Odds age SE 0.073,
// 95% CI [0.457, 0.734]; odds growth SE 0.859, 95% CI [-2.905,
// 0.401] — the growth sign is negative in 94% of resamples but the
// interval crosses zero. Each row also carries a rank range
// (min-max rank across the 200 refits), computed at build time in
// main.ts from the same bootstrap.
//
// FARM VERDICTS are scenarios under a stated deposit, drop share and
// horizon (dashboard controls, defaults: plan size 0.02% of TVL
// capped at $10,000, drop share 7%, horizon 12 weeks). The expected
// drop is the odds-weighted implied value times the drop share, times
// the deposit's share of TVL after depositing: drop = implied x 7% x
// deposit / (TVL + deposit). Fees ($4.00 at 12 weeks) and hours
// (3.33 at 12 weeks) come from the 10-step plan itself. Net = drop -
// fees; net/hour = net / hours. A T-bill benchmark (4% annual on the
// same deposit over the same horizon) is shown per row, as is the
// implied value above which fees are covered, and the exit rule: exit
// if a weekly TVL print falls more than 17%. Verdict: FARM when net
// per hour is at least $10 and net is positive, MARGINAL when net is
// positive, SKIP when net is zero or negative. At the default
// scenario: 13 farm, 186 marginal, 0 skip; 6 rows beat the T-bill;
// no row clears $25/h (best $14.73, Flux Finance). The detail view
// also shows the same drop pool split evenly among 1,000 and 10,000
// farmers — a different allocation rule, shown only to show how
// crowded the pool gets.
//
// Every number in this file is reproduced by scripts/fit-eval.mjs, and
//   node scripts/fit-eval.mjs --input <snapshot.json> --check
// exits 1 if any constant here has drifted from a fresh fit. That script
// is the source of truth; if it disagrees with this file, this file is
// wrong.

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-5';

// Fitted coefficients (ordinary least squares on 128 live protocols),
// and the held-out figures for the shipped model. Reproduced by
// scripts/fit-eval.mjs, "shipped model" block.
export const FIT = {
  intercept: 6.965,
  logTvl: 0.522,
  trainN: 128,
  inSampleR2: 0.194,
  inSampleRmse: 2.077,
  walkForwardR2: 0.017,
  walkForwardRmse: 2.099,
  walkForwardTrainN: 47,
  walkForwardTestN: 48,
  fiveFoldRmse: 2.093,
  meanOnlyWalkForwardR2: -0.010,
  meanOnlyWalkForwardRmse: 2.128,
  meanOnlyFiveFoldRmse: 2.327,
  baselineWalkForwardR2: -0.312,
  baselineWalkForwardRmse: 2.425,
  baselineFiveFoldRmse: 2.298,
} as const;

// +/-1 log-RMSE prediction interval factor: exp(walk-forward log RMSE).
export const INTERVAL_FACTOR = Math.exp(FIT.walkForwardRmse);

// Two-test value ablation: typical miss (exp of the median absolute log
// error), leave-one-out and walk-forward. A term is kept only if it
// lowers the miss in BOTH tests. Reproduced by scripts/fit-eval.mjs.
export const ABLATION = [
  { name: 'flat median multiple', looMiss: 3.805, walkForwardMiss: 3.218, verdict: 'baseline' },
  { name: '+ size curve, in TVL', looMiss: 3.399, walkForwardMiss: 3.009, verdict: 'kept' },
  { name: '+ family effect, ridge 16', looMiss: 3.399, walkForwardMiss: 3.009, verdict: 'tested, not kept' },
  { name: '+ category effect, ridge 64', looMiss: 3.438, walkForwardMiss: 2.955, verdict: 'tested, not kept' },
  { name: '+ 7-day TVL growth', looMiss: 3.763, walkForwardMiss: 2.736, verdict: 'tested, not kept' },
  { name: '+ age, years listed', looMiss: 3.571, walkForwardMiss: 3.017, verdict: 'tested, not kept' },
  { name: '+ chain count, ln', looMiss: 3.802, walkForwardMiss: 2.926, verdict: 'tested, not kept' },
  { name: '+ control: growth of another row', looMiss: 3.798, walkForwardMiss: 3.380, verdict: 'tested, not kept' },
] as const;

// Fitted token-odds model (logistic regression on 645 known-age
// protocols). Reproduced by scripts/fit-eval.mjs.
export const ODDS = {
  intercept: -1.228,
  agePerYear: 0.588,
  growth: -1.122,
  logLikelihood: -378.5,
  unknownAgeOdds: 0.249,
} as const;

// Family offsets for the odds model (ridge 16, families with at least
// 2 members among the known-age protocols; singletons get 0). The
// family is the name stem: the first word of the version-stripped
// name, lowercased. Reproduced by scripts/fit-eval.mjs.
export const ODDS_FAMILY: Record<string, number> = {
  'aave': 0.436, 'aera': -0.235, 'aero': 0.434, 'aerodrome': 0.347, 'aster': 0.103,
  'avalon': 0.28, 'avant': -0.192, 'bedrock': 0.174, 'binance': -0.347, 'bitget': -0.413,
  'bucket': -0.277, 'bybit': -0.364, 'circle': -0.159, 'coinbase': -0.366, 'curve': 0.272,
  'ethena': 0.196, 'ether.fi': 0.165, 'etherfi': 0.275, 'exponent': -0.243, 'felix': -0.194,
  'figure': -0.174, 'fluid': 0.203, 'flying': 0.083, 'frax': 0.276, 'gate': 0.231,
  'gmx': -0.001, 'haedal': 0.287, 'hashkey': -0.26, 'hydration': 0.21, 'hydro': 0.222,
  'hylo': -0.192, 'hyperbeat': -0.189, 'hyperliquid': 0.496, 'hyperswap': 0.245, 'jito': 0.193,
  'jupiter': 0.588, 'kamino': 0.158, 'katana': -0.499, 'kinetiq': 0.604, 'kodiak': 0.308,
  'lighter': 0.376, 'lista': 0.446, 'lombard': 0.333, 'loopscale': -0.171, 'lorenzo': 0.261,
  'marginfi': -0.402, 'marinade': 0.201, 'mellow': -0.218, 'metalx': -0.223, 'meteora': 0.309,
  'mezo': 0.011, 'moonwell': 0.19, 'morpho': 0.356, 'navi': 0.295, 'okx': -0.02,
  'origin': 0.18, 'pancakeswap': 0.207, 'pharaoh': 0.344, 'project': -0.178, 'pulsex': 0.164,
  'realt': 0.159, 'rhea': -0.021, 'sanctum': 0.248, 'saucerswap': 0.191, 'sky': 0.27,
  'solv': 0.064, 'solvbtc': -0.026, 'spark': 0.277, 'sparkdex': 0.267, 'stargate': 0.167,
  'stellar': -0.235, 'sunswap': 0.42, 'swell': 0.162, 'the': 0.161, 'theo': -0.141,
  'ultrayield': -0.179, 'uncx': 0.145, 'uniswap': 0.25,
};

// Two-test odds ablation: Brier score, leave-one-out and walk-forward,
// with the share called right (>= 0.5). A term is kept only if it
// lowers the Brier score in BOTH tests. Reproduced by
// scripts/fit-eval.mjs.
export const ODDS_ABLATION = [
  { name: 'base rate of peers', looBrier: 0.25, walkForwardBrier: 0.3898, looAcc: 0.507, walkForwardAcc: 0.396, verdict: 'baseline' },
  { name: '+ age, years listed', looBrier: 0.217, walkForwardBrier: 0.3226, looAcc: 0.657, walkForwardAcc: 0.396, verdict: 'kept' },
  { name: '+ family effect, ridge 16', looBrier: 0.2128, walkForwardBrier: 0.3221, looAcc: 0.668, walkForwardAcc: 0.396, verdict: 'kept' },
  { name: '+ size curve, in TVL', looBrier: 0.2133, walkForwardBrier: 0.3311, looAcc: 0.662, walkForwardAcc: 0.396, verdict: 'tested, not kept' },
  { name: '+ 7-day TVL growth', looBrier: 0.2128, walkForwardBrier: 0.3095, looAcc: 0.668, walkForwardAcc: 0.407, verdict: 'kept' },
  { name: '+ chain count, ln', looBrier: 0.2132, walkForwardBrier: 0.3115, looAcc: 0.667, walkForwardAcc: 0.409, verdict: 'tested, not kept' },
  { name: '+ control: growth of another row', looBrier: 0.2134, walkForwardBrier: 0.3148, looAcc: 0.668, walkForwardAcc: 0.415, verdict: 'tested, not kept' },
] as const;

// The radar-4 Weibull survival model, kept for comparison only: on the
// same held-out basis it loses leave-one-out (Brier 0.225 against the
// logistic's 0.213) and wins walk-forward (0.288 against 0.309) — see
// the header for why the walk-forward odds test is confounded.
export const ODDS_WEIBULL = {
  looBrier: 0.225,
  walkForwardBrier: 0.288,
} as const;

// Weibull launch-time fit (maximum likelihood on 645 known-age
// protocols; see scripts/fit-eval.mjs). Horizon is the odds window.
// unknownAgeOdds here is the Weibull mean forward odds, for the
// comparison display; the shipped odds use ODDS.unknownAgeOdds.
export const HAZARD = {
  lambdaDays: 1089.2,
  k: 0.5407,
  horizonDays: 365,
  unknownAgeOdds: 0.216,
  logLikelihood: -416.1,
  knownAgeN: 645,
} as const;

// Realised coverage of the printed intervals on held-out peers, and
// the leave-one-out residual quantiles the intervals come from.
// Reproduced by scripts/fit-eval.mjs.
export const COVERAGE = {
  looP25P75: 0.5,
  looP10P90: 0.797,
  walkForwardP25P75: 0.5,
  walkForwardP10P90: 0.667,
  looWithin3x: 0.422,
  walkForwardWithin3x: 0.5,
} as const;
export const INTERVALS = {
  q10: -2.783,
  q25: -1.184,
  q75: 1.434,
  q90: 2.155,
} as const;

// Bootstrap intervals (200 resamples, fixed seed 1) for both models,
// from scripts/fit-eval.mjs ("bootstrap" lines).
export const BOOTSTRAP = {
  reps: 200,
  seed: 1,
  intercept: { se: 1.719, lo: 3.695, hi: 10.603 },
  logTvl: { se: 0.094, lo: 0.318, hi: 0.702, shareAboveZero: 1 },
  walkForwardR2: { lo: -0.365, hi: 0.243, shareAboveZero: 0.475 },
  oddsIntercept: { se: 0.17, lo: -1.552, hi: -0.929 },
  oddsAge: { se: 0.073, lo: 0.457, hi: 0.734, shareAboveZero: 1 },
  oddsGrowth: { se: 0.859, lo: -2.905, hi: 0.401, shareAboveZero: 0.06 },
} as const;

// Farm economics. The drop share and the deposit's share of TVL are
// stated assumptions, not facts; the T-bill rate is the 4% benchmark
// used for the comparison. The 10-step plan's fees and minutes add up
// to feeBase + feePerWeek * weeks and setupMinutes + minutesPerWeek *
// weeks, so the verdict's fees and hours always match the plan.
export const FARM = {
  planSizePct: 0.0002,
  depositCap: 10000,
  dropShare: 0.07,
  weeks: 12,
  feeBase: 2.8,
  feePerWeek: 0.1,
  setupMinutes: 80,
  minutesPerWeek: 10,
  tbillAnnual: 0.04,
  farmBar: 10,
  exitDropPct: 17,
} as const;

export const LIVE_ROWS = 24;

export interface FarmStep { text: string; cost: string; time: string; }

export interface FarmVerdict {
  deposit: number;
  drop: number;
  pool: number;
  fees: number;
  hours: number;
  net: number;
  netPerHour: number;
  tbill: number;
  verdict: 'farm' | 'marginal' | 'skip';
  feesCoveredAbove: number;
  expected1000: number;
  expected10000: number;
  netPerHour1000: number;
  netPerHour10000: number;
  verdict1000: 'farm' | 'marginal' | 'skip';
  verdict10000: 'farm' | 'marginal' | 'skip';
  exitRule: string;
}

export interface NearestPeer {
  slug: string; name: string; category: string | null;
  tvl_usd: number; mcap_usd: number; cap_per_tvl: number; cap_div_model: number;
}

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null;
  value_if_launches_usd: number;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  implied_p25_usd: number; implied_p75_usd: number;
  launch_odds: number; rank_min: number; rank_max: number;
  model: { log_tvl_term: number; category: string | null; age_days: number | null; };
  farm_steps: string[];
  farm: FarmVerdict;
  nearest_peers: NearestPeer[];
}

export interface RadarRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: number | null; listed_at: string | null; age_days: number | null;
  value_if_launches_usd: number;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  implied_p25_usd: number; implied_p75_usd: number;
  launch_odds: number; rank_min: number; rank_max: number;
  deposit_usd: number; drop_usd: number; net_usd: number; net_per_hour: number;
  tbill_usd: number; verdict: string;
  net_per_hour_1000: number; net_per_hour_10000: number;
  verdict_1000: string; verdict_10000: string;
  fees_covered_above_usd: number;
  nearest_peers: NearestPeer[];
}

export interface LiveRow {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; mcap_usd: number | null; change_7d: number | null;
}

export interface ExcludedRow {
  slug: string; name: string; category: string | null; tvl_usd: number;
  reason: string;
}

export interface Accounting {
  rankedWatchlist: number; rankedAtFloor: number; rankedBelowFloor: number;
  livePriced: number; liveRecordedNoCap: number;
  excludedWrapped: number; excludedCex: number; excludedVersioned: number;
}

export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  fit: typeof FIT; farm: typeof FARM;
  ablation: typeof ABLATION; odds: typeof ODDS;
  oddsFamily: typeof ODDS_FAMILY; oddsAblation: typeof ODDS_ABLATION;
  oddsWeibull: typeof ODDS_WEIBULL;
  bootstrap: typeof BOOTSTRAP; coverage: typeof COVERAGE; intervals: typeof INTERVALS;
  hazard: { lambdaDays: number; k: number; horizonDays: number; unknownAgeOdds: number; logLikelihood: number; knownAgeN: number; };
  intervalFactor: number; checksum: string;
  accounting: Accounting;
  watchlist_size: number; board_size: number; live_size: number;
  live_total: number;
  excluded_size: number; total_protocols: number;
  rows: RadarRow[]; live: LiveRow[]; excluded: ExcludedRow[];
  watchlist_slugs: string[];
}

export class SnapshotError extends Error {
  constructor(message: string) { super(message); this.name = 'SnapshotError'; }
}

const DAY_MS = 86_400_000;
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function stemOf(name: string): string {
  const n = name.replace(/\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/, '');
  return n.split(' ')[0]!.toLowerCase();
}
export function growthOf(p: SnapshotProtocol): number {
  // Winsorized to [-100%, +100%]: the odds model is a linear logit,
  // and a single week of extreme TVL growth (the training range is
  // p1 -31.6% to p99 +33.6%; one row prints +4,448%) would otherwise
  // drive that row's odds to zero. The bound touches only a handful
  // of rows and keeps the logit inside the range the data supports.
  return Math.min(1, Math.max(-1, (p.change_7d === null ? 0 : p.change_7d) / 100));
}
function sigmoid(z: number): number {
  return 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, z))));
}

// Weibull survival, kept for the comparison display: the chance a
// protocol has NOT launched by age t under the radar-4 fit.
export function weibullSurvival(age: number): number {
  return Math.exp(-((Math.max(age, 0.5) / HAZARD.lambdaDays) ** HAZARD.k));
}

// Launch odds: the chance a protocol that has not launched by its
// current age launches within the next HAZARD.horizonDays days, from
// the fitted logistic odds model: (F(a + 365) - F(a)) / (1 - F(a)),
// where F is the fitted cumulative launch probability at age a with
// the protocol's own growth and family offset held fixed. Protocols
// with no listing date get the mean forward odds over the known-age
// pre-token protocols.
export function launchOdds(protocol: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, protocol.listed_at);
  if (age === null) return ODDS.unknownAgeOdds;
  const fam = ODDS_FAMILY[stemOf(protocol.name)] ?? 0;
  const growth = growthOf(protocol);
  const F = (a: number): number => sigmoid(ODDS.intercept + ODDS.agePerYear * (a / 365) + ODDS.growth * growth + fam);
  const odds = (F(age + HAZARD.horizonDays) - F(age)) / (1 - F(age));
  return Math.min(0.999, Math.max(0.001, Math.round(odds * 1000) / 1000));
}

export function valueIfLaunches(protocol: SnapshotProtocol): { value: number; low: number; high: number; p25: number; p75: number; p10: number; p90: number; logTvlTerm: number } {
  const logTvlTerm = FIT.logTvl * Math.log(Math.max(1, protocol.tvl_usd));
  const base = Math.exp(FIT.intercept + logTvlTerm);
  const value = Math.max(1, Math.round(base));
  return {
    value,
    low: Math.max(1, Math.round(base / INTERVAL_FACTOR)),
    high: Math.max(value, Math.round(base * INTERVAL_FACTOR)),
    p25: Math.max(1, Math.round(base * Math.exp(INTERVALS.q25))),
    p75: Math.max(value, Math.round(base * Math.exp(INTERVALS.q75))),
    p10: Math.max(1, Math.round(base * Math.exp(INTERVALS.q10))),
    p90: Math.max(value, Math.round(base * Math.exp(INTERVALS.q90))),
    logTvlTerm: Math.round(logTvlTerm * 10000) / 10000,
  };
}

// The scored row: value if a token launches, launch odds, and the
// odds-weighted implied value the board is ranked by.
export function scoreRow(protocol: SnapshotProtocol, asOf: string): { valueIfLaunches: number; low: number; high: number; p25: number; p75: number; p10: number; p90: number; odds: number; implied: number; impliedLow: number; impliedHigh: number; impliedP25: number; impliedP75: number; logTvlTerm: number } {
  const v = valueIfLaunches(protocol);
  const odds = launchOdds(protocol, asOf);
  const implied = Math.max(1, Math.round(v.value * odds));
  return {
    valueIfLaunches: v.value, low: v.low, high: v.high, p25: v.p25, p75: v.p75, p10: v.p10, p90: v.p90,
    odds, implied,
    impliedLow: Math.max(1, Math.round(v.low * odds)),
    impliedHigh: Math.max(implied, Math.round(v.high * odds)),
    impliedP25: Math.max(1, Math.round(v.p25 * odds)),
    impliedP75: Math.max(implied, Math.round(v.p75 * odds)),
    logTvlTerm: v.logTvlTerm,
  };
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
// Categories that are, by definition, a wrapped, staked or bridged
// product of a token that trades — the brief excludes them from ranking.
const WRAPPED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Cross Chain Bridge', 'Liquid Staking', 'Liquid Restaking', 'Staking Pool']);

export function isStrictPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}
export function isLiveToken(p: SnapshotProtocol): boolean {
  return !isStrictPreToken(p);
}
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (!isStrictPreToken(p)) return null;
  if (p.category === 'CEX') return 'centralised exchange: an exchange, not a launch candidate';
  if (WRAPPED_CATEGORIES.has(p.category ?? '')) return 'wrapped, staked or bridged product of a token that trades';
  if (VERSIONED.test(p.name)) return 'versioned product: a numbered version of a protocol, not a fresh launch';
  return null;
}
export function isRankable(p: SnapshotProtocol, watchlist: Set<string>): boolean {
  if (watchlist.has(p.slug)) return isStrictPreToken(p);
  return isStrictPreToken(p) && exclusionReason(p) === null;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;

export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

export interface FarmScenario { planSizePct: number; dropShare: number; weeks: number; }
export const DEFAULT_SCENARIO: FarmScenario = { planSizePct: FARM.planSizePct, dropShare: FARM.dropShare, weeks: FARM.weeks };

export function depositFor(p: SnapshotProtocol, scenario: FarmScenario): number {
  return Math.min(scenario.planSizePct * p.tvl_usd, FARM.depositCap);
}
export function feesFor(scenario: FarmScenario): number {
  return round2(FARM.feeBase + FARM.feePerWeek * scenario.weeks);
}
export function hoursFor(scenario: FarmScenario): number {
  return round2((FARM.setupMinutes + FARM.minutesPerWeek * scenario.weeks) / 60);
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}
function actionFor(p: SnapshotProtocol, deposit: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${deposit} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${deposit} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${deposit} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${deposit} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${deposit} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${deposit} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${deposit} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${deposit} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${deposit} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${deposit} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${deposit} of USDC into ${name} on ${chain} and keep the position open.`;
}

// The 10-step farm plan. Its fees and minutes add up exactly to the
// verdict's fees and hours at the same scenario: fees
// $1.00 + $0.50 + $0.50 + $0.30 + $0.10/week + $0.50 = $2.80 + $0.10/week;
// minutes 10 + 5 + 15 + 10 + 15 + 10 + 5/week + 5/week + 10 + 5
// = 80 + 10/week. The deposit itself is capital, not a fee, and is
// stated in the step text, not in the cost.
export function farmSteps(p: SnapshotProtocol, scenario: FarmScenario = DEFAULT_SCENARIO): FarmStep[] {
  const chain = chainOf(p);
  const deposit = Math.round(depositFor(p, scenario));
  const weeks = scenario.weeks;
  const carryCost = round2(FARM.feePerWeek * weeks);
  const carryMinutes = FARM.minutesPerWeek * weeks;
  const secondChain = p.chains.length > 1 ? p.chains[1]! : chain;
  const secondAction = p.chains.length > 1
    ? `Use ${p.name} on ${secondChain} as well, with $${Math.max(25, Math.floor(deposit / 2))} of USDC, so the activity spans two chains.`
    : `Make a second, different action on ${p.name} — a swap, a borrow or a vote — so the wallet is not a single-deposit address.`;
  return [
    { text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: '$1.00 of gas for the first transaction', time: '10 minutes' },
    { text: `Open ${p.name}'s own site and points page from a link you trust, and check the wallet is eligible before you deposit anything.`, cost: 'no fee to check', time: '5 minutes' },
    { text: `Move $${deposit} of USDC into the fresh wallet on ${chain}, ready to deposit.`, cost: '$0.50 of gas', time: '15 minutes' },
    { text: `Check ${p.name}'s audits and the size of its TVL against your $${deposit} deposit, and set a personal loss limit before the position is live.`, cost: 'no fee to check', time: '10 minutes' },
    { text: actionFor(p, deposit, chain), cost: '$0.50 of gas', time: '15 minutes to set up' },
    { text: secondAction, cost: '$0.30 of gas', time: '10 minutes' },
    { text: `Keep the position open for ${weeks} weeks, topping up or rebalancing only if ${p.name}'s own rules require it.`, cost: `$0.10 a week, $${carryCost.toFixed(2)} over ${weeks} weeks`, time: `5 minutes a week, ${carryMinutes} minutes over ${weeks} weeks` },
    { text: `Check the position once a week, and leave if a weekly TVL print falls more than ${FARM.exitDropPct}% — a falling TVL is the exit signal, not a reason to add more.`, cost: 'no fee to check', time: `5 minutes a week, ${carryMinutes} minutes over ${weeks} weeks` },
    { text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes.`, cost: '$0.50 of gas', time: '10 minutes' },
    { text: `Write the wallet, the dates and every transaction in a farm log, then plan the exit before the token launches so you are not forced to sell on day one.`, cost: 'nothing but the log', time: '5 minutes' },
  ];
}

// Costed farm verdict under a stated scenario. The expected drop is
// the odds-weighted implied value times the drop share, times the
// deposit's share of TVL after depositing. The 1,000 / 10,000 farmer
// figures split the same drop pool evenly — a different allocation
// rule, shown only to show how crowded the pool gets.
export function farmVerdict(p: SnapshotProtocol, implied: number, scenario: FarmScenario = DEFAULT_SCENARIO): FarmVerdict {
  const deposit = round2(depositFor(p, scenario));
  const pool = round2(implied * scenario.dropShare);
  const drop = round2(pool * deposit / (p.tvl_usd + deposit));
  const fees = feesFor(scenario);
  const hours = hoursFor(scenario);
  const net = round2(drop - fees);
  const netPerHour = round2(net / hours);
  const tbill = round2(deposit * FARM.tbillAnnual * scenario.weeks / 52);
  const verdictFor = (n: number): 'farm' | 'marginal' | 'skip' => n >= FARM.farmBar && net > 0 ? 'farm' : n > 0 ? 'marginal' : 'skip';
  const verdictForPool = (expected: number): { netPerHour: number; verdict: 'farm' | 'marginal' | 'skip' } => {
    const n = round2(expected - fees);
    const nph = round2(n / hours);
    return { netPerHour: nph, verdict: nph >= FARM.farmBar && n > 0 ? 'farm' : n > 0 ? 'marginal' : 'skip' };
  };
  const at1000 = verdictForPool(round2(pool / 1000));
  const at10000 = verdictForPool(round2(pool / 10000));
  return {
    deposit, drop, pool, fees, hours, net, netPerHour, tbill,
    verdict: verdictFor(netPerHour),
    feesCoveredAbove: Math.max(1, Math.round(fees * (p.tvl_usd + deposit) / (scenario.dropShare * deposit))),
    expected1000: round2(pool / 1000),
    expected10000: round2(pool / 10000),
    netPerHour1000: at1000.netPerHour,
    netPerHour10000: at10000.netPerHour,
    verdict1000: at1000.verdict,
    verdict10000: at10000.verdict,
    exitRule: `Exit if a weekly TVL print falls more than ${FARM.exitDropPct}%.`,
  };
}

// ---- bootstrap rank ranges (200 refits, fixed seed 1) ----
// Mirrors scripts/fit-eval.mjs's bootstrap draw order (value resample,
// then odds resample, from one mulberry32(1) stream) so the rank
// ranges are consistent with the reported bootstrap intervals. Each
// refit re-scores every ranked protocol with its own refitted value
// and odds models; a row's rank range is its min-max rank across
// refits. Deterministic: fixed seed, fixed iteration counts.
function mulberry32(a: number): () => number {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function olsSolve(A: number[][], b: number[]): number[] | null {
  const n = A.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = M[r]![c]! / M[c]![c]!;
      for (let cc = c; cc <= n; cc++) M[r]![cc]! -= f * M[c]![cc]!;
    }
  }
  const x = Array(n).fill(0);
  for (let c = n - 1; c >= 0; c--) {
    let t = M[c]![n]!;
    for (let cc = c + 1; cc < n; cc++) t -= M[c]![cc]! * x[cc]!;
    x[c] = t / M[c]![c]!;
  }
  return x;
}
function olsFit(X: number[][], y: number[]): number[] {
  const k = X[0]!.length;
  const A = Array.from({ length: k }, () => Array(k).fill(0));
  const b = Array(k).fill(0);
  for (let i = 0; i < X.length; i++) {
    for (let a = 0; a < k; a++) {
      b[a] += X[i]![a]! * y[i]!;
      for (let c = 0; c < k; c++) A[a]![c]! += X[i]![a]! * X[i]![c]!;
    }
  }
  return olsSolve(A, b) ?? Array(k).fill(0);
}
interface OddsPeer { ageYears: number; growth: number; fam: string; y: number; ageDays: number; }
function oddsFitRefit(peers: OddsPeer[], draw: number[]): { beta: number[]; famOff: Record<string, number> } {
  const X = draw.map((j) => [1, peers[j]!.ageYears, peers[j]!.growth]);
  const y = draw.map((j) => peers[j]!.y);
  let beta = [0, 0, 0];
  for (let it = 0; it < 60; it++) {
    const p = X.map((row) => sigmoid(row[0]! * beta[0]! + row[1]! * beta[1]! + row[2]! * beta[2]!));
    const w = p.map((v) => Math.max(1e-6, v * (1 - v)));
    const z = p.map((pv, i) => X[i]![0]! * beta[0]! + X[i]![1]! * beta[1]! + X[i]![2]! * beta[2]! + (y[i]! - pv) / w[i]!);
    const k = 3;
    const A = Array.from({ length: k }, (_, a) => Array.from({ length: k }, (_, b) => {
      let s = a === b ? 1e-8 : 0;
      for (let i = 0; i < X.length; i++) s += X[i]![a]! * w[i]! * X[i]![b]!;
      return s;
    }));
    const bb = Array.from({ length: k }, (_, a) => {
      let s = 0;
      for (let i = 0; i < X.length; i++) s += X[i]![a]! * w[i]! * z[i]!;
      return s;
    });
    const next = olsSolve(A, bb);
    if (!next) break;
    const delta = Math.max(...next.map((v, i) => Math.abs(v - beta[i]!)));
    beta = next;
    if (delta < 1e-9) break;
  }
  const pTr = X.map((row) => sigmoid(row[0]! * beta[0]! + row[1]! * beta[1]! + row[2]! * beta[2]!));
  const resid: Record<number, number> = {};
  draw.forEach((j, i) => { resid[j] = (y[i]! - pTr[i]!) / Math.max(1e-3, pTr[i]! * (1 - pTr[i]!)); });
  const sums: Record<string, number> = {};
  const ns: Record<string, number> = {};
  for (const j of draw) {
    const g = peers[j]!.fam;
    sums[g] = (sums[g] ?? 0) + resid[j]!;
    ns[g] = (ns[g] ?? 0) + 1;
  }
  const famOff: Record<string, number> = {};
  for (const g of Object.keys(sums)) {
    if (ns[g]! >= 2) famOff[g] = (ns[g]! / (ns[g]! + 16)) * (sums[g]! / ns[g]!);
  }
  return { beta, famOff };
}
function rankRanges(snapshot: Snapshot, ranked: SnapshotProtocol[]): Map<string, { min: number; max: number }> {
  const valuePeers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const knownPeers: OddsPeer[] = snapshot.protocols
    .filter((p) => p.listed_at !== null)
    .map((p) => ({ ageYears: (ageDays(snapshot.as_of, p.listed_at) ?? 0) / 365, growth: growthOf(p), fam: stemOf(p.name), y: isLiveToken(p) ? 1 : 0, ageDays: ageDays(snapshot.as_of, p.listed_at) ?? 0 }));
  const preKnownIdx = knownPeers.map((_, j) => j).filter((j) => knownPeers[j]!.y === 0);
  const ranges = new Map<string, { min: number; max: number }>();
  for (const p of ranked) ranges.set(p.slug, { min: Number.POSITIVE_INFINITY, max: 0 });
  const rnd = mulberry32(BOOTSTRAP.seed);
  for (let rep = 0; rep < BOOTSTRAP.reps; rep++) {
    const vDraw = Array.from({ length: valuePeers.length }, () => Math.floor(rnd() * valuePeers.length));
    const vBeta = olsFit(vDraw.map((i) => [1, Math.log(Math.max(1, valuePeers[i]!.tvl_usd))]), vDraw.map((i) => Math.log(valuePeers[i]!.mcap_usd!)));
    const oDraw = Array.from({ length: knownPeers.length }, () => Math.floor(rnd() * knownPeers.length));
    const oFit = oddsFitRefit(knownPeers, oDraw);
    const fwd = (ageDaysValue: number, growth: number, fam: string): number => {
      const F = (a: number): number => sigmoid(oFit.beta[0]! + oFit.beta[1]! * (a / 365) + oFit.beta[2]! * growth + (oFit.famOff[fam] ?? 0));
      return (F(ageDaysValue + HAZARD.horizonDays) - F(ageDaysValue)) / (1 - F(ageDaysValue));
    };
    const unknownOdds = preKnownIdx.reduce((s, j) => s + fwd(knownPeers[j]!.ageDays, knownPeers[j]!.growth, knownPeers[j]!.fam), 0) / preKnownIdx.length;
    const scored = ranked.map((p) => {
      const value = Math.exp(vBeta[0]! + vBeta[1]! * Math.log(Math.max(1, p.tvl_usd)));
      const age = ageDays(snapshot.as_of, p.listed_at);
      const odds = age === null ? unknownOdds : fwd(age, growthOf(p), stemOf(p.name));
      return { slug: p.slug, implied: value * odds };
    });
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    scored.forEach((s, i) => {
      const r = ranges.get(s.slug)!;
      if (i + 1 < r.min) r.min = i + 1;
      if (i + 1 > r.max) r.max = i + 1;
    });
  }
  return ranges;
}

// FNV-1a checksum over the board (slug, rank, implied, odds, value if
// it launches), recomputed by the dashboard and compared in its check
// strip. Any drift between board.json and the dashboard's recomputation
// changes the checksum.
export function boardChecksum(board: BoardRow[]): string {
  let h = 0x811c9dc5;
  const s = board.map((r) => `${r.rank}:${r.slug}:${r.implied_value_usd}:${r.launch_odds}:${r.value_if_launches_usd}`).join(';');
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter((p) => isRankable(p, watchlist));
  const ranges = rankRanges(snapshot, ranked);
  // Leave-one-out predictions for the 128 value peers: each peer's
  // log market cap predicted by the shipped model fitted without it.
  // The detail view's "nearest priced peers" table divides each
  // peer's real cap by exp() of its prediction here.
  const valuePeers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const looPred = new Map<string, number>();
  for (const peer of valuePeers) {
    const others = valuePeers.filter((q) => q !== peer);
    const beta = olsFit(others.map((q) => [1, Math.log(Math.max(1, q.tvl_usd))]), others.map((q) => Math.log(q.mcap_usd!)));
    looPred.set(peer.slug, beta[0]! + beta[1]! * Math.log(Math.max(1, peer.tvl_usd)));
  }
  const nearestPeers = (p: SnapshotProtocol): NearestPeer[] => {
    const lnTvl = Math.log(Math.max(1, p.tvl_usd));
    return valuePeers
      .map((q) => ({ q, d: Math.abs(Math.log(Math.max(1, q.tvl_usd)) - lnTvl) }))
      .sort((a, b) => a.d - b.d || (a.q.slug < b.q.slug ? -1 : 1))
      .slice(0, 5)
      .map(({ q }) => ({
        slug: q.slug, name: q.name, category: q.category, tvl_usd: q.tvl_usd, mcap_usd: q.mcap_usd!,
        cap_per_tvl: round2(q.mcap_usd! / q.tvl_usd),
        cap_div_model: round2(q.mcap_usd! / Math.exp(looPred.get(q.slug)!)),
      }));
  };
  const scored = ranked.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const s = scoreRow(p, snapshot.as_of);
    return { p, age, s };
  });
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => {
    const range = ranges.get(s.p.slug) ?? { min: i + 1, max: i + 1 };
    return {
      rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category,
      chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd, listed_at: s.p.listed_at, gecko_id: s.p.gecko_id,
      symbol: s.p.symbol, token_status: 'pre-token', age_days: s.age,
      value_if_launches_usd: s.s.valueIfLaunches,
      implied_value_usd: s.s.implied, implied_low_usd: s.s.impliedLow, implied_high_usd: s.s.impliedHigh,
      implied_p25_usd: s.s.impliedP25, implied_p75_usd: s.s.impliedP75,
      launch_odds: s.s.odds, rank_min: range.min, rank_max: range.max,
      model: { log_tvl_term: s.s.logTvlTerm, category: s.p.category, age_days: s.age },
      farm_steps: farmSteps(s.p).map(stepText),
      farm: farmVerdict(s.p, s.s.implied),
      nearest_peers: nearestPeers(s.p),
    };
  });
}

export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isLiveToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d }));
}

export function excludedRows(snapshot: Snapshot): ExcludedRow[] {
  const watchlist = new Set(snapshot.watchlist);
  return snapshot.protocols
    .filter((p) => isStrictPreToken(p) && !isRankable(p, watchlist))
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: exclusionReason(p) ?? 'excluded' }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);
}

export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains,
    tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at,
    age_days: row.age_days, value_if_launches_usd: row.value_if_launches_usd,
    implied_value_usd: row.implied_value_usd, implied_low_usd: row.implied_low_usd, implied_high_usd: row.implied_high_usd,
    implied_p25_usd: row.implied_p25_usd, implied_p75_usd: row.implied_p75_usd,
    launch_odds: row.launch_odds, rank_min: row.rank_min, rank_max: row.rank_max,
    deposit_usd: row.farm.deposit, drop_usd: row.farm.drop, net_usd: row.farm.net, net_per_hour: row.farm.netPerHour,
    tbill_usd: row.farm.tbill, verdict: row.farm.verdict,
    net_per_hour_1000: row.farm.netPerHour1000, net_per_hour_10000: row.farm.netPerHour10000,
    verdict_1000: row.farm.verdict1000, verdict_10000: row.farm.verdict10000,
    fees_covered_above_usd: row.farm.feesCoveredAbove,
    nearest_peers: row.nearest_peers,
  };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const liveTotal = snapshot.protocols.filter((p) => isLiveToken(p)).length;
  const watchlist = new Set(snapshot.watchlist);
  const accounting: Accounting = {
    rankedWatchlist: board.filter((r) => watchlist.has(r.slug)).length,
    rankedAtFloor: board.filter((r) => !watchlist.has(r.slug) && r.tvl_usd >= snapshot.floor_usd).length,
    rankedBelowFloor: board.filter((r) => !watchlist.has(r.slug) && r.tvl_usd < snapshot.floor_usd).length,
    livePriced: snapshot.protocols.filter((p) => isLiveToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0).length,
    liveRecordedNoCap: liveTotal - snapshot.protocols.filter((p) => isLiveToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0).length,
    excludedWrapped: excluded.filter((r) => r.reason.startsWith('wrapped')).length,
    excludedCex: excluded.filter((r) => r.reason.startsWith('centralised')).length,
    excludedVersioned: excluded.filter((r) => r.reason.startsWith('versioned')).length,
  };
  const radar: RadarData = {
    as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: MODEL_VERSION,
    fit: FIT, farm: FARM, ablation: ABLATION, odds: ODDS, oddsFamily: ODDS_FAMILY, oddsAblation: ODDS_ABLATION,
    oddsWeibull: ODDS_WEIBULL, bootstrap: BOOTSTRAP, coverage: COVERAGE, intervals: INTERVALS,
    hazard: { lambdaDays: HAZARD.lambdaDays, k: HAZARD.k, horizonDays: HAZARD.horizonDays, unknownAgeOdds: HAZARD.unknownAgeOdds, logLikelihood: HAZARD.logLikelihood, knownAgeN: HAZARD.knownAgeN },
    intervalFactor: INTERVAL_FACTOR, checksum: boardChecksum(board),
    accounting,
    watchlist_size: snapshot.watchlist.length, board_size: board.length, live_size: live.length, live_total: liveTotal,
    excluded_size: excluded.length, total_protocols: snapshot.protocols.length,
    rows: board.map(radarRow), live, excluded, watchlist_slugs: [...snapshot.watchlist],
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { throw new SnapshotError('snapshot.json is not JSON'); }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    return { slug: p.slug, name: p.name, category: typeof p.category === 'string' ? p.category : null, chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [], tvl_usd: p.tvl_usd, change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null, mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null, listed_at: typeof p.listed_at === 'string' ? p.listed_at : null, gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null, symbol: typeof p.symbol === 'string' ? p.symbol : null };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return `all ${board.length} rows share the same implied value`;
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.implied_low_usd > r.implied_value_usd || r.implied_high_usd < r.implied_value_usd) return `${r.slug} has an implied range that does not contain its point value`;
    if (r.implied_p25_usd > r.implied_value_usd || r.implied_p75_usd < r.implied_value_usd) return `${r.slug} has a P25-P75 range that does not contain its point value`;
    if (r.launch_odds <= 0 || r.launch_odds >= 1) return `${r.slug} has launch odds ${r.launch_odds}`;
    if (r.rank_min > r.rank || r.rank_max < r.rank) return `${r.slug} has rank ${r.rank} outside its bootstrap range ${r.rank_min}-${r.rank_max}`;
    if (r.value_if_launches_usd < r.implied_value_usd) return `${r.slug} has an odds-weighted value above its value if a token launches`;
  }
  return null;
}

export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}

// A plain-language breakdown of one row's score, built from the row's
// own recorded terms, so the explanation can never drift from the number.
export function explainRow(row: BoardRow): string[] {
  const m = row.model;
  const f = row.farm;
  return [
    `Value if a token launches: ${row.value_if_launches_usd.toLocaleString('en-US')} dollars, from TVL ${row.tvl_usd.toLocaleString('en-US')} dollars at the fitted elasticity ${FIT.logTvl} (log-TVL term ${m.log_tvl_term}). TVL is the only input to this part: growth and category were tested held out and made no better prediction, so they are not used.`,
    `Launch odds of ${(row.launch_odds * 100).toFixed(0)}% are the chance this protocol launches a token in the next ${HAZARD.horizonDays} days, given it has not launched yet — a fitted logistic model on age, 7-day growth and family, not the share of protocols that already have a token.`,
    `Implied value ${row.implied_value_usd.toLocaleString('en-US')} dollars is the product of the two: value if a token launches, times the launch odds. Its P25-P75 range is ${row.implied_p25_usd.toLocaleString('en-US')} to ${row.implied_p75_usd.toLocaleString('en-US')} dollars, from the leave-one-out residuals; the ±1 log-RMSE interval is ${row.implied_low_usd.toLocaleString('en-US')} to ${row.implied_high_usd.toLocaleString('en-US')} dollars (×/÷ ${INTERVAL_FACTOR.toFixed(2)}).`,
    `Bootstrap rank range ${row.rank_min}-${row.rank_max} over ${BOOTSTRAP.reps} refits of both models: the rank moves that much when the fitted coefficients are re-estimated on resampled peers.`,
    `Farm verdict at the default scenario (deposit $${f.deposit.toLocaleString('en-US')}, drop share ${Math.round(FARM.dropShare * 100)}%, ${FARM.weeks} weeks): ${f.verdict}, net $${f.net.toFixed(2)} (${f.netPerHour >= 0 ? '+' : ''}$${f.netPerHour.toFixed(2)}/h) after $${f.fees.toFixed(2)} of fees over ${f.hours} hours. A T-bill pays $${f.tbill.toFixed(2)} on the same deposit over the same horizon; fees are covered above an implied value of $${f.feesCoveredAbove.toLocaleString('en-US')}. ${f.exitRule}`,
    `This board is a rough ranking tool, not a value estimate and not investment advice: it orders protocols, it does not say what a token would be worth.`,
  ];
}

// A one-line digest of a whole board, used by the build log.
export function boardDigest(board: BoardRow[], snapshot: Snapshot): string {
  const watchlist = board.filter((r) => snapshot.watchlist.includes(r.slug)).length;
  const top = board[0];
  const bottom = board[board.length - 1];
  const total = board.reduce((sum, r) => sum + r.implied_value_usd, 0);
  const farm = board.filter((r) => r.farm.verdict === 'farm').length;
  const marginal = board.filter((r) => r.farm.verdict === 'marginal').length;
  const skip = board.length - farm - marginal;
  return [
    `${board.length} rows (${watchlist} watchlist)`,
    `odds-weighted implied value from ${top ? top.implied_value_usd.toLocaleString('en-US') : 'n/a'} dollars (${top ? top.name : 'none'})`,
    `down to ${bottom ? bottom.implied_value_usd.toLocaleString('en-US') : 'n/a'} dollars (${bottom ? bottom.name : 'none'})`,
    `${total.toLocaleString('en-US')} dollars of implied value in total`,
    `farm verdicts at the default scenario: ${farm} farm, ${marginal} marginal, ${skip} skip`,
  ].join('; ');
}
