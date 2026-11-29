# token-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**A rough ranking tool — not a value estimate, not investment advice.** Token Radar ranks 199 pre-token protocols from a frozen DefiLlama snapshot, covering all 40 watchlist protocols, and accounts for all 758 protocols in the snapshot — ranked, live-token, or excluded with a reason. The ranking is by **TVL**: a leak-free held-out test showed it is the only signal that predicts market cap on the peers' record, and the two other terms an earlier version used (category and 7-day growth) did not help out of sample. "Implied value" is the fitted line `exp(6.965 + 0.522 x ln TVL)`; it gives the ranking a scale, it does not say what a token would be worth.

## Run it

```sh
node main.ts --input snapshot.json --output out
```

The snapshot is the sealed DefiLlama protocol index from 2026-11-14 in the competition kit (`input/snapshot.json`). The build writes `board.json`, `data.js`, a copy of `dashboard/` and `screenshots/`, and `dossier.json` into the output directory. It needs Node 22.18 or later and nothing else — standard library only, no network.

## Reproduce the fit

```sh
node scripts/fit-eval.mjs --input snapshot.json
```

`scripts/fit-eval.mjs` reproduces every fitted number in `lib/model.ts` from the snapshot alone: the OLS coefficients, the in-sample R², the walk-forward and 5-fold held-out figures, the strict ablation table, the bootstrap intervals, the radar-2 baseline on the same splits, and the Weibull launch-time fit. It is the source of truth — if it disagrees with `lib/model.ts`, `lib/model.ts` is wrong.

```sh
node scripts/fit-eval.mjs --input snapshot.json --check      # exit 1 if lib/model.ts has drifted from a fresh fit
node scripts/fit-eval.mjs --input snapshot.json --json > fit.json
node scripts/fit-eval.mjs --check-from fit.json              # same check against a saved run, no snapshot needed
```

The script prints the shipped model, a **strict ablation** (which terms earn their place held out, with category medians taken from the training rows only), bootstrap intervals, the launch-time fit, and the superseded radar-3 model for the record. `--check` compares 58 constants in `lib/model.ts` — coefficients, held-out figures, the ablation table, bootstrap intervals, the Weibull fit, the category hazard multipliers and the interval factor — with a fresh fit.

## How it scores

`implied = exp(6.965 + 0.522 x ln(tvl_usd))`, fitted by ordinary least squares on the 128 live-token protocols with a positive market cap and TVL. That is the whole model, so the board is ordered by TVL and the line only supplies a scale.

Held out, with nothing leaking from the test rows (walk-forward: train on the 47 protocols listed before 2024-02-18, test on the 48 after; 5-fold: fixed seed):

| model | walk-forward R² | walk-forward log RMSE | 5-fold log RMSE |
| --- | ---: | ---: | ---: |
| mean only (no skill) | −0.010 | 2.128 | 2.327 |
| **log TVL only (shipped)** | **0.017** | **2.099** | **2.093** |
| log TVL + category | −0.123 | 2.243 | 2.210 |
| log TVL + growth | 0.038 | 2.076 | 2.094 |
| log TVL + category + growth (radar-3) | −0.099 | 2.219 | 2.192 |

TVL cuts the 5-fold error from 2.327 to 2.093: it is a real signal. The category multiplier made held-out predictions worse (a median over a handful of protocols is noise), and 7-day growth added nothing — its coefficient's bootstrap 95% interval, −10.1 to 1.3, crossed zero — while together they could reorder the board by more than a hundred places. The hand-tuned radar-2 formula scored walk-forward R² −0.312. Age, chain count and a productive-category bonus were tested earlier and did not help either. radar-3's own headline held-out figures (walk-forward R² 0.104) were optimistic because they reused category medians computed on all 128 rows; computed strictly, radar-3 scored −0.099.

Honest limits: the shipped model's walk-forward R² of 0.017 has a bootstrap 95% interval of −0.270 to 0.232 on 48 test protocols, so it cannot be told apart from zero; the log-TVL coefficient's 95% interval is 0.341 to 0.683, positive in every resample. The target is the market cap of a token that already trades, applied to protocols that have not launched one, and the snapshot holds only protocols with at least $5M TVL on 2026-11-14.

## The interval is the honest part

The walk-forward log RMSE is 2.099, so every implied value carries a ±1 log-RMSE prediction interval — the point divided and multiplied by 8.16, about a 68% interval. It is very wide because the model is weak. The board shows it on every row rather than hiding it behind a precise-looking point.

## Launch odds are survival, not a share

Launch odds are the chance a protocol that has not launched yet launches within the next 365 days, from a Weibull survival curve fitted by maximum likelihood on the 645 protocols with a known listing date: `F(t) = 1 − exp(−(t / 1089.2) ^ 0.541)`, log-likelihood −416.1 (a logistic curve in log age scores −419.7 on the same data). A category hazard multiplier scales the survival curve; protocols with no listing date get 0.188, the mean forward odds over the known-age pre-token protocols. The fitted hazard falls with age (k < 1): going years without a token makes a launch in the next year less likely, not more — the opposite of the old reading, which counted the share of protocols of an age that already have a token and so rose with age because older protocols have had more time to launch.

Limits, stated plainly: the snapshot records no launch date, so a launch age is only known to be at or before the current age (live token) or after it (pre-token) — the fit is on current-status data. The snapshot holds only protocols that still had ≥ $5M TVL on 2026-11-14, so protocols that launched and died, or never reached the floor, are absent; the curve describes survivors in this index, not all protocols ever listed. The category multiplier is a proportional-hazards assumption, not a measurement per age band.

## Farm verdicts are scenarios

Farm verdicts assume the early-farmer cohort gets 1% of launch value, split among N early farmers. The board shows net $/h at 1,000 farmers (base case) and at 10,000 farmers (harsher scenario), the verdict under each (farm above $10/h, watch from $0, skip below $0), and the breakeven farmer count at the $10/h bar and at $0/h. A verdict is a scenario under that assumption, not a return. See `lib/model.ts` for the exact fit and `dashboard/app.js` for the dashboard's independent recomputation of the value, the interval, the odds and the farm scenarios.

---

<sub>Entered on [make.fun](https://make.fun/?ref=araetkn8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
