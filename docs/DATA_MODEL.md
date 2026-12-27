# Data model

SQLite via Prisma. Money is a `Float` of TP. There is no cash column and no fee column. Topic is a string label (`Economics`, `Culture`), not a foreign key. The allowed labels are `TOPICS` in `src/lib/constants.ts`.

Invariants that matter:

- A user's cash plus the open pools' `pot` is the play-money supply. Buys, sells, percentage resolutions, and cancellations do not create or destroy TP. Tests in `src/lib/market-service.test.ts` check that.
- Binary reserves stay positive. `poolYes` and `poolNo` match the ledger after every fill.
- A multiple-choice or numeric market has at least two `Answer` rows. Numeric markets are multiple-choice markets whose answers are buckets.
- An independent market has at least two `Answer` rows. Each answer’s `pool` is that submarket’s YES reserve, and the prices do not have to sum to 1.
- A poll has answers and `PollVote` rows and a zero pot. One vote per user, replaceable.
- An open `PriceAlert` fires once, when the traded probability crosses the threshold, then `active` becomes false.
- A user can have one open `MarketReport` per market. A resolver dismisses it. The reporter cannot dismiss their own flag.
- Notification rows are skipped when the matching preference on `User` is false.

```mermaid
erDiagram
  User ||--o{ Market : creates
  User ||--o{ Position : holds
  User ||--o{ Trade : fills
  User ||--o{ Comment : writes
  User ||--o{ Notification : receives
  User ||--o{ Bookmark : saves
  User ||--o{ LimitOrder : rests
  User ||--o{ PollVote : casts
  User ||--o{ PriceAlert : watches
  User ||--o{ MarketReport : flags
  User ||--o{ ReportReview : agrees
  MarketReport ||--o{ ReportReview : needs
  User ||--o{ SavedSearch : stores
  User ||--o{ RecentSearch : recalls
  User ||--o{ TopicFollow : follows
  User ||--o{ Follow : follows
  Market ||--o{ Answer : lists
  Market ||--o{ Position : tracks
  Market ||--o{ Trade : records
  Market ||--o{ Comment : has
  Market ||--o{ ProbPoint : charts
  Market ||--o{ LimitOrder : books
  Market ||--o{ PollVote : counts
  Market ||--o{ PriceAlert : triggers
  Market ||--o{ MarketReport : receives
  Market ||--o{ MarketUpdate : logs
  Comment ||--o{ Comment : replies
  Comment ||--o{ CommentLike : likes
```

## User

`id`, unique `username`, `name`, unique `email`, `passwordHash`, `balance`, `startingBalance`, `bio`, `avatarColor`, `isDemo`, `isBot`, `lastBonusAt`, `streak`, `lastStreakOn`, `questClaimedOn`, `notifyTrades`, `notifyMoves`, `notifyResolutions`, `notifySocial`, `lang` (`en` or `zh`), `theme` (`atelier`, `stone`, or `charcoal`), `createdAt`.

Preferences default to true. `notifyMoves` covers both saved-market moves and probability alerts. `feedDensity` is `comfortable` or `compact`. `lang` defaults to `en` and `theme` to `atelier`. `isResolver` defaults to false. Elena Voss is the seeded resolver. `apiKey` is an optional unique `tpg_` token for `/api/v0`.

## Market

`id`, unique `slug`, `question`, `description`, `type` (`BINARY`, `MULTIPLE`, `POLL`, `NUMERIC`, `INDEPENDENT`, `SCALAR`), `topic` (English label), `closeAt`, `createdAt`, `resolvedAt`, `resolution` (`YES`, `NO`, `MKT`, `ANSWER`, `CANCEL`, `SCALAR`, `INDEPENDENT`), `resolutionProb`, `resolutionNote`, `poolYes`, `poolNo`, `p`, `probability`, `pot`, `ante`, `volume`, `traderCount`, `liquidity`, `creatorBlocked`, `creatorId`. A scalar market stores `label|unit|low|high` in `resolutionNote` and keeps the expected value on `probability`.

`creatorBlocked` stops the creator from betting. Culture markets use `topic = "Culture"`.

## Answer

`id`, `marketId`, `text`, `sortIndex`, `pool`, `probability`. Cascade-deletes with the market.

## Position

One row per user and answer (binary uses an empty `answerId`). `sharesYes`, `sharesNo`, `shares`, cost bases, `invested`.

## Trade

`userId`, `marketId`, `answerId`, `outcome`, `side` (`BUY`, `SELL`, `SUBSIDY`), `amount`, `shares`, `probBefore`, `probAfter`, `createdAt`.

## The rest

`ProbPoint` is the chart. `snapshot` is JSON of outcome probabilities.

`Comment` can reply through `parentId`. `deleted` keeps the row. `CommentLike` is unique per user and comment.

`Notification` has `type` (`TRADE`, `MOVE`, `ALERT`, `RESOLUTION`, `REPLY`, `TIP`, `BONUS`), `title`, `body`, `href`, `read`.

`Bookmark` is the saved list. `PnlEntry` is realized profit. `WorthPoint` is the portfolio chart. `LimitOrder` is `OPEN`, `FILLED`, or `CANCELLED`. Binary orders leave `answerId` empty. Multiple-choice and numeric orders set `answerId` and store the answer text in `outcome`. `PollVote` is unique per user and market. `Follow` and `TopicFollow` are the social graph. `Tip` moves TP between users. `MarketUpdate` is the creator log (`kind`, `body`).

`PriceAlert` stores `threshold` (0 to 1), `direction` (`above` or `below`), and `active`.

`MarketReport` stores `reason` (`criteria`, `duplicate`, `abuse`, `other`), `note`, and `status` (`open` or `dismissed`). `ReportReview` records the resolver who dismissed it.

`RecentSearch` stores the last eight queries for a user. A repeat moves that row to the front.

`SavedSearch` stores a `label` and the query string used by `/search`.

`Dispute` is a note filed during the 48 hours after `resolvedAt`. It does not reopen the market.

`TopicFollow.topic` stores the topic id (`culture`), not the label.

## Internet Computer slice

The replica does not use Prisma. The mapping, and the rows that are not stored yet, are in `docs/ICP_MIGRATION.md`. Positions in this slice sit on the market record. Balances sit on the ledger shard. Comments, notifications, flags, follows, saved searches, and disputes are not stored.
