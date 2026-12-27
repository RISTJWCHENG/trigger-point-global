# API

Routes live in `src/app/api`. Authenticated routes call `getCurrentUser`. Failures use `apiError` and return:

```json
{ "error": "Human readable message", "code": "bad_request" }
```

`code` is `bad_request`, `unauthorized`, `forbidden`, `not_found`, `rate_limited`, `duplicate_title`, or `internal`. Status matches the code. `TradeError` sets both.

`rateLimit` in `src/lib/rate-limit.ts` is an in-memory window, default 40 requests per 60 seconds per `clientKey`. Routes below name a tighter bucket when they pass one.

Canister methods (router, market shard, ledger shard, social) are listed in `docs/ICP_MIGRATION.md`. They are not HTTP routes. The replica's `/api/markets/:slug/bet` handler reads `bal:<balance>` and `tbal:<fast balance>` off the buy receipt and does not wait on `my_balance` or `note_price` when a balance tag is present. `GET /api/trading-balance` returns `{ trading, wallet }`. `POST /api/trading-balance` with `{ action: "deposit" | "withdraw", amount, key }` moves that Fast balance on the replica. On the Next desk the same GET reports `trading: 0`, and the POST explains that the move runs on the replica. The tables below are the Next.js API, which this branch still serves.

## Session

| Method | Path | Auth | Body | Response |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/signup` | no | `{ username, name, email, password }` | user, sets cookie |
| POST | `/api/auth/signin` | no | `{ login, password }` | user, sets cookie |
| POST | `/api/auth/demo` | no | empty | demo user, sets cookie |
| POST | `/api/auth/signout` | cookie | empty | `{ ok: true }`, clears cookie |

## Markets

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| POST | `/api/markets` | yes | Creates a market. Body: `question`, `description`, `type` (`BINARY`, `MULTIPLE`, `POLL`, `NUMERIC`, `INDEPENDENT`, `SCALAR`), `topic` (id or label), `closeAt`, `ante`, optional `probability`, `answers`, `scalar` (`low`, `high`, `estimate`, `unit`, `label`), `creatorBlocked`, `allowDuplicate`. Duplicate titles return 409 `duplicate_title` unless `allowDuplicate` is true. |
| POST | `/api/markets/[slug]/bet` | yes | `{ amount, outcome?, answerId? }`. Independent markets need both `answerId` and `outcome` (`YES` or `NO`). Scalar markets use `YES` for Higher and `NO` for Lower. Limit 30/min. Returns shares, amount, outcome, probabilities, balance. |
| POST | `/api/markets/[slug]/sell` | yes | `{ shares, outcome?, answerId? }`. Same outcome rules as a bet. |
| POST | `/api/markets/[slug]/limit` | yes | `{ amount, limitProb, outcome? }` for binary, or `{ amount, limitProb, answerId }` for multiple-choice and numeric. Polls are rejected. |
| POST | `/api/markets/[slug]/liquidity` | yes | `{ amount }` subsidy. |
| POST | `/api/markets/[slug]/resolve` | creator | `{ resolution, probability?, answerId?, value?, outcomes?, note? }`. Scalar uses `SCALAR` and `value`. Independent uses `INDEPENDENT` and `outcomes` (`{ answerId: "YES" \| "NO" }`). |
| POST | `/api/markets/[slug]/manage` | creator | Update text or `closeAt`. |
| POST | `/api/markets/[slug]/bookmark` | yes | Toggles the save. |
| GET | `/api/markets/[slug]/preview` | no | Compact market card for a comment embed: question, creator, probability, spark, volume, traders, close. |
| POST | `/api/markets/[slug]/comments` | yes | `{ body, parentId? }`. |
| POST | `/api/markets/[slug]/vote` | yes | Poll. `{ answerId }`. |
| POST | `/api/markets/[slug]/alert` | yes | `{ threshold, direction }` with threshold between 0.02 and 0.98. Limit 20/min. |
| POST | `/api/markets/[slug]/quote` | yes | `{ shares, outcome?, answerId? }`. Returns `{ proceeds, before, after, impact }` without writing a trade. |
| POST | `/api/markets/[slug]/dispute` | yes | `{ body }`. Only during the 48-hour window, and not by the creator. Notifies the creator. |
| POST | `/api/markets/[slug]/report` | yes | `{ reason, note }`. Reason is `criteria`, `duplicate`, `abuse`, or `other`. Limit 10/min. One open flag per user per market. |
| POST | `/api/orders/[id]/cancel` | yes | Refunds a resting limit. |
| POST | `/api/comments/[id]` | author | Edit or delete. |
| POST | `/api/comments/[id]/like` | yes | Toggles a like. On the replica the social canister does not store likes, so the browser keeps the heart in `localStorage["tpg-comment-likes"]`. |

## Desk

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/search?q=` | no | Groups: `markets`, `users`, `topics`, `comments`. Used by the command bar, the palette, and the duplicate-title check. |
| GET | `/api/search/save` | yes | The caller's saved searches. |
| POST | `/api/search/save` | yes | `{ label, query }`. At most 12. |
| POST | `/api/notifications/read` | yes | `{ id? }`. Omitting `id` marks every notification read. |
| POST | `/api/settings` | yes | `{ name?, bio?, avatarColor?, notifyTrades?, notifyMoves?, notifyResolutions?, notifySocial?, feedDensity?, lang?, theme? }`. `feedDensity` is `compact` or `comfortable`. `lang` is `en` or `zh`. `theme` is `atelier`, `stone`, or `charcoal`. |
| POST | `/api/settings/api-key` | yes | `{ action: "rotate" \| "revoke" }`. Rotate returns the new `tpg_` key once. |
| GET | `/api/search/recent` | yes | `{ recent: string[] }`, newest first, at most eight. |
| POST | `/api/search/recent` | yes | `{ query }`. Stores a recent search for the signed-in user. |
| POST | `/api/moderation/[id]` | resolver | Dismisses an open report. Returns `{ dismissed: true, reviews: 1, needed: 1 }`. A non-resolver gets 403. The reporter cannot dismiss their own flag. |
| POST | `/api/bonus` | yes | Daily grant. |
| POST | `/api/quests` | yes | Streak claim, 5 TP. |
| POST | `/api/topics/[id]/follow` | yes | Toggles a topic follow. `id` is the slug, including `culture`. |
| POST | `/api/profile/[username]/follow` | yes | Toggles a follow. |
| POST | `/api/profile/[username]/tip` | yes | `{ amount, note? }`. |

## Public read API

No cookie is required. Shapes are built in `src/lib/public-api.ts`. `Authorization: Bearer tpg_…` is optional. A bad key returns 401 `unauthorized`. A valid key is limited to 300 requests a minute; an anonymous caller is limited to 60. `guardPublicRead` in `src/lib/public-read.ts` does both checks.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/v0/markets` | `{ markets, total }`. Query params match the feed: `q`, `topic`, `topics`, `status`, `type`, `types`, `closing`, `closeBefore`, `pmin`, `pmax`, `vmin`, `lmin`, `creator`, `limit`, `offset`. |
| GET | `/api/v0/market/[slug]` | one public market, or 404 |
| GET | `/api/v0/user/[username]` | public profile totals |

`PublicMarket` includes slug, question, description, type, topic, probability, volume, liquidity, close time, resolution, answers, and the binary pool (`YES`, `NO`, `p`). The single-market route also includes recent bets. It does not include private positions.
