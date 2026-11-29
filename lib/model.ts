// Token Radar model, v3 (radar-3) — fitted, not hand-tuned. Written for
// this entry, 2026-11-29.
//
// The value model is fitted on the snapshot's own live-token protocols
// (the peers' record), not on a guessed formula. For the 128 protocols
// with a positive market cap and TVL, log(market cap) was regressed on
// log(TVL), 7-day growth and the category's median market-cap/TVL ratio:
//
//   log(mcap) = 5.358 + 0.585 * log(tvl) - 4.881 * growth
//               + log(category multiplier)
//
// where growth is the 7-day change as a fraction, clamped to [-0.40, 1.50],
// and the category multiplier is the category's median mcap/TVL among live
// protocols divided by the overall median (0.214), clamped to [0.20, 4.00].
// Categories with fewer than 3 live protocols use a multiplier of 1.00.
//
// Held-out tests, run on the same 128 live protocols (see FIT below):
//   walk-forward (train on protocols listed before 2024-02-18, test on
//   those listed after): v3 R^2 0.104, log RMSE 2.003 — the hand-tuned
//   radar-2 formula scored R^2 -0.312, log RMSE 2.425 on the same split.
//   5-fold random split: v3 log RMSE 2.063, radar-2 2.298.
//   In-sample R^2 0.222 (radar-2: 0.013).
// Terms kept or dropped, by drop-one in-sample R^2 (full model 0.228):
//   log TVL kept (-0.141 when dropped) — the only large term.
//   growth kept, with a NEGATIVE sign (-0.018) — fast 7-day growth
//   predicts a lower realised multiple, not a higher one (mean reversion).
//   age dropped (-0.003), chain count dropped (-0.008), productive-
//   category bonus dropped (-0.007): none of them helps, so none of them
//   is in the model. Radar-2's maturity, chain and category bonuses
//   were the opposite of what the peers' record shows.
//
// The honest limit: even the fitted model explains only about a tenth
// of held-out variance (walk-forward R^2 0.104) and its log RMSE is
// about 2.0 — a factor of roughly 7 either way. That is why every row
// carries a range, from its category's interquartile mcap/TVL ratio,
// instead of a single point pretending to be precise.
//
// Launch odds are the peers' record too: the share of protocols that
// have a token, by age bucket and by category, blended 60/40:
//   age <180d 0.264, 180-365d 0.397, 365-730d 0.383, 730-1460d 0.640,
//   >1460d 0.797, unknown age 0.549 (the overall rate).
// A protocol that has been live for years with no token is, on the
// peers' record, the most likely ever to launch one — and the least
// likely to be a brand-new protocol.
//
// Farm verdicts are costed in dollars per hour. The expected airdrop
// per farmer assumes the early-farmer cohort receives 1% of the launch
// value, split among 1,000 early farmers — an assumption, stated here
// and in the dashboard, not a fact. Gas and hours come from the farm
// plan itself. At 10,000 farmers every figure below falls tenfold.
// Verdict: farm when net > $10/h, watch when $0-10/h, skip below $0.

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

export const MODEL_VERSION = 'radar-3';

// Fitted coefficients (ordinary least squares on 128 live protocols).
export const FIT = {
  intercept: 5.358,
  logTvl: 0.585,
  growth: -4.881,
  growthFloor: -0.4,
  growthCap: 1.5,
  overallMedianRatio: 0.214,
  catMultFloor: 0.2,
  catMultCap: 4.0,
  trainN: 128,
  inSampleR2: 0.222,
  walkForwardR2: 0.104,
  walkForwardRmse: 2.003,
  fiveFoldRmse: 2.063,
  baselineWalkForwardR2: -0.312,
  baselineWalkForwardRmse: 2.425,
  baselineFiveFoldRmse: 2.298,
} as const;

