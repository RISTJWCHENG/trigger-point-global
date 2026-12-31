# ICP migration

TriggerPointGlobal can run as Internet Computer canisters. The Next.js and Prisma desk on the other branches is unchanged and still builds. This branch adds a second frontend, `icp/`, which is a static Vite build of the same React components and CSS, and a set of Rust canisters.

## Why Rust

The trading math in `src/lib/cpmm.ts` uses JavaScript numbers, which are IEEE-754 `f64`. A Rust port with the same operation order stays on `f64`, and `canisters/engine/tests/parity.rs` compares it to bit patterns exported from that TypeScript. Azle would run the TypeScript inside the canister, but it is tied to specific dfx builds and still has to ban `Date.now`. Motoko's floats are a worse match. Rust also has `StableBTreeMap`, which is what the shards use so an upgrade does not wipe state.

## Canister map

| Canister | Role |
| --- | --- |
| `frontend` | One asset canister. Boundary nodes and a custom domain cache the static files. It does not hold market state. |
| `router` | Small index. Shard registry, compact market summaries for the home feed and search, cycle floor, and the factory that installs new shard wasm. |
| `market_shard` | One market's pool, trades, and (later) comments live in exactly one shard. The dfx canister is shard 0. The router installs the same wasm again when a shard fills. |
| `ledger_shard` | Balances, pots, profiles, and API-key fields, bucketed by principal hash. Shard 0 is deployed by dfx. Further buckets are the same wasm. |
| `social` | Comments, poll votes, follows, notifications, bookmarks, flags, and disputes. Not installed on mainnet in this round. |
| `internet_identity` | Pulled from mainnet id `rdmx6-jaaaa-aaaaa-aaadq-cai` for local sign-in. |

There is no separate users canister. A user's profile and balance share a ledger shard so one principal hash finds both. The router is the only index the browser needs.

## Call graph and trust

```
browser
  |  query registry / search (cached)
  v
router ------ note_summary (caller must be a registered market shard)
  |  \-- create_canister + install_code (management canister, cycles from the router)
  |  \-- authorize_market on each ledger shard
  v
market_shard -- charge / reserve / commit / release / pay_from_pot --> ledger_shard
```

The browser never sends a balance. `msg.caller` is the account. A ledger shard moves TP only when the caller is a market shard the router (or the controller, at genesis) has authorized. The market shard is the only writer of a pool, and it does that with no `await` between the version check and the write.

Time comes from `ic_cdk::api::time`. The client does not choose the clock. There are no HTTPS outcalls.

## Two-phase TP

A market buy is one cross-canister debit. `charge(key, user, market, amount)` moves available TP into the market pot and returns the user's new balance. The same key, with the same user, market, and amount, returns that recorded balance and does not debit again. The balance is stored on ledger memory id 8. The balance book on memory id 0 is not rewritten. A controller or an authorized market shard can call it. `reserve` stays shard-only.

If the shard then cannot apply the pool, it calls `refund_commit` (also exposed as `refund_charge`). That returns the TP and marks the key released, so a replay of `charge` is refused instead of charging twice. A new idempotency key is a new debit.

`reserve`, `commit`, `release`, `unpeel`, and `refund_commit` stay. Limit orders and the ante still reserve and then commit. A fill peels a slice of the order hold, then commits that slice. If the book moved, `unpeel` puts an uncommitted slice back on the hold. A peel of the whole remainder leaves the parent Reserved with amount 0, so that restore still works. A parent that cancel, resolve, or expire already refunded is not revived. A missed `commit` still expires back to the available balance. Committed money is not expired. The ledger runs `expire` once an hour and skips the book load when the cheap hold-count cell shows no reserved or closed rows. Closed reserve rows are pruned 24 hours after they close. Charge replay still reads the recorded balance on memory id 8. A limit hold uses a 24-hour TTL. The activity query hides an expired order, and the market marks it EXPIRED so it does not rest unfunded.

`canisters/engine/tests/protocol.rs` simulates the gap: reserve without commit, then expire, and the balance and the supply match the start. It also checks that commit twice does not double-count, and that release after commit does not refund. `ledger_shard` tests cover `charge` idempotency, a short balance, and a refund. `market_shard` tests cover a binary buy and a choice buy that stamp `|bal:<balance>` on the receipt.

The receipt from `buy` and `buy_choice` keeps its old fields and appends `|bal:<balance>`. A binary receipt is `shares|probability|bal:<balance>`. A choice receipt is `shares|probability|label|bal:<balance>`. Older callers that read the first fields still parse.

