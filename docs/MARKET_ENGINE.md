# Market engine

Prices are play-money probabilities. There is no trading fee. The ante is a subsidy: it stays in the pool until resolution. The pure math is in `src/lib/cpmm.ts`. The wallet and position book is `src/lib/ledger.ts`. Persistence is `src/lib/market-service.ts`.

## Binary CPMM-1

Pool invariant, with weight `p` fixed at creation (the initial probability):

```text
YES^p * NO^(1-p) = k
```

Probability (`binaryProbability`):

```text
prob = (p * NO) / ((1 - p) * YES + p * NO)
```

`initialBinaryPool` starts both reserves at the ante and stores `p`. Equal reserves make the formula return `p` for any weight:

```text
(p * ante) / ((1-p) * ante + p * ante) = p
```

A buy of size `b` mints a complete set (adds `b` to both reserves) and then removes the purchased shares from that side (`buyBinary`). Shares come from `calculateBinaryShares`, the closed form of the invariant. A sell is the inverse (`sellBinary`). Both refuse a trade that would empty a reserve or move the probability the wrong way.

`binaryPayouts` pays 1 TP per YES share on YES, 1 per NO share on NO, or `probability` and `1 - probability` on a percentage (`MKT`) resolution.

## Multiple-choice and numeric

Numeric markets are multiple-choice markets. `valueBuckets` and `dateBuckets` in `src/lib/desk.ts` build the answer labels. The pool is the same fixed-product maker.

## Independent outcomes

Each answer is its own binary submarket (`src/lib/independent.ts`). The weight stays 0.5. The stored answer `pool` is the YES reserve, and the NO reserve is `yes × p / (1 − p)`. Buying YES on one answer does not change the other answers. Prices do not sum to 1. A position stores YES and NO shares on that answer.

## Scalar

A scalar market is a binary pool whose YES side is Higher and whose NO side is Lower (`src/lib/scalar.ts`). The displayed estimate is `low + long × (high − low)`. Bounds live in `resolutionNote` as `label|unit|low|high` on the Next desk, and as `bound-low` / `bound-high` answers on the replica. The market-page chart plots that estimate on a `low`–`high` axis. A price alert typed in the market unit is converted back to the long price before it is stored. Trade copy on that page names Higher and Lower.

Price of outcome `i` (`multiProbabilities`):

```text
prob_i = (1 / pool_i) / Σ_j (1 / pool_j)
```

`initialMultiPool` sets `pool_i = ante * min(p) / p_i`, so the requested probabilities are exact and the ante covers the least likely outcome.

`buyMulti` adds the stake to every other reserve and removes shares from the chosen reserve. `sellMulti` binary-searches the proceeds. Probabilities still sum to 1.

## Limit orders

`src/lib/limits.ts`. Binary orders use `fillLimitOrders`. Multiple-choice and numeric orders use `fillAnswerLimitOrders`: each order stores an `answerId` and rests until that answer's probability is below `limitProb`. `stakeWithinAnswerLimit` sizes the fill. Polls have no limit book. Matching runs after a market trade in `placeBet` and `sellShares`, and again when the order is placed. Cancelling refunds the remaining stake (`cancelLimitOrder`). A bet, limit, subsidy, or tip above `MAX_STAKE` (100,000 TP) is refused before the pool moves.

On the canister, a binary, scalar, or independent buy walks the book and the pool in the same order the plan used: match an opposing maker at the maker's price while that price is at least as good as the pool, trade the pool up to the next maker, then match again. A YES limit `p` and a NO limit `q` match when `p >= 1 - q`. Maker priority is best price, then oldest. A trader does not match their own opposing order. A pool step smaller than 1 TP is taken when that is what reaches the next maker. The taker receives the matched shares and a trade row, the same way the maker does. A resting limit uses that same walk, including the pool. Each step peels only what it spends from the order hold, and a failed peel is put back with `unpeel`. Independent orders match and fill on that answer's own pool. Multiple-choice and numeric limits still fill only against the pool: those markets do not rest NO orders on an answer, so there is no opposing book. Resting orders live in the market tail. `place_limit` reserves the stake, then the shard fills. Binary and scalar pool fills use `stake_within_limit`. Scalar Higher is YES and Lower is NO, and the fill price is the pool probability, not the stored estimate. Multiple-choice and numeric orders use `stake_within_answer_limit` on the chosen answer. Polls are rejected before any TP is reserved. A buy holds the market gate for the whole trade and checks the market version after the charge. A failed buy refunds only the unspent slice, and a trading-balance refund credits that user and that market's escrow. A full-size peel leaves the parent hold Reserved with amount 0 so `unpeel` can put the slice back. Resolve releases every still-open hold. `place_limit` takes the market gate before it reserves. A hold lasts 24 hours. The ledger expires reserved holds once an hour, and an order whose hold is gone is marked EXPIRED rather than left open and unfunded.

