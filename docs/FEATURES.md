# Features

Each row names the page, the component, the library function, and the test when one exists.

## Feed and topics

The home feed is `src/app/page.tsx`, `src/components/feed-header.tsx`, `src/components/market-card.tsx`, and `src/components/command-bar.tsx`. Every card reserves a three-line Readex Pro title at regular weight, clamps anything longer, and pins one footer line, with Trade on the right. Hovering a card turns its border and its title a brighter green on Atelier and Stone, and a light olive on Charcoal. The corner stays 12px in every theme. A binary card shows a tinted Current probability panel for Yes and a sparkline of the YES history on a 0–1 scale. Little or no history in the last 7 days is a flat line at the current probability. The replica series is `activity` points, `{ t, p }`, with `t` in milliseconds and `p` in 0–1. A categorical or independent card shows a tinted panel and the top three outcomes as bars, then “+N more answers” beside Single winner or Multiple winners. The three bar colours are a stable mix of the six palette tokens, chosen from the market slug. The outcome name in the panel is dark. The big figure stays the accent colour at a lighter weight. The type control is a bordered rectangle the same height as Trade. A scalar card shows the implied estimate and the settlement range in the market unit (`7.11 launches`, `0 launches`–`30 launches`). The slider sits at `(estimate − low) / (high − low)`. Hover, pointer down, or focus on a replica card prefetches that market. The mechanics comparison is `docs/MARKET_MECHANICS_REVIEW.md`. The command bar parses tokens in `src/lib/search-query.ts` (`parseSearchQuery`, `filtersFromParams`, `marketMatches`) and `queryFeed` applies them. Filter state is the URL. Topic chips on the feed set that URL; `/topics/[slug]` is still the topic page.

Topics are `TOPICS` in `src/lib/constants.ts`. The index is `src/app/topics/page.tsx` (`getTopics`). A topic page is `src/app/topics/[slug]/page.tsx` plus `TopicFollow`. Culture (`culture`, label `Culture`, blurb "Film, music, games, and the stories everyone talks about.") is one of those cards. Chinese copy calls it 文娱 via `topicCulture` in `src/lib/i18n.ts` and `TopicName`.

The seed in `src/lib/seed.ts` files four Culture markets, all closing in 2027, each with a price path: `oscars-picture-2027` (multiple choice), `top-film-gross-2027` (numeric), `gta-vi-october-2027` (binary), `netflix-global-h1-2027` (binary). `src/lib/topics.test.ts` checks the label, the Chinese name, and those slugs.

## Market page

`src/app/market/[slug]/page.tsx` loads `getMarket` and renders `src/components/market-view.tsx`.

- Chart, criteria, order book, and the trade panel (`bet-panel.tsx`). Binary trades YES/NO. Categorical trades one answer and the other prices renormalize. Independent trades YES or NO on the selected answer and leaves sibling prices alone. Scalar trades Higher / Lower and shows the expected value in the market’s unit. The scalar chart heading is Expected value. The trade preview starts at the same expected value as the headline.
- The main column is an editorial stack: metadata eyebrow with borderless bookmark, price-alert, share, and More (Report) icons; the question beside a tabular hero figure and a timeframe delta; `ProbChart` flush to the column edges, with right-edge ticks, a right-rail live value pill on binary and scalar charts, baseline time labels, and a hover crosshair; a four-column key-metrics strip (volume, liquidity, depth and spread, largest fill); outcomes or the scalar settlement ruler; then resolution criteria, the order book, and the tabs. Outcome rows clip to the rounded list. Time labels come from `src/lib/chart-axis.ts` (`chart-axis.test.ts`).
- Scalar charts and alerts use the market unit. The chart maps stored 0–1 long prices onto `low`–`high`. The alert popover converts a unit threshold back to a long price before `POST /api/markets/[slug]/alert`. Crossing logic is `alertCrossed`. Volume, liquidity, depth, and the largest fill come from `src/lib/brief.ts` (`brief.test.ts`). A scalar brief, largest fill, activity row, holder column, and comment badge name Higher and Lower.
- Activity tab filters trades by trader and side. Holders lists the largest open positions. About shows pool facts and the creator's resolution record (`creatorRecord` on `getMarket`).
- The trade panel's Limit control is on binary, multiple-choice, and numeric markets. A non-binary limit names the selected answer (`placeLimitOrder`, `fillAnswerLimitOrders`).
- Share opens a preview of the question, topic, and probability, then copies the link or the embed snippet.
- Report opens a flag form (`reportMarket`). The queue is `/moderation` (`listOpenReports`, `dismissReport`). Only a resolver can dismiss a flag, and not one they filed. Elena Voss is the seeded resolver.
- Comments use `comment-composer.tsx`: a 32px avatar sits left of one bordered box, placeholder “What is your prediction?” (or “Sign in to comment” when signed out). The signed-in avatar is the account’s colored initial; signed-out is a muted silhouette. The textarea has no inner focus ring. A filled plus menu inserts an image, GIF, embed, market chip, or emoji, and a filled send arrow posts. Cmd/Ctrl+Enter posts. Order is the “Sort by” menu under the box (`Newest`, `Oldest`, `Most liked`). Inserted images, GIFs, embeds, and market chips are markdown in the existing comment body. `safeMediaSrc` and `safeHref` allow only http(s), relative market links, or a short `data:image/` URI. The Next desk and the social canister both cap a comment at 2000.

