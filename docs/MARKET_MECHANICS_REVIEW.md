# Market mechanics review

Compared on 17 December 2026 with the product note “四种核心预测交易模式” (Binary, Categorical, Independent Outcomes, Scalar) and the Rust canisters in this repo. The note says it is a proposal, not a running exchange. Prices in it are examples.

## What the note leaves open

- It does not choose an AMM or an order book. This desk uses a constant-product pool. A 0.41 price is the pool’s probability, not a separate quoted book.
- It says “no fees and no slippage” in the examples, then says production must decide fees. The CPMM moves the price when you trade. That move is the slippage. There is no extra fee.
- It asks for fixed-point money. The engine uses `f64`, the same width as the TypeScript pool, so the two stay comparable. Switching to integers would be a new ledger, not a field added onto the current one.
- Collateral is “1 TP per share” in the examples. `settle` pays `shares` out of the pot and gives the remainder to the creator. That conserves the pot. It pays 1 TP per share only when the pool minted shares that way. A pool that is not fully collateralised at 1 TP per winning share leaves the shortfall with the creator instead of minting.
- Draft, review, proposed resolution, and per-submarket status are not states in the canisters. A market is open, closed (past `close_at`), or resolved.
- Independent submarkets are described as separate binaries under one parent. The shard has one pool per market slug.

## What the code does

| Type in the note | Code today | Pricing | Settlement |
| --- | --- | --- | --- |
| Binary | `BINARY` | `buy_binary` / `sell_binary` in `canisters/engine/src/cpmm.rs` | `settle` pays YES or NO shares from the pot |
| Categorical | `MULTIPLE`, and `NUMERIC` bucket markets | `buy_multi`. Probabilities sum to 1 | `ANSWER` pays the winning outcome’s shares |
| Independent | `INDEPENDENT` can be opened. Each answer keeps the price it was given. Prices are not renormalised | `independent_prices` checks 0 to 1. Buy and sell return before any pool write | `independent_payout` pays the winning side of one submarket. The shard does not call it yet, because there is no book |
| Scalar | `SCALAR` can be opened. `yes` is the low bound, `no` is the high bound, `probability` is the estimate. `NUMERIC` stays a bucket market | `scalar_long_payout` checks the bounds. Buy and sell return before any pool write | Long and short sum to 1 and are clamped. An untraded market resolves through the existing pot, which returns the ante to the creator |

Polls are votes, not one of the four types. The card shows them with a Poll pill.

## Unsafe or divergent behaviour

1. **Tail decode can wipe books.** `Tail::from_bytes` used to replace any blob it could not decode with an empty binary tail. A bad upgrade would drop answers, trades, and positions. It now panics on a non-empty blob it cannot decode, so the upgrade stops instead of erasing the book. Empty memory still starts as an empty binary tail.
2. **No mint on settlement.** `settle` refuses a payout above the pot (tolerance 0.05 TP) and requires the credits to sum to the pot. Signup (1,000 TP) and the daily bonus (50 TP) are the only mints, and they are explicit. That matches the note’s “do not invent TP at settlement”.
3. **The 0.05 TP tolerance** can hide a small conservation error. It is not a fee. Tightening it belongs with a fixed-point ledger, not a one-line change.
4. **`f64` rounding.** The note wants decimals. We keep `f64` because the TypeScript parity tests compare bit-level pool math. Do not mix a decimal settlement path into the same pot.
5. **Independent probabilities must not be forced through `buy_multi`.** That pool makes probabilities sum to 1. An independent submarket only needs YES + NO = 1 inside itself. `open_market` stores the given prices. `buy` and `sell` return before the binary pool, and the Next desk rejects the same two types, until each submarket has its own collateral.
6. **Scalar is not a bucket market.** Showing a numeric bucket card as Scalar would be wrong. Bucket markets stay Categorical. A `SCALAR` row stores the estimate on `probability`, the bounds on `poolYes` and `poolNo`, and `resolutionNote` as `label|unit`.
7. **Concurrency.** One canister runs one update at a time. A buy that fits in the Fast balance does not await the ledger. Otherwise it awaits one `charge`. The idempotency key stops a retry from moving the pool or the balance twice. Do not add a second await between the version check and the pool write. The router note and a limit fill run after the reply, on a zero-delay timer. Do not fan a trade out to every shard. Withdraw debits the Fast balance before it awaits `pay_from_pot`.
8. **Instruction and memory limits.** The tail stores trades and points on the market shard. A hot market grows that blob. Caps already exist on search pages. A scalar or independent market should keep its own slug on one shard, same as today, and should not call the router on the trade path.

## Recommended design

- Binary and categorical stay on the current CPMM and `settle`.
- Independent: one parent slug, one binary pool per outcome, stored beside the answer. Settlement calls `independent_payout` per submarket and pays from that submarket’s collateral. Do not renormalise YES prices across outcomes.
- Scalar: store low, high, unit, and label. The displayed estimate is the pool’s long price mapped through `low + price * (high - low)`. Settlement uses `scalar_long_payout` and pays long and short from the pot. No new TP.
- Fees stay zero until a fee is specified. Slippage stays the pool move.
- Keep stable memory. New kinds are new string values, not new fields on `Market` or `Tail`, until a decoder can read both the old and the new record.

## What to upgrade, and in what order

The tail-decoder fix and the independent and scalar open path changed `market_shard` only. They did not add ledger methods. This trade-latency change does. `charge` has to be on the ledger before a market shard calls it. `reserve`, `commit`, `release`, `refund_commit`, and `pay_from_pot` are still there.

The machine that deploys must use Rust 1.88. Cargo 1.85 cannot build this workspace. `--mode upgrade` only, after the cycle check. Do not reinstall. Stop if any canister is under 1 trillion cycles.

Order for the charge path:

1. `ledger_shard` (`vinus-oqaaa-aaaai-ayiwq-cai`). This adds `charge` and `refund_charge`. Memory ids 0–7 stay. Charge balances are a new map on memory id 8.
2. `market_shard` (`uaeik-eaaaa-aaaad-aheqq-cai`). Buys call `charge`. The index refresh and the limit fill return after the trade.
3. The router's stored market-shard wasm template (router memory id 5): `reset_market_wasm`, then `append_market_wasm`, then `market_wasm_hash` must match. That upgrades the router only in the sense of the template. The registry and the market index are not rewritten. Spawned shards then run the same buy path.
4. `frontend` (`bhxfb-wqaaa-aaaap-qvdjq-cai`), so the desk reads `|bal:` and does not wait on `note_price`.

`scripts/deploy-ic.sh` installs in that order: ledger, market shard, router, social, then the template, then the frontend. `social` does not need a new wasm for this change. Do not upgrade a canister whose module hash already matches.

Order for the Fast balance, after `charge` is already on the ledger:

1. `market_shard`. Memory ids 0–4 stay. The trading book is memory id 5. Deposit and withdraw keys are memory id 6.
2. The router's stored market-shard wasm template, same reset-then-append sequence.
3. `frontend`, so the desk can call `my_trading_balance` and show the Fast balance.

`ledger_shard` does not need a new wasm for the Fast balance. `pay_from_pot` and `charge` are the calls deposit, withdraw, and resolution already use.