## Liquidity

`subsidizeBinary` and `subsidizeMulti` in `src/lib/liquidity.ts` add cash in proportion to the current reserves, so the probability does not move (`probabilityUnchanged`). `addLiquidity` in the service charges the user and writes a `SUBSIDY` trade. There is no fee taken out of that cash.

## Resolution and payout

`resolveMarket` in `src/lib/ledger.ts` accepts `YES`, `NO`, `MKT` (a probability), `ANSWER` (an answer id), or `CANCEL`.

- YES and NO pay the winning side 1 TP per share. Losing shares pay 0. The pool's cash returns through those payouts.
- MKT pays each share its probability.
- ANSWER pays 1 TP per share of that answer.
- CANCEL returns invested cost basis.

`settleMarket` in `src/lib/market-service.ts` checks the creator, writes the resolution, pays wallets, and notifies. The creator can also post an update or move `closeAt` through `updateMarketByCreator`.

## Streaks and Brier

`nextStreak` in `src/lib/desk.ts`: the first trade of a UTC day continues the streak if yesterday was also a trade day, otherwise the streak restarts at 1. `claimQuest` pays 5 TP once per day after that trade.

`brierScore` is the mean squared error of forecast against outcome. Lower is better. The leaderboard calibration tab and the portfolio chart both call it.

`shouldAlertSaver` notifies bookmarks when a trade moves probability by at least 0.10. `alertCrossed` in `src/lib/brief.ts` fires a `PriceAlert` only when the price crosses the threshold, not when it was already past it.

`resolutionConfidence` scores time to close, liquidity relative to volume, and the order-book spread. It returns Thin, Fair, or Deep. `marketBrief` summarizes the largest fill, the day's point move, and recent comments.

`marketPhase` in `src/lib/lifecycle.ts` is `open`, `awaiting` (close time has passed and the market is not resolved), or `resolved`. `loadOpen` refuses trades in the last two. `priceImpactPoints` is `(after - before) * 100`, rounded to one decimal. `disputeWindowOpen` is true for 48 hours after `resolvedAt`.

## Files

| Concern | File | Functions |
| --- | --- | --- |
| Binary and multi math | `src/lib/cpmm.ts` | `binaryProbability`, `buyBinary`, `sellBinary`, `multiProbabilities`, `buyMulti`, `sellMulti`, `binaryPayouts` |
| Independent and scalar | `src/lib/independent.ts`, `src/lib/scalar.ts` | `initialIndependentPool`, `buyIndependent`, `scalarEstimate` |
| Wallets and resolution | `src/lib/ledger.ts` | `createBinaryMarket`, `createMultiMarket`, `createIndependentMarket`, `createScalarMarket`, `buy`, `sell`, `resolveMarket` |
| Database trades | `src/lib/market-service.ts` | `placeBet`, `sellShares`, `settleMarket`, `addLiquidity`, `placeLimitOrder` |
| Limits | `src/lib/limits.ts`, `canisters/engine/src/limits.rs` | `fillLimitOrders`, `stakeWithinLimit`, `quote_fill` |
| Subsidies | `src/lib/liquidity.ts` | `subsidizeBinary`, `subsidizeMulti` |
| Polls | `src/lib/polls.ts` | `castVote`, `tallyPoll` |
| Scores and buckets | `src/lib/desk.ts` | `brierScore`, `nextStreak`, `valueBuckets`, `dateBuckets` |
| Briefs and alerts | `src/lib/brief.ts` | `marketBrief`, `alertCrossed`, `resolutionConfidence` |

The canister port is `canisters/engine`. `cargo test --manifest-path canisters/Cargo.toml` checks the same binary buy, sell, and limit-stake vectors as `src/lib/cpmm.ts`. Resolution payouts are not applied on the canister yet. See `docs/ICP_MIGRATION.md`.