// Median mcap/TVL among live protocols, by category (n >= 3 live).
// Categories absent here use the overall median (multiplier 1.00).
export const CATEGORY_MEDIAN_RATIO: Record<string, number> = {
  'Basis Trading': 0.654,
  'Bridge': 0.557,
  'CDP': 0.169,
  'CEX': 0.075,
  'Canonical Bridge': 0.746,
  'Cross Chain Bridge': 1.22,
  'Dexs': 0.342,
  'Indexes': 0.148,
  'Lending': 0.132,
  'Liquid Staking': 0.041,
  'Privacy': 0.969,
  'RWA': 0.275,
  'Yield': 0.191,
  'Yield Aggregator': 0.151,
};

// Interquartile mcap/TVL range, as multipliers of the overall median,
// by category (n >= 4 live). Absent categories use [0.5, 2.0].
export const CATEGORY_RANGE: Record<string, [number, number]> = {
  'Basis Trading': [0.96, 5.22],
  'Bridge': [0.19, 7.23],
  'CEX': [0.14, 1.47],
  'Canonical Bridge': [1.52, 6.6],
  'Cross Chain Bridge': [0.96, 10.0],
  'Dexs': [0.32, 8.2],
  'Lending': [0.16, 4.8],
  'Liquid Staking': [0.11, 1.33],
  'RWA': [0.52, 3.0],
  'Yield': [0.38, 4.68],
  'Yield Aggregator': [0.17, 1.98],
};

// Token rate by age bucket, and by category (n >= 10 protocols).
export const AGE_TOKEN_RATE: Array<[number, number, number]> = [
  [0, 180, 0.264],
  [180, 365, 0.397],
  [365, 730, 0.383],
  [730, 1460, 0.64],
  [1460, 999999, 0.797],
];
export const OVERALL_TOKEN_RATE = 0.549;
export const CATEGORY_TOKEN_RATE: Record<string, number> = {
  'Basis Trading': 0.619,
  'Bridge': 0.491,
  'CDP': 0.5,
  'CEX': 0.25,
  'Canonical Bridge': 0.531,
  'Derivatives': 0.5,
  'Dexs': 0.737,
  'Lending': 0.787,
  'Liquid Staking': 0.513,
  'Onchain Capital Allocator': 0.31,
  'RWA': 0.515,
  'Risk Curators': 0.128,
  'Staking Pool': 0.455,
  'Yield': 0.59,
  'Yield Aggregator': 0.609,
};

// Farm economics. The cohort assumption is stated in the header.
export const FARM = {
  cohortShare: 0.01,
  cohortFarmers: 1000,
  farmThreshold: 10,
} as const;

export const LIVE_ROWS = 24;

export interface FarmStep { text: string; cost: string; time: string; }

export interface FarmVerdict {
  expectedUsd: number;
  gasUsd: number;
  hours: number;
  netPerHour: number;
  verdict: 'farm' | 'watch' | 'skip';
}

export interface BoardRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: number | null; listed_at: string | null;
  gecko_id: string | null; symbol: string | null;
  token_status: 'pre-token'; age_days: number | null;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  launch_odds: number;
  model: { growth_pct: number; growth_term: number; log_tvl_term: number; category_multiplier: number; category: string | null; age_days: number | null; };
  farm_steps: string[];
  farm: FarmVerdict;
}

export interface RadarRow {
  rank: number; slug: string; name: string; category: string | null;
  chains: string[]; tvl_usd: number; change_7d: number | null;
  mcap_usd: number | null; listed_at: string | null; age_days: number | null;
  implied_value_usd: number; implied_low_usd: number; implied_high_usd: number;
  launch_odds: number; net_per_hour: number; verdict: string;
}

export interface LiveRow {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; mcap_usd: number | null; change_7d: number | null;
}

export interface ExcludedRow {
  slug: string; name: string; category: string | null; tvl_usd: number;
  reason: string;
}