After the pool write, the shard does not wait on the router. `schedule_refresh` arms a zero-delay timer, one per slug while another refresh is already queued, and that timer calls `note_summary` and `note_meta`. `schedule_fill` does the same for a resting limit that can trade, including after a sell and after a choice buy or sell. If the book has no such order, the fill returns before any inter-canister call. The user's buy or sell replies once the pool and the ledger are committed. Limit orders fill on BINARY, MULTIPLE, NUMERIC, SCALAR, and INDEPENDENT. POLL has no limit book. Binary, scalar, and independent takes execute the interleaved plan: book fill, pool trade to the next maker, book fill. The taker is recorded with the maker. A resting take peels each spent slice with a fresh key and unpeels anything that did not commit. `refund_commit_amount` returns only the unspent part of a charged buy. Multiple-choice and numeric limits still fill only against the pool. A deploy of this path upgrades `ledger_shard` first, because of `refund_commit_amount`, then `market_shard`, then the router market-shard wasm template, then the frontend. Memory ids stay as they are.

## Fast balance

`my_trading_balance`, `deposit_trading_balance`, and `withdraw_trading_balance` live on the market shard. Amounts are `float64`, the same unit as `charge` and the pool, so a fractional sale stays exact. A `nat64` balance would truncate TP. The trading book is market-shard memory id 5. Deposit and withdraw keys are memory id 6. Memory ids 0–4 are unchanged.

Deposit calls `charge` into the custody pot `tbal:<shard id>`. That one inter-canister call is not on the trade path. A buy whose Fast balance covers the stake debits that balance and raises the market's escrow. No ledger call. A buy that does not cover the stake uses `charge` as before. A sell credits the Fast balance. If the market's escrow is smaller than the proceeds, the remainder is an IOU against that market's ledger pot. Withdraw debits the Fast balance before `pay_from_pot`. The custody identity is `trading balances + escrow − IOUs`. Resolution pays the market ledger pot down to that IOU and pays the escrow from custody. Trading balances stay where they are until a withdraw.

Signup grants (1,000 TP) and the daily bonus (50 TP) are explicit mints, not transfers. Genesis liquidity uses controller-only `mint_pot`.

## Auto-sharding

`route_market` in the engine picks the first market shard under `max_markets` and `max_stable_bytes`. Otherwise it returns `Spawn`. The router's `maintain` timer (30 seconds, not a heartbeat) pulls each shard's `usage` query and then runs that check. `route_new_market` does the same check on demand.

Spawning:

- Refuse, with `cycles_alert`, if the router's cycle balance is below `cycles_floor + spawn_cost`. This is an error string, not a silent skip.
- `create_canister` on the management canister, with the router as controller, paying `spawn_cost`.
- `install_code` with the market-shard wasm the controller uploaded. The template is one candid blob on router stable memory id 5. `reset_market_wasm` clears that cell. `append_market_wasm` only appends, so a second upload must reset first. The registry (memory id 1) and the market index (memory id 0) are not written.
- `authorize_market` on the ledger shards, then `set_ledger` and `set_router` on the new shard.

Existing markets stay where they are. Rebalancing would copy a market to a new shard, switch the index, and delete the old row. That path is not implemented.

`scripts/force-shard.sh` sets `max_markets` to 1, creates one market, and calls `maintain`, which should install a second shard. The log is the evidence. Thresholds, the wasm hash (`market_wasm_hash`), and the cycle numbers are `set_limits` arguments, not constants in the wasm.

## Reads

The home feed and search read the router's summary map. They do not fan out to every shard. `search` and `list_markets` cap a page at 20 rows. The home asks `registry`, `list_markets`, and `search_feed` together, then fills `activity` for the visible cards in parallel. A market page calls `get_market` and `activity` together and paints from the feed cache while those queries run. Comments load after the trade desk. The browser caches `registry()` for the session and reuses one `HttpAgent` per anonymous or signed-in identity. The replica also preloads `AuthClient` so a phone tap can open Internet Identity in the same gesture. The provider origin stays `https://identity.ic0.app`. The replica reuses the same phone chrome: Classic keeps the top bar and 52px dock, and Minimal hides the top bar and opens a one-third overlay drawer. Layout mode is `localStorage["tpg.mobileLayoutMode"]`. A second inward swipe while that menu is open stays on the feed.

## Upgrades