## Create

`src/app/create/page.tsx` and `src/components/create-form.tsx`. Templates fill a binary, multiple-choice, numeric, independent, or scalar draft. A scalar draft asks for the low bound, high bound, opening estimate, unit, and label. Preview shows the question before publish. A matching title warns and blocks publish until "Publish a duplicate anyway" is checked. The server rejects the same title with `duplicate_title` unless `allowDuplicate` is set (`createMarket`).

## Portfolio

`src/components/portfolio-view.tsx` reads `getPortfolio`. It charts net worth, calibration, and trade size, draws an allocation donut, and lists positions. Open, settled, and all filters are local. Export CSV downloads positions and trades in the browser. No server route.

## Search

`/search` (`src/app/search/page.tsx`) filters with `getFeed` on status, topic (including Culture), type, and a 7-day or 30-day close. `SaveSearch` posts `/api/search/save`. The command palette (`command-palette.tsx`) keeps recent queries in `localStorage["tpg-recent"]` and links them back to `/search`.

## Notifications and settings

`src/components/notifications-view.tsx` groups by type and marks all read through `/api/notifications/read` (`markNotificationsRead`). Preferences are on `/settings` (`updateSettings`). `wantsNotification` in `src/lib/errors.ts` decides whether `pushNote` writes the row. Test: `errors.test.ts`.

Settings also edits display name, bio, and avatar color, and exposes the same theme control as the More menu (`more-menu.tsx`). The sidebar is the logo, the five nav rows, Create market, and More. `html` uses `scrollbar-gutter: stable` so a page that grows a scrollbar does not shift the centered shell. Nav rows keep the same font weight in the active and idle states. The lockup stays left-aligned with those rows and keeps `GLOBAL` fully visible in the two-column sidebar. More holds sign-in or the account, the theme segment, the API reference, and the play-money note. The theme is saved on the user (`updateSettings`). The site is English only. A saved 中文 preference is cleared. The same page mints a read API key (`rotateApiKey`, `revokeApiKey`).

The command bar keeps recent searches in `localStorage` and, when someone is signed in, on `RecentSearch` (`rememberSearch`, `listRecentSearches`).

## Keyboard

`src/components/keys.tsx`: `j` and `k` move through `[data-testid=market-card]`, `b` bookmarks, `t` opens the market, `?` shows the shortcut sheet. `LangProvider` covers the sidebar, feed, market chrome, and trade panel, and it always uses English.

## Internet Computer

`icp/` rebuilds the home feed, market page, portfolio, create form, and sign-in against the local replica. The browser keeps one anonymous actor bundle and one signed-in bundle. Home, the market page, portfolio, and notifications reuse an in-memory cache and refresh in place. The market page paints from the feed card, then loads `get_market` and `activity` together. Comments load after that. Binary, categorical, independent, and scalar markets can be created and traded. The market page reads holdings from the tail books. A buy or sell returns when the pool is committed. If the Fast balance covers the stake, the market shard does not call the ledger. The trade panel shows Fast and Wallet, and a Pending on-chain pill that becomes Confirmed when the receipt arrives. The price on the page follows the local preview and rolls back if the trade fails. The price note and a comment typed with the trade do not hold the submit button. The comment is still posted. The components are the same files as the Next app. Canister methods and the shard split are in `docs/ICP_MIGRATION.md`. The owner approved a centered shell that matches Manifold’s `max-w-[1440px]` 12-column grid: sidebar 2, feed 7, right rail 3. Wide screens keep equal side margins (240px at 1920). Desktop still shows two cards per row. The rail adds trending topics, markets closing soon, new markets, and top traders. Close dates are UTC. A new account can set a display name and a handle. Choice and numeric cards count the people who still hold shares. Topic names, the trade panel, and the market page are English. Saved searches stay in the browser. Price alerts are stored on the social canister. The price chart replays each trade from the opening pool. A read API key can be created, rotated, and revoked from Settings. The canister stores only a hash. Operators see a cycles warning under 2 trillion. Topic blurbs and the create form are English. A deploy does not upgrade a canister whose code is already current.

## Reliability

`src/app/error.tsx` and `src/app/not-found.tsx` are the shared boundaries. `errorPayload` makes every API error `{ error, code }`. `e2e/smoke.mjs` signs in, buys, creates, comments, and resolves. `npm run check:integrity` checks balances, pools, and probabilities. Neither replaces `npm test`.

A market past its close shows “Closed, awaiting resolution” (`marketPhase` in `src/lib/lifecycle.ts`). The resolve dialog offers YES, NO, a partial probability, and N/A / cancel. Disputes post to `/api/markets/[slug]/dispute` for 48 hours. The feed Load more link raises the `more` query. Compact density is `User.feedDensity`. The trade ticket labels price impact. `/market/[slug]/opengraph-image` draws the share card. `WelcomeSheet` remembers `localStorage["tpg-welcomed"]`.