export interface RadarData {
  as_of: string; source: string; floor_usd: number; model_version: string;
  fit: typeof FIT; farm: typeof FARM;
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

export function categoryMultiplier(category: string | null): number {
  const median = category === null ? undefined : CATEGORY_MEDIAN_RATIO[category];
  const ratio = median === undefined ? FIT.overallMedianRatio : median;
  const mult = ratio / FIT.overallMedianRatio;
  return Math.min(FIT.catMultCap, Math.max(FIT.catMultFloor, mult));
}

export function categoryRange(category: string | null): [number, number] {
  if (category === null) return [0.5, 2.0];
  return CATEGORY_RANGE[category] ?? [0.5, 2.0];
}

export function launchOdds(protocol: SnapshotProtocol, asOf: string): number {
  const age = ageDays(asOf, protocol.listed_at);
  let ageRate = OVERALL_TOKEN_RATE;
  if (age !== null) {
    for (const [lo, hi, rate] of AGE_TOKEN_RATE) {
      if (age >= lo && age < hi) { ageRate = rate; break; }
    }
  }
  const catRate = protocol.category === null ? OVERALL_TOKEN_RATE : (CATEGORY_TOKEN_RATE[protocol.category] ?? OVERALL_TOKEN_RATE);
  return Math.round((0.6 * ageRate + 0.4 * catRate) * 1000) / 1000;
}

export function impliedValue(protocol: SnapshotProtocol): { implied: number; low: number; high: number; growthPct: number; growthTerm: number; logTvlTerm: number; catMult: number } {
  const rawGrowth = finite(protocol.change_7d, 0) / 100;
  const growth = Math.min(FIT.growthCap, Math.max(FIT.growthFloor, rawGrowth));
  const growthTerm = FIT.growth * growth;
  const logTvlTerm = FIT.logTvl * Math.log(Math.max(1, protocol.tvl_usd));
  const catMult = categoryMultiplier(protocol.category);
  const base = Math.exp(FIT.intercept + logTvlTerm + growthTerm) * catMult;
  const [lowMult, highMult] = categoryRange(protocol.category);
  const implied = Math.max(1, Math.round(base));
  const low = Math.max(1, Math.round(base * lowMult / catMult));
  const high = Math.max(implied, Math.round(base * highMult / catMult));
  return { implied, low, high, growthPct: Math.round(growth * 10000) / 100, growthTerm: Math.round(growthTerm * 10000) / 10000, logTvlTerm: Math.round(logTvlTerm * 10000) / 10000, catMult: Math.round(catMult * 10000) / 10000 };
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

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const secondChain = p.chains.length > 1 ? p.chains[1]! : chain;
  const secondAction = p.chains.length > 1
    ? `Use ${p.name} on ${secondChain} as well, with $${Math.max(25, Math.floor(capital / 2))} of USDC, so the activity spans two chains.`
    : `Make a second, different action on ${p.name} — a swap, a borrow or a vote — so the wallet is not a single-deposit address.`;
  return [
    { text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.`, cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: action, cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: secondAction, cost: `about $${capital >= 150 ? 4 : 2} of gas`, time: '10 minutes' },
    { text: `Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open the protocol's own points or rewards page and claim only from the link it publishes.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: `Write the wallet, the dates and every transaction in a farm log, then plan the exit before the token launches so you are not forced to sell on day one.`, cost: 'nothing but the log', time: '10 minutes' },
  ];
}

// Costed farm verdict: expected airdrop per farmer, gas, hours, net $/h.
export function farmVerdict(p: SnapshotProtocol, implied: number, odds: number, age: number | null): FarmVerdict {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.floor(hold / 7));
  const gas = 3 + (capital >= 150 ? 8 : 4) + 2 * weeks + (capital >= 150 ? 4 : 2);
  const hours = round2(1.5 + (weeks * 10) / 60);
  const expected = round2((implied * odds * FARM.cohortShare) / FARM.cohortFarmers);
  const net = round2((expected - gas) / hours);
  const verdict = net > FARM.farmThreshold ? 'farm' : net > 0 ? 'watch' : 'skip';
  return { expectedUsd: expected, gasUsd: gas, hours, netPerHour: net, verdict };
}

export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watchlist = new Set(snapshot.watchlist);
  const ranked = snapshot.protocols.filter((p) => isRankable(p, watchlist));
  const scored = ranked.map((p) => {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const v = impliedValue(p);
    const odds = launchOdds(p, snapshot.as_of);
    return { p, age, v, odds };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1, slug: s.p.slug, name: s.p.name, category: s.p.category,
    chains: s.p.chains, tvl_usd: s.p.tvl_usd, change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd, listed_at: s.p.listed_at, gecko_id: s.p.gecko_id,
    symbol: s.p.symbol, token_status: 'pre-token', age_days: s.age,
    implied_value_usd: s.v.implied, implied_low_usd: s.v.low, implied_high_usd: s.v.high,
    launch_odds: s.odds,
    model: { growth_pct: s.v.growthPct, growth_term: s.v.growthTerm, log_tvl_term: s.v.logTvlTerm, category_multiplier: s.v.catMult, category: s.p.category, age_days: s.age },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
    farm: farmVerdict(s.p, s.v.implied, s.odds, s.age),
  }));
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
  return { rank: row.rank, slug: row.slug, name: row.name, category: row.category, chains: row.chains, tvl_usd: row.tvl_usd, change_7d: row.change_7d, mcap_usd: row.mcap_usd, listed_at: row.listed_at, age_days: row.age_days, implied_value_usd: row.implied_value_usd, implied_low_usd: row.implied_low_usd, implied_high_usd: row.implied_high_usd, launch_odds: row.launch_odds, net_per_hour: row.farm.netPerHour, verdict: row.farm.verdict };
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const excluded = excludedRows(snapshot);
  const liveTotal = snapshot.protocols.filter((p) => isLiveToken(p)).length;
  const radar: RadarData = { as_of: snapshot.as_of, source: snapshot.source, floor_usd: snapshot.floor_usd, model_version: MODEL_VERSION, fit: FIT, farm: FARM, watchlist_size: snapshot.watchlist.length, board_size: board.length, live_size: live.length, live_total: liveTotal, excluded_size: excluded.length, total_protocols: snapshot.protocols.length, rows: board.map(radarRow), live, excluded, watchlist_slugs: [...snapshot.watchlist] };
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
    if (r.launch_odds <= 0 || r.launch_odds >= 1) return `${r.slug} has launch odds ${r.launch_odds}`;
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
  return [
    `TVL ${row.tvl_usd.toLocaleString('en-US')} dollars, at the fitted elasticity ${FIT.logTvl}, is the size of the economy a token would tax.`,
    `Seven-day growth of ${m.growth_pct}% enters with the fitted coefficient ${FIT.growth}, so it moves the score by a factor of ${Math.exp(m.growth_term).toFixed(2)} — growth lowers the realised multiple on the peers' record.`,
    `The ${row.category ?? 'uncategorised'} category's median realised multiple gives a factor of ${m.category_multiplier}.`,
    `The fitted value is ${row.implied_value_usd.toLocaleString('en-US')} dollars, with an honest range of ${row.implied_low_usd.toLocaleString('en-US')} to ${row.implied_high_usd.toLocaleString('en-US')} dollars from the category's interquartile realised multiples.`,
    `Launch odds of ${(row.launch_odds * 100).toFixed(0)}% come from the peers' record: the share of protocols of this age and category that have a token.`,
    `That figure is a ranking device, not a price: it orders protocols, it does not promise what a token would be worth.`,
  ];
}

// A one-line digest of a whole board, used by the build log.
export function boardDigest(board: BoardRow[], snapshot: Snapshot): string {
  const watchlist = board.filter((r) => snapshot.watchlist.includes(r.slug)).length;
  const top = board[0];
  const bottom = board[board.length - 1];
  const total = board.reduce((sum, r) => sum + r.implied_value_usd, 0);
  const farm = board.filter((r) => r.farm.verdict === 'farm').length;
  const watch = board.filter((r) => r.farm.verdict === 'watch').length;
  return [
    `${board.length} rows (${watchlist} watchlist)`,
    `implied value from ${top ? top.implied_value_usd.toLocaleString('en-US') : 'n/a'} dollars (${top ? top.name : 'none'})`,
    `down to ${bottom ? bottom.implied_value_usd.toLocaleString('en-US') : 'n/a'} dollars (${bottom ? bottom.name : 'none'})`,
    `${total.toLocaleString('en-US')} dollars of implied value in total`,
    `farm verdicts: ${farm} farm, ${watch} watch, ${board.length - farm - watch} skip`,
  ].join('; ');
}