Stable structures hold the books. `post_upgrade` on the ledger runs `migrate` from `canisters/engine/src/migrate.rs`. Version 0 and 1 become 2. A newer version is left alone. `upgrade_next_shard` installs the uploaded wasm onto one market shard with upgrade mode. Run it once per shard so a bad wasm does not take every shard down together.

## What this design can carry

One canister executes updates one at a time. A practical update that does an inter-canister call is a few milliseconds, so one market shard is on the order of a few hundred trades a second, not tens of thousands. Different shards on the same subnet can run at the same time, up to what the subnet scheduler and block throughput allow. A subnet is still one failure and capacity domain (on the order of a few hundred GB of replicated storage and a bounded canister count).

The next step, when the summary map or the subnet is the bottleneck, is a dedicated search-index canister and a second subnet. The router would store only shard ids, and the index would move with its own wasm.

## Data mapping

| Prisma | Canister state |
| --- | --- |
| `User` balance, bonus day | `ledger_shard` available map and bonus map, keyed by principal text |
| `User` profile, api key | Same account row. API key methods are not exposed yet |
| `Market` pool, question, resolution | One `market_shard` stable map entry |
| `LimitOrder` | Tail `orders` on the market shard. The engine sizes a fill with `stake_within_limit` and `stake_within_answer_limit` |
| `Position` shares | Vectors on the market record in this slice. A later round moves them to the ledger shard |
| `Trade`, `ProbPoint` | Not stored. The pool is the source of the price |
| `Comment`, `Notification`, `MarketReport`, `Follow` | `social` canister, empty |
| Saved search, recent search | Not migrated |

## Checklist

| Feature | State |
| --- | --- |
| dfx project, one `dfx deploy` via `scripts/dfx-deploy.sh` | done |
| Router registry, search summaries, cycle alert | done |
| Market shard: create binary, multiple, numeric, independent, and scalar, list, get, buy, sell, limit | done. Independent buy/sell take `answer:YES` or `answer:NO`. Scalar Higher/Lower reuse the binary path after the bounds move into the tail. Limits fill on binary, choice, numeric, and scalar books. A repeated idempotency key returns the stored receipt |
| Resolve | YES, NO, MKT, ANSWER, and CANCEL pay or refund through `pay_from_pot`. A split (`MKT_MULTI`) is not implemented |
| Create | debits the creator's ante with reserve then commit |
| Ledger shard: accounts, charge, reserve, commit, release, unpeel, refund, expire, bonus, mint into a pot | done. `charge` is the buy debit. Limits and the ante still use reserve then commit. `unpeel` restores a peeled slice that was not committed. `is_reserved` lets the market close an order whose hold is gone |
| Two-phase tests, including a missed commit and a release after commit | done in `canisters/engine` (8 tests). There is no pocket-ic test that drops the inter-canister reply |
| CPMM parity with `src/lib` | done. One parity test, vectors in `canisters/engine/tests/vectors.json`, tolerance 1e-9 |
| Auto-shard | `SpawnLock` refuses a second begin while the lease is open, covered by `a_second_spawn_cannot_start_while_the_first_lease_is_open`. The router writes that lease to stable memory before the management-canister call. A trapped spawn expires after 60 seconds |
| Search | `search_feed` applies topic, status, type, probability, volume, liquidity, closing window, and creator. The home page calls it |
| Positions, trades, price points | stored beside the market and shown on the portfolio and the market page. The series keeps the latest 40 points |
| Social canister: comments, poll votes, follows, notifications, bookmarks, flags, disputes | done in this branch. Not deployed to mainnet. Comment likes are not on-chain; the replica UI stores a heart in `localStorage`. Live comments join `activity` trades, open orders, and share books for the inline trade phrase, hash each principal to an avatar color, mark the market creator, and flatten replies under the root comment. The replica market page uses `App`’s signed-in user for the comment composer, with `avatarColorForKey(principal)` so that avatar matches the same account’s comments |
| Internet Identity button and local demo identity | done in `icp/`. The client is preloaded, a blocked pop-up is shown on the sign-in page, and `?next=` returns to the page that asked for sign-in. The provider stays `https://identity.ic0.app`. |
| Display name | `set_name` on the ledger. Cards and the profile use it. An unset name is a short principal |
| On-chain API keys, saved and recent searches, price alerts, split resolutions, rebalancing a market onto another shard | not migrated |
| Mainnet deploy | documented only. This environment cannot buy cycles |

## Local replica

Windows PowerShell cannot run the replica. Install WSL, then:

```powershell
wsl
cd /path/to/trigger-point-global
./scripts/dfx-deploy.sh
./scripts/force-shard.sh
```

