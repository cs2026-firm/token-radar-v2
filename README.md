# token-radar-02

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-02/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-02/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**A rough ranking tool — not a value estimate, not investment advice.** Token Radar v2 ranks 199 pre-token protocols from a frozen DefiLlama snapshot by fitted implied launch value, covering all 40 watchlist protocols, and accounts for all 758 protocols in the snapshot — ranked, live-token, or excluded with a reason. "Implied value" is a fitted ordering score: it ranks protocols by the size of the economy a token would tax, on the peers' record. It does not say what a token would be worth.

## Run it

```sh
node main.ts --input snapshot.json --output out
```

The snapshot is the sealed DefiLlama protocol index from 2026-11-14 in the competition kit (`input/snapshot.json`). The build writes `board.json`, `data.js`, a copy of `dashboard/` and `screenshots/`, and `dossier.json` into the output directory. It needs Node 22.18 or later and nothing else — standard library only, no network.

## Reproduce the fit

```sh
node scripts/fit-eval.mjs --input snapshot.json
```

`scripts/fit-eval.mjs` reproduces every fitted number in `lib/model.ts` from the snapshot alone: the OLS coefficients, the category median mcap/TVL ratios, the in-sample R², the walk-forward and 5-fold held-out figures, the drop-one table, the radar-2 baseline on the same splits, and the Weibull launch-time fit. It is the source of truth — if it disagrees with `lib/model.ts`, `lib/model.ts` is wrong.

```sh
node scripts/fit-eval.mjs --input snapshot.json --check      # exit 1 if lib/model.ts has drifted from a fresh fit
node scripts/fit-eval.mjs --input snapshot.json --json > fit.json
node scripts/fit-eval.mjs --check-from fit.json              # same check against a saved run, no snapshot needed
```

The script also prints two extra blocks, now embedded in `lib/model.ts` as `STRICT` and `BOOTSTRAP` and shown on the dashboard next to the headline figures. **Strict held-out figures** take the category medians from the training rows only (the headline walk-forward and 5-fold figures reuse medians from all 128 protocols, so they are slightly optimistic): walk-forward R² −0.099 (log RMSE 2.219), 5-fold log RMSE 2.192, and the interval factor would be ×/÷ 9.20 instead of 7.41. **Bootstrap intervals** (2,000 resamples, fixed seed 1) show how much the evidence supports the model: walk-forward R² 95% CI [−0.468, 0.131], above zero in only 19% of resamples; log-TVL coefficient 95% CI [0.494, 0.817], above zero in 100%; growth coefficient 95% CI [−10.101, 1.304], negative in 93% of resamples — the negative growth sign is likely but its interval crosses zero, and the walk-forward R² is not distinguishable from zero on 48 test protocols. The headline numbers are what `lib/model.ts` embeds and the board uses; the strict figures are shown alongside them for honesty, not swapped in.

## How it scores

`implied = exp(5.358 + 0.585 x ln(tvl_usd) - 4.881 x clamp(change_7d, -0.40, 1.50)) x category multiplier`, where the category multiplier is the category's median market-cap/TVL among live protocols divided by the overall median 0.214, clamped to 0.20–4.00. The model is fitted on the 128 live-token protocols with a positive market cap and TVL. Walk-forward held-out R² 0.104 (log RMSE 2.003) against −0.312 for the hand-tuned radar-2 formula on the same split; 5-fold log RMSE 2.064 against 2.298; in-sample R² 0.222. Strict held-out figures, shown next to the headline ones on the dashboard: walk-forward R² −0.099 (log RMSE 2.219), 5-fold log RMSE 2.192 — the headline figures are slightly optimistic because they reuse category medians from all 128 protocols. Bootstrap (2,000 resamples, seed 1): walk-forward R² 95% CI [−0.468, 0.131], above zero in only 19% of resamples. Age, chain count and the productive-category bonus were tested and dropped — they do not help (drop-one from a full-model R² of 0.237: log TVL −0.181, growth −0.030, age −0.000, chains −0.012, productive bonus −0.001). Growth is kept with a negative sign: on the peers' record, fast 7-day growth predicts a lower realised multiple.

## The interval is the honest part

The walk-forward log RMSE is 2.003, so every implied value carries a ±1 log-RMSE prediction interval — the point divided and multiplied by 7.41, about a 68% interval. The interval is very wide because the model explains only about a tenth of held-out variance. The board shows it on every row rather than hiding it behind a precise-looking point.

## Launch odds are survival, not a share

Launch odds are the chance a protocol that has not launched yet launches within the next 365 days, from a Weibull survival curve fitted by maximum likelihood on the 645 protocols with a known listing date: `F(t) = 1 − exp(−(t / 1089.2) ^ 0.541)`, log-likelihood −416.1 (a logistic curve in log age scores −419.7 on the same data). A category hazard multiplier scales the survival curve; protocols with no listing date get 0.188, the mean forward odds over the known-age pre-token protocols. The fitted hazard falls with age (k < 1): going years without a token makes a launch in the next year less likely, not more — the opposite of the old reading, which counted the share of protocols of an age that already have a token and so rose with age because older protocols have had more time to launch.

Limits, stated plainly: the snapshot records no launch date, so a launch age is only known to be at or before the current age (live token) or after it (pre-token) — the fit is on current-status data. The snapshot holds only protocols that still had ≥ $5M TVL on 2026-11-14, so protocols that launched and died, or never reached the floor, are absent; the curve describes survivors in this index, not all protocols ever listed. The category multiplier is a proportional-hazards assumption, not a measurement per age band.

## Farm verdicts are scenarios

Farm verdicts assume the early-farmer cohort gets 1% of launch value, split among N early farmers. The board shows net $/h at 1,000 farmers (base case) and at 10,000 farmers (harsher scenario), the verdict under each (farm above $10/h, watch from $0, skip below $0), and the breakeven farmer count at the $10/h bar and at $0/h. A verdict is a scenario under that assumption, not a return. See `lib/model.ts` for the exact fit and `dashboard/app.js` for the dashboard's independent recomputation of the value, the interval, the odds and the farm scenarios.

---

<sub>Entered on [make.fun](https://make.fun/?ref=araetkn8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
