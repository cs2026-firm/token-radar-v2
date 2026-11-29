# token-radar-02

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-02/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/cs2026-firm/token-radar-02/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar v2 ranks 199 pre-token protocols from a frozen DefiLlama snapshot by fitted implied launch value, covering all 40 watchlist protocols, and accounts for all 758 protocols in the snapshot — ranked, live-token, or excluded with a reason. The value model is fitted on the 128 live-token protocols in the snapshot itself (log market cap on log TVL, 7-day growth and the category median), tested held-out two ways, with launch odds from the peers' record, an honest range on every value, and a farm plan costed in dollars per hour for each row.

## Run it

```sh
node main.ts --input snapshot.json --output out
```

The snapshot is the sealed DefiLlama protocol index from 2026-11-14 in the competition kit (`input/snapshot.json`). The build writes `board.json`, `data.js`, a copy of `dashboard/` and `screenshots/`, and `dossier.json` into the output directory. It needs Node 22.18 or later and nothing else — standard library only, no network.

## How it scores

`implied = exp(5.358 + 0.585 x ln(tvl_usd) - 4.881 x clamp(change_7d, -0.40, 1.50)) x category multiplier`, where the category multiplier is the category's median market-cap/TVL among live protocols divided by the overall median 0.214, clamped to 0.20–4.00. Walk-forward held-out R² 0.104 (log RMSE 2.003) against −0.312 for the hand-tuned radar-2 formula on the same split; 5-fold log RMSE 2.063 against 2.298. Age, chain count and the productive-category bonus were tested and dropped — they do not help. Growth is kept with a negative sign: on the peers' record, fast 7-day growth predicts a lower realised multiple. Launch odds blend the token rate by age bucket (60%) with the rate by category (40%). Farm verdicts assume the early-farmer cohort gets 1% of launch value, split among 1,000 farmers; at 10,000 farmers every $/h figure falls tenfold. See `lib/model.ts` for the exact fit and `dashboard/app.js` for the dashboard's independent recomputation.

---

<sub>Entered on [make.fun](https://make.fun/?ref=araetkn8&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