The script prints `http://<frontend-id>.localhost:4943`. Sign in with **Sign in with Internet Identity** (local II) or **Demo identity (local replica only)**. The demo button is hidden when the hostname is not localhost. On a phone, allow pop-ups if the Internet Identity window does not open. A `?next=/market/<slug>` query returns there after sign-in.

## Mainnet

The owner creates the canisters and holds the deploy key. This repo never sees the private key. `dfx` 0.33.1 prints a deprecation that points at `icp-cli`. The install and `canister install --mode upgrade` commands used here are still the documented dfx path, and `icp-cli` is not a drop-in replacement in GitHub Actions, so the workflow stays on dfx 0.33.1.

Owner steps, from a machine that can buy cycles:

1. Add the agent identity as a controller of every canister you create. Its principal is `vywlc-zkw44-hli6j-u6zv7-ldbcc-zlxpk-edyue-xay2e-gmtq7-ykzbq-oqe`. The key stays on the agent machine at `~/.config/dfx/identity/tpg-agent/` and is not in this repo. If that key is lost, remove the principal and add a replacement. Optional second path: `dfx identity new ops`, export that pem into the GitHub secret `DFX_IDENTITY_PEM`, and run the **Deploy IC** workflow. Do not commit a pem.
2. Convert ICP to cycles (`dfx cycles convert --network ic`) and create five canisters with that identity as controller: `router`, `market_shard`, `ledger_shard`, `social`, `frontend`. Give each enough cycles to stay above the deploy floor (default 1 trillion). The router needs extra cycles later to spawn shards.
3. Internet Identity is the mainnet canister `rdmx6-jaaaa-aaaaa-aaadq-cai`. Do not create another one.
4. The five ids are in `canister_ids.json` under `ic`:

| Name | Id |
| --- | --- |
| `frontend` | `bhxfb-wqaaa-aaaap-qvdjq-cai` |
| `ledger_shard` | `vinus-oqaaa-aaaai-ayiwq-cai` |
| `market_shard` | `uaeik-eaaaa-aaaad-aheqq-cai` |
| `router` | `bsqum-xyaaa-aaaap-qvdka-cai` |
| `social` | `x4pwd-niaaa-aaaaj-a7bhq-cai` |

Internet Identity stays `rdmx6-jaaaa-aaaaa-aaadq-cai`. An empty `ic` string would mean the canister is not created yet.
5. Make the router a controller of `market_shard` and `ledger_shard` so it can install spawned shards and authorize them:

```bash
dfx canister update-settings <market_shard_id> --network ic --add-controller <router_id>
dfx canister update-settings <ledger_shard_id> --network ic --add-controller <router_id>
```

6. `./scripts/deploy-ic.sh` uses `tpg-agent` (or `DFX_IDENTITY_PEM` when that secret is set). It reads each cycles balance, refuses the deploy when any canister is under the floor (default 1 trillion), builds, and installs with `--mode upgrade` only. It never reinstalls and never wipes stable memory. The GitHub Action is the same script. If the identity or an id is missing, the job prints the reason and exits 0. After CI is green, merge to `main` and run this script. If any canister is under 1 trillion cycles, or the deploy or the live smoke test fails, stop. Do not reinstall to recover. If the live site breaks, redeploy the previous `main` commit with the same upgrade-only script.
7. The first mainnet install ran on 10 December 2026 with `tpg-agent`. Empty canisters took `--mode install`. A later run uses `--mode upgrade`. Reinstall was not used. `dfx deploy frontend` also tried to install the backends a second time and the replica refused that (`IC0514`, canister is not empty). The asset canister had already been installed, so the script now continues when the frontend module hash is present. The router, market shard, and ledger shard were then wired with `set_router`, `authorize_market`, `set_ledger`, and `register_genesis`. The market-shard wasm was uploaded so the router can spawn later. No demo market was seeded.

