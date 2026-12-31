# Architecture

TriggerPointGlobal is a Next.js 15 App Router app. The server renders pages, the client handles trades and forms, and Prisma talks to SQLite. The trading math does not live in React. It lives in `src/lib/cpmm.ts` and `src/lib/ledger.ts`, and `src/lib/market-service.ts` is the only place that writes a trade to the database.

## Stack

- Next.js 15 App Router, React 19, TypeScript
- Tailwind CSS 3. Theme colors are CSS variables, not hardcoded utility colors
- Prisma 6 with SQLite (`file:./dev.db`). The schema is written so a Postgres URL can replace it
- Vitest for unit tests. Playwright is used only by the optional smoke script
- Node 22

## Directory map

`src/app` holds routes. Each folder is a page or a route handler. `src/app/api` is the JSON API, including the public `/api/v0` reads. `error.tsx`, `not-found.tsx`, and `loading.tsx` are the shared empty, error, and loading states.

`src/components` holds client and server UI. `comment-thread.tsx` draws the market comment bubbles under the composer, including the reply connector SVG and its hover stroke. The composer box and a parent comment bubble share the same left edge after the 32px avatar. Signed-out, `BlankAvatar` crops its silhouette to that same 32px circle. Each reply thread draws one SVG: a trunk with a single upward chevron under the parent avatar, and plain elbows that stop short of each 16px reply avatar. Hover sends the accent stroke from the reply up to that top arrow, and a direct move onto another reply replays that stroke for the new reply. `shell.tsx` is the sidebar, the phone header, and toasts. Below `lg`, `mobile-dock.tsx` draws the chosen mobile navigation: a right-edge or left-edge icon-only vertical capsule opened by an inward edge swipe. The phone `•••` menu also lists Home, Topics, Create, Board, and Portfolio. The phone edge stays clear at rest. A phone drag on a feed card, including a diagonal arc or a recoil, does not follow the card link. A second inward swipe while the dock or drawer is open stays on the feed, and a backdrop tap does not leak a ghost click into the card behind it. The edge choice lives in `localStorage["tpg.mobileNavPosition"]`. The layout mode lives in `localStorage["tpg.mobileLayoutMode"]`: Classic keeps the top bar and icon dock; Minimal hides the top bar and opens a one-third overlay drawer. Both are applied before paint. On `lg` and up the shell is `max-w-[1440px]` and `grid-cols-12`: the sidebar spans 2 columns and the page spans 10. `html` reserves a stable scrollbar gutter so that shell stays put when a route is shorter than the viewport. The home feed spans 7 of those 10 and the right rail spans 3, which is Manifold’s 2 / 7 / 3 split. Below `lg` the sidebar is hidden and the page stacks. `more-menu.tsx` is the More popover. `theme-switch.tsx` is the theme control inside that menu and on Settings. `mobile-nav.tsx` is the phone Navigation control and the shared preference context. Market, feed, portfolio, create, and settings screens live next to them.

`src/lib` holds the domain. `db.ts` is the only Prisma client. `queries.ts` reads. `market-service.ts` writes. `auth.ts` owns the session cookie. `cpmm.ts`, `ledger.ts`, `limits.ts`, `liquidity.ts`, `polls.ts`, and `lifecycle.ts` are pure. `seed.ts` fills an empty database. `i18n.ts` is the English copy. `scripts/check-integrity.ts` reads through that same client.

The Internet Computer layout is a second deployment, not a replacement of this app. `canisters/router` is the index and shard factory. `market_shard` holds one market's pool. `ledger_shard` holds TP, bucketed by principal. A funded Fast balance is debited on the market shard, with no ledger call. Otherwise a buy debits the ledger with one `charge` call. The index refresh runs after the trade replies. `social` holds comments, alerts, and the rest of the social graph. `icp/` is the static UI. `icp/src/agent.ts` caches the anonymous and signed-in actors. `icp/src/replica-cache.ts` keeps the last feed, market, portfolio, and notification payloads in memory. The map, the debit, and the cycle floor are in `docs/ICP_MIGRATION.md`.

`prisma` holds `schema.prisma` and the SQLite file. `prisma/seed.ts` calls `seedDatabase`.

## Request flow

A page is a server component. It calls `getCurrentUser()` from `src/lib/auth.ts`, then a function in `src/lib/queries.ts`. That function uses the Prisma client from `src/lib/db.ts` and returns the view types in `src/lib/types.ts`. The page passes those props into a client component.

A write goes the other way. The client calls `postJson` (`src/lib/client.ts`) against `src/app/api/.../route.ts`. The route checks the session, calls `rateLimit`, calls `market-service`, and returns JSON. Failures go through `apiError` in `src/lib/http.ts`, which uses `errorPayload` in `src/lib/errors.ts`.

```text
page.tsx -> queries.ts -> prisma
button -> postJson -> route.ts -> market-service.ts -> ledger.ts / cpmm.ts -> prisma
```

## Auth

There are no third-party accounts. `signSession` builds an HMAC token (`tpg_session`) from `AUTH_SECRET`. The cookie is HTTP-only. `getCurrentUser` verifies it and adds an unread notification count. Demo sign-in uses the seeded `demo` user. Private pages send a signed-out visitor to `/signin?next=`. `safeNext` in `src/lib/client.ts` accepts only a same-origin path that starts with `/` and not `//`.

The replica sign-in uses Internet Identity. `icp/src/agent.ts` preloads `AuthClient` and keeps `https://identity.ic0.app` as the provider.

## Theming

`src/app/layout.tsx` runs a small script before paint. It reads `localStorage["tpg-theme"]` and sets `document.documentElement.dataset.theme` to `atelier`, `stone`, or `charcoal`. `src/app/globals.css` maps each theme to the same token names (`--canvas`, `--ink`, `--action`, and the rest). `ThemeSwitch` in `src/components/theme-switch.tsx` writes the same key. The sidebar and the phone header open it from More. When someone is signed in, the switch also `POST`s `/api/settings`, and the next visit applies `User.theme` over the browser value. Atelier uses a dark trade panel (`.feature`) and an olive primary button. Do not add a fourth theme without a matching block in that file.

## Language

The layout script removes `localStorage["tpg-lang"]` and sets the document language to English. `LangProvider` in `src/components/lang.tsx` exposes `t(key)` from `src/lib/i18n.ts` and always returns the English copy. A saved `zh` value on the account is written back as `en`. Theme still follows `User.theme`: a capture script has to open More, click the theme control, and then wait for `documentElement.dataset.theme`. Writing only `localStorage` is overwritten on the next paint. Topic names go through `topicCopyKey`. The database still stores the English topic label (`Culture`), because feeds filter on that string.

## How the pieces connect

The feed (`src/app/page.tsx`) asks `queryFeed`. The command bar writes filters into the URL. `src/lib/search-query.ts` parses tokens such as `topic:ai` and `vol:>1000`, and `marketMatches` applies them. `getFeed` is the same query for topic pages and search. A market page asks `getMarket`, which also builds the creator's resolution record. Trading calls `placeBet` or `sellShares`, which run the ledger inside a Prisma transaction and then notify savers and price alerts. Topics are the `TOPICS` list in `src/lib/constants.ts`. Adding one means the list, the seed, the i18n key, and markets whose `topic` field is the English label.
