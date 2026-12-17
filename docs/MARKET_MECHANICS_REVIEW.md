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
7. **Concurrency.** One canister runs one update at a time. A buy awaits the ledger between reserve and commit. The idempotency key stops a retry from moving the pool twice. Do not add a second await between the version check and the pool write. Do not fan a trade out to every shard.
8. **Instruction and memory limits.** The tail stores trades and points on the market shard. A hot market grows that blob. Caps already exist on search pages. A scalar or independent market should keep its own slug on one shard, same as today, and should not call the router on the trade path.

## Recommended design

- Binary and categorical stay on the current CPMM and `settle`.
- Independent: one parent slug, one binary pool per outcome, stored beside the answer. Settlement calls `independent_payout` per submarket and pays from that submarket’s collateral. Do not renormalise YES prices across outcomes.
- Scalar: store low, high, unit, and label. The displayed estimate is the pool’s long price mapped through `low + price * (high - low)`. Settlement uses `scalar_long_payout` and pays long and short from the pot. No new TP.
- Fees stay zero until a fee is specified. Slippage stays the pool move.
- Keep stable memory. New kinds are new string values, not new fields on `Market` or `Tail`, until a decoder can read both the old and the new record.

## What to upgrade, and in what order

This branch changes `market_shard` only: the tail decoder no longer invents an empty book, and `open_market` accepts `INDEPENDENT` and `SCALAR` without new stable-memory fields. `router`, `ledger_shard`, `social`, and the frontend asset canister do not need a new wasm for that fix. The Next.js card change is a separate deploy of the asset canister, and it is not part of this Rust upgrade.

The machine that deploys must use Rust 1.88. Cargo 1.85 cannot build this workspace.

Order, after the cycle check, `--mode upgrade` only:

1. `market_shard` (`uaeik-eaaaa-aaaad-aheqq-cai`). Stop if its cycles are under 1 trillion. Do not reinstall.
2. Nothing else. Do not upgrade `ledger_shard`, `router`, or `social` for this change. Do not upgrade the frontend canister from this Rust diff.

When independent and scalar trading are later switched on in the shard, upgrade `market_shard` again, still upgrade-only, before any frontend that sends those trades. The ledger methods `reserve`, `commit`, and `pay_from_pot` stay as they are.