The live page is https://bhxfb-wqaaa-aaaap-qvdjq-cai.icp0.io. **Sign in with Internet Identity** opens Internet Identity. The first market is https://bhxfb-wqaaa-aaaap-qvdjq-cai.icp0.io/market/will-jensen-huang-still-be-nvidia-s-ceo-on-decem. A missing market used to stay on “Loading market…”; the branch now says it is not on the replica. Create account used to open the feed. Topics and Leaderboard did the same. Those routes now have their own pages. Search suggestions read the router index. Fraunces, Inter, and Readex Pro ship in `icp/public/fonts` so the asset canister does not depend on Google Fonts. Card titles use Readex Pro. The deploy script passes the social canister id into the asset build. Handles live in a new ledger stable map (memory id 5). The balance book is not rewritten. Cards read `traders` from `list_markets`, because the search summary does not store that count. Choice and numeric markets store that count from the open books. `post_upgrade` fills it for markets created before the count existed, and does not move pools or balances. Close labels use the UTC calendar. The home paints the market list before it asks each market for its answer bars. Saved searches are kept in `localStorage` under `tpg-saved`. Price alerts are a separate social stable map on memory id 1. The comment book stays on memory id 0, and an old comment-book blob still decodes. Charts replay trades from the opening pool instead of plotting only the last stored price. Read API keys are hashes in ledger memory ids 6 and 7. The token is returned once and is not written into the balance book. A cycles warning is shown only to a controller or an allowlisted operator, and only under 2 trillion. The list of extra operators is router memory id 9. `scripts/deploy-ic.sh` skips a backend whose wasm hash already matches, does not install backends again while publishing the frontend, and skips registry wiring and the wasm upload when they are already in place. The desk is English only. The language switch is gone, and a saved zh preference is cleared. The header brand is a static five-dot green mark with TriggerPoint in #9DBC22 and GLOBAL in #748D5B (`public/brand/triggerpoint-wordmark.svg`, also under `icp/public/brand`). The favicon is that mark, centred on a square. Sign-in, the theme switch, and the API link are in the More menu. Feed cards cover binary, categorical, independent, and scalar layouts. A binary sparkline reads `activity` points (`t` milliseconds, `p` a 0–1 probability) and draws them on a 0–1 scale. The comparison with the product note is `docs/MARKET_MECHANICS_REVIEW.md`. A deploy of the tail-decoder fix and the two new kinds upgrades `market_shard` only, with Rust 1.88, upgrade mode, after the cycle check. A deploy of the single-call buy debits `ledger_shard` first, then `market_shard`, then the router's stored market-shard wasm, then the frontend. `scripts/deploy-ic.sh` uses that order. A deploy of independent and scalar trading changes `market_shard` only on the backend: upgrade `market_shard`, then upload the market-shard wasm template, then the frontend. Memory ids 0–6 stay. `ledger_shard` does not need a new wasm unless its module hash differs. A deploy of the Fast balance changes `market_shard` only on the backend: upgrade `market_shard`, then upload the market-shard wasm template, then the frontend. `ledger_shard` already has `charge` and `pay_from_pot`. Do not upgrade it for this change unless its module hash differs. A deploy of the order book upgrades `market_shard` only on the backend: the matcher uses the existing `peel`, `commit`, `unpeel`, and `release` calls. Then upload the market-shard wasm template, then the frontend. `ledger_shard` does not need a new wasm unless its module hash differs. Ledger memory id 9 stores the cheap hold counts. Market memory id 7 stores limit expiry stamps. Tail and balance-book encodings are not rewritten. An order already resting on a non-binary market keeps its Candid encoding and becomes fillable after the market-shard upgrade. If that hold is already older than 24 hours, the ledger timer refunds it and the market reconcile marks the order EXPIRED. The desk shell is Manifold’s grid: `max-w-[1440px]`, 12 columns, sidebar 2, feed 7, rail 3. At 1920 the side gutters are 240px. Phones and tablets stay one column.

Cycles after that install:

| Canister | Cycles |
| --- | --- |
| router | 7,574,779,060,977 |
| market_shard | 1,836,737,909,213 |
| ledger_shard | 1,836,569,713,672 |
| social | 1,840,564,848,317 |
| frontend | 1,831,689,577,412 |

A custom domain is optional (`ic-domains` plus the boundary node). The asset canister stays one canister.

After the first install, call the same wiring as `scripts/dfx-deploy.sh` with `--network ic`: `set_router`, `authorize_market`, `set_ledger`, and `register_genesis`. The spawn template is uploaded only when `market_wasm_hash` differs from the local `market_shard.wasm` sha256. The sequence is `reset_market_wasm`, then `append_market_wasm` in chunks of at most 1MB (the script uses 700_000 bytes), then `market_wasm_hash` must equal that sha256. `scripts/deploy-ic.sh` does this after the router upgrade, and it upgrades the router only. `fabricate-cycles` works only on a local replica.

## Build

```bash
cargo test --manifest-path canisters/Cargo.toml
cargo build --release --target wasm32-unknown-unknown --manifest-path canisters/Cargo.toml
```

CI job `canisters` runs both. The Next.js job is unchanged.
