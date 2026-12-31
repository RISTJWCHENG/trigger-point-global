# Roadmap

The desk is a play-money market with three themes and a fixed layout. Later work should fit that layout.

## Shipped

Rounds 1 through 7 are on `main`: the trading desk, themes, comments, liquidity, charts, the public API, numeric buckets, topic pages, bookmarks, streaks, calibration, and the deploy path.

Round 8 features (pull request #4, not yet merged) add the market brief, resolution confidence, probability alerts, the portfolio allocation, keyboard shortcuts, and English / 简体中文. The editorial redesign in pull request #3 was closed and should stay closed.

Round 9 adds trade filters, holder and creator context, flags, create-flow drafts, portfolio export, search, notification groups, settings, shared error shapes, and the Culture topic.

Round 10 adds the closed-awaiting state, a 48-hour dispute note, one-level replies with mentions, a confirmed close-position quote, feed paging and density, Open Graph images, a welcome sheet, and `npm run check:integrity`.

Round 11 replaces the feed's separate search, topic pills, and dropdowns with one command bar: typed filter tokens, a filters sheet, URL state, and grouped suggestions.

Round 12 stores language and theme on the user, requires two agreements to dismiss a flag, extends limit orders to multiple-choice and numeric markets, and adds a share preview.

Round 13 replaces the two-person flag rule with a resolver role, stores recent searches on the user, and adds a read API key. CI already runs `e2e/smoke.mjs`.

Round 14 starts an Internet Computer deployment: a router, market shards, ledger shards, and a static copy of the desk. The Next.js app remains the shipped desk. `docs/ICP_MIGRATION.md` lists what is still on SQLite only.

Round 41 caches replica actors and market payloads in the browser, loads the market page from the feed cache, and prints scalar values in the market unit.

Round 42 restyles the market-page main column, keeps the shell from shifting when the scrollbar appears, and squares the right edge of outcome-bar fills.

Round 43 flushes the market chart to the column edges, moves the live value onto the right rail, clips outcome-row highlights to the rounded list, replaces the pill toolbar with ghost icons, and puts comments in one inline composer.

Round 44 puts a 32px avatar beside the comment box, drops the inner textarea focus ring, uses filled plus and send icons, and moves comment order to a “Sort by” menu under the box.

Round 45 restyles the comment list as Manifold-style bubbles with curved reply connectors, inline trade phrases, compact timestamps, a heart, and embedded market preview cards.

Round 46 keeps market action popovers inside a phone viewport, preloads Internet Identity so a mobile tap can open the window, honours `?next=` after replica sign-in, and pads the phone chrome for the home indicator.

Round 47 replaces the phone bottom tab bar with a right-edge vertical navigation dock, and lets the phone More menu switch that chrome to Left or Bottom.

Round 48 stops a phone swipe on a market card from opening that market, and narrows the side docks to icon-only buttons.

Round 49 adds a small open chevron to each comment reply connector and a hover stroke that draws the theme accent from the parent down to that reply.

Round 50 hardens phone swipe click suppression for diagonal and recoil drags, removes the resting edge handle so the dock opens only by an inward swipe, moves the five phone destinations into the top `•••` menu instead of a bottom tab bar, and adds Classic and Minimal phone layouts.

Round 51 keeps a second inward phone swipe from opening a market card while the dock or Minimal drawer is already open, and swallows the ghost click after a backdrop dismiss.

Round 52 shows the signed-in account’s avatar in the market comment composer, lines that composer box up with the comment bubbles, and centers the reply-connector chevron on the 16px reply avatar.

Round 53 crops the signed-out comment silhouette so it fills the same 32px circle as the signed-in composer avatar and the comment avatars below. Each reply thread now has one upward chevron under the parent avatar, plain elbows into the reply avatars, and a hover stroke that runs from the reply up to that arrow.

Round 54 replays the reply hover highlight when the pointer moves directly from one reply to another in the same thread.

## Known gaps

- Language and theme on a signed-out browser stay in `localStorage` until the next sign-in.
- The public read API still answers without a key. A presented key must be valid, and a valid key gets a higher limit.
- Rate limits reset when the process restarts.
- SQLite is the shipping database. Postgres is documented, not exercised in CI.
- Culture markets appear only after a fresh seed. An existing `dev.db` skips seeding. The resolver flag on Elena is stamped even then.

## Next ideas

- A Postgres CI job.
- Persist rate-limit windows so a restart does not clear them.
- Require an API key for `/api/v0` once every reader has one.
