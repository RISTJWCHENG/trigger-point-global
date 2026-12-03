# Roadmap

The desk is a play-money market with three themes and a fixed layout. Later work should fit that layout.

## Shipped

Rounds 1 through 7 are on `main`: the trading desk, themes, comments, liquidity, charts, the public API, numeric buckets, topic pages, bookmarks, streaks, calibration, and the deploy path.

Round 8 features (pull request #4, not yet merged) add the market brief, resolution confidence, probability alerts, the portfolio allocation, keyboard shortcuts, and English / 简体中文. The editorial redesign in pull request #3 was closed and should stay closed.

Round 9 adds trade filters, holder and creator context, flags, create-flow drafts, portfolio export, search, notification groups, settings, shared error shapes, and the Culture topic.

Round 10 adds the closed-awaiting state, a 48-hour dispute note, one-level replies with mentions, a confirmed close-position quote, feed paging and density, Open Graph images, a welcome sheet, and `npm run check:integrity`.

Round 11 replaces the feed's separate search, topic pills, and dropdowns with one command bar: typed filter tokens, a filters sheet, URL state, and grouped suggestions.

## Known gaps

- Moderation has no roles. Any signed-in user can dismiss a flag.
- Language and theme are stored in the browser, not on the user row.
- Saved searches and recent searches are separate. Recent searches are local only.
- The public API does not require a key.
- Rate limits reset when the process restarts.
- SQLite is the shipping database. Postgres is documented, not exercised in CI.
- The browser smoke is manual. CI does not launch Playwright.
- Culture markets appear only after a fresh seed. An existing `dev.db` skips seeding.

## Next ideas

- A real resolver role, or a requirement that two users agree before a flag is dismissed.
- Persist the language on the user, so a new browser matches settings.
- Include numeric and multiple-choice markets in the limit-order book.
- A Postgres CI job.
- Wire `e2e/smoke.mjs` into CI once the image has a browser.
