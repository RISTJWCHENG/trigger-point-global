# Agent brief

TriggerPointGlobal is a play-money prediction market. TP has no cash value. New accounts start with 1,000 TP.

## Owner UI rule

Keep the current UI. That means the left sidebar, the card styles, the type (Fraunces for display, Inter for the sans, Readex Pro for card titles), and the three low-saturation themes: Atelier, Stone, and Charcoal. Do not redesign the layout. Add or reorganize a screen only when the existing one is missing something or is hard to use. If a change is not needed, do not make it.

## Read first

1. `docs/ARCHITECTURE.md` for how a request moves through the app.
2. `docs/FEATURES.md` for where a behavior lives.
3. `docs/MARKET_ENGINE.md` before touching prices, bets, or resolution.
4. `docs/DATA_MODEL.md` before changing Prisma.
5. `docs/API.md` before adding a route. Feed filters are parsed in `src/lib/search-query.ts` and stored in the URL.
6. `docs/CONVENTIONS.md` for the commands and the way to add a page, a route, a model, a theme token, or a translation.
7. `docs/CHANGELOG.md` and `docs/ROADMAP.md` for what already shipped and what is still open.

## Commands

```bash
npm test
npm run lint
npm run typecheck
npm run build
npm run check:integrity
npm run dev
```

`npm test` is Vitest. It does not start the browser. `e2e/smoke.mjs` is the signed-in smoke path and needs the app already listening (`TPG_BASE`, default `http://127.0.0.1:3464`).

`docs/ICP_MIGRATION.md` is the canister map. Mainnet upgrades go through `scripts/deploy-ic.sh` as `--mode upgrade` only. Never reinstall or wipe stable memory. The market-shard wasm template is router memory id 5. `reset_market_wasm` clears it, then `append_market_wasm` loads the new file, and `market_wasm_hash` must match. That does not touch the registry or the market index. The script resets before upload when the hash differs, and that change upgrades the router only. Stop if any canister is under 1 trillion cycles. Do not treat a local deploy as mainnet. The owner approved a centered shell that matches Manifold: `max-w-[1440px]`, a 12-column grid, sidebar 2 columns, feed 7, right rail 3, and 240px side gutters at 1920. Phones and tablets stay stacked. Feed cards in `market-card.tsx` cover binary, categorical, independent, and scalar. The binary sparkline uses a 0–1 scale. The question clamps at three lines and the footer is pinned. `docs/MARKET_MECHANICS_REVIEW.md` is the canister comparison. The tail-decoder deploy upgrades `market_shard` only. A trade-latency deploy upgrades `ledger_shard` before `market_shard`, then the router's stored market-shard wasm, then the frontend. Buys debit with `charge` when the Fast balance is short. A funded Fast balance stays on the market shard (memory id 5) and the trade does not call the ledger. `reserve` and `commit` stay for limits and the ante. The balance book stays on ledger memory id 0. Charge balances are memory id 8. Deposit and withdraw keys are market-shard memory id 6. Type and the three themes stay. Close dates are UTC. The site is English only. The owner removed the 中文 option, and a saved zh preference is cleared. The sidebar and phone header brand is a static five-dot mark in #76B033, with TriggerPoint in #9DBC22 and GLOBAL in #748D5B on one baseline. The same colours are used in every theme. The favicon is that mark on a square. Sign-in, the theme switch, and the API link sit in the More menu. Choice and numeric trader counts are the number of accounts that still hold shares. Price alerts are on the social canister, memory id 1, not inside the comment book. Read API keys are hashes on the ledger, memory ids 6 and 7, not inside the balance book. A cycles warning under 2 trillion is operator-only. Do not show canister balances on the public feed. Do not upgrade a canister whose module hash already matches, and do not let `dfx deploy frontend` install the backends again. Independent markets trade YES and NO on each answer without renormalizing siblings. Scalar markets trade Higher and Lower, and the headline is the expected value in the market unit. A deploy of that trading path upgrades `market_shard` only, then the stored wasm template, then the frontend. Memory ids 0–6 stay. The Next.js app on this branch still has to pass `npm test`, `npm run lint`, and `npm run build`. The replica UI caches actors in `icp/src/agent.ts` and keeps feed and market payloads in `icp/src/replica-cache.ts`. The market page main column is the editorial stack in `market-view.tsx`: toolbar on the metadata row, right-edge chart ticks, a key-metrics strip, a scalar settlement ruler, and resolution criteria under a hairline. Scalar charts plot the market unit. `html` uses `scrollbar-gutter: stable`. Outcome-bar fills keep a square right edge. Comment threads under the Sort by menu are tinted bubbles with curved reply connectors, matching the Manifold list while keeping Atelier, Stone, and Charcoal. The signed-in composer shows that account’s colored initial, and the composer box lines up with those bubbles. Each thread has one upward chevron under the parent avatar; reply elbows end as plain lines on the 16px reply avatar center. Market Share, Price alert, More, and Report popovers stay inside a 360px or 390px viewport. Replica Internet Identity keeps `https://identity.ic0.app`, preloads `AuthClient` before the tap, reports a blocked pop-up, and honours a safe `?next=` path. Phone inputs stay at 16px. Below `lg` the default phone chrome is Classic: a top bar, a `•••` menu with Home / Topics / Create / Board / Portfolio, and an inward edge swipe that opens a 52px icon-only dock. Minimal hides the top bar and opens a one-third overlay drawer from the same swipe. Layout mode is `localStorage["tpg.mobileLayoutMode"]`. The market Trade bar sits on the bottom edge with `env(safe-area-inset-bottom)`. A horizontal swipe on a market card does not open that market. A second inward swipe while the dock or Minimal drawer is open also stays on the feed. The mobile More menu can switch the swipe edge to Left or Right.

The site is English only. A signed-in theme lives on `User.theme`. `User.lang` is stored as `en`, including when an older `zh` value is saved again. A signed-in screenshot must click the theme control and wait for `data-theme`; localStorage alone is overwritten. Flags are dismissed by a resolver (`User.isResolver`). Recent searches are `RecentSearch` rows. Read keys are `User.apiKey` (`tpg_…`). Limit orders on multiple-choice and numeric markets set `LimitOrder.answerId`. Replica limits fill on binary, multiple-choice, numeric, scalar, and independent markets. Scalar copy says Higher/Lower. Polls reject limits. Binary, scalar, and independent takes execute the interleaved book and pool plan, and the taker is recorded with the maker. Multiple-choice and numeric limits still fill only against the pool. An order-book deploy upgrades `ledger_shard` first, then `market_shard`, then the router market-shard wasm template, then the frontend. `scripts/capture-themes.mjs` records the themed screenshots and refuses identical files.

## Docs every round

Update `docs/` in the same change as the code. At least touch `docs/CHANGELOG.md` and any doc whose facts you changed (`FEATURES`, `API`, `DATA_MODEL`, `ARCHITECTURE`, `MARKET_ENGINE`, `CONVENTIONS`, `ROADMAP`). Do not describe a feature that the code does not implement.
