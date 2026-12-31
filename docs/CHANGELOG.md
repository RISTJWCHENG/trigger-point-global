# Changelog

Dates follow the rounds, not a release calendar.

## Round 56

Replica binary, scalar, and independent buys and limit orders match opposing resting orders before the CPMM. A YES limit `p` and a NO limit `q` cross when `p >= 1 - q`, at the maker's price, while that price is at least as good as the pool. Execution follows that walk: a book fill, then a pool trade up to the next maker, then the next book fill. A pool step under 1 TP is allowed when it is the slice that reaches the next maker. The taker is written to the same share, book, and trade records as the maker, including a resting-limit taker. A resting take plans once, peels only the slice that step spends, and puts an unspent peel back on the parent hold. Match keys include the attempt, so a later fill of the same order is not rejected as a reused key. A buy holds the market gate, checks the version after the charge, and refunds only the unspent slice. It does not restore the shard-wide trading book. Independent matching and pool fills run on the selected answer. The market page shows resting YES and NO depth, and an independent page shows that depth per answer. Multiple-choice and numeric markets still fill limits only against the pool, because those books store YES-style answer orders and have no NO side to match. A hold still lasts 24 hours. Tail records are unchanged, and the previous tail bytes still decode.

## Round 55

Replica limit orders fill on binary, multiple-choice, numeric, and scalar markets. A choice or numeric order names the answer id. A scalar order buys Higher or Lower from the binary pool price, and the stored estimate stays in the market unit. The fill writes the same pool, shares or book, pot, volume, traders, version, trades, and price points as a normal buy. A sell, and a choice buy or sell, schedules a fill. The matcher picks the best order that can actually fill, oldest first on a tie. The fill takes the market gate, re-reads the book after the ledger calls, and unpeels or refunds instead of writing a stale pool. `place_limit` takes the market gate before it reserves, and any error after the reserve releases that hold. A repeated idempotency key does not reserve or rest a second order. `unpeel` does not revive a parent hold that was already released. A full-size peel leaves the parent Reserved with amount 0, so undoing that fill restores the hold and the order can stay OPEN. A failed fill that closes the order also releases the leftover parent hold. Resolve and cancel release the remaining hold. The ledger expires reserved holds once an hour, skips the book load when nothing is reserved or waiting to prune, and drops closed reserve rows 24 hours after they close. The activity query hides an expired order, and the market marks it EXPIRED. A deploy of this path upgrades `ledger_shard` first, then `market_shard`, then the router market-shard wasm template, then the frontend. The replica cancel button calls `cancel_limit`. Independent markets and polls still reject limits.

## Round 54

Moving the pointer directly from one reply to another in the same thread replays the accent highlight for the newly hovered reply. The stroke runs from that reply up into the top arrow in about 320ms, without staying hidden and without flashing the previous reply. A resize or image load while hovering keeps the current highlight drawn.

## Round 53

The signed-out comment silhouette fills the same 32px circle as a signed-in composer avatar and the 32px avatars on comments below. `BlankAvatar` crops its 24-unit viewBox to the 19.5-unit circle (`2.25`–`21.75`), so a `size={32}` icon is a 32px visual diameter. The 16px reply silhouette uses the same crop. The composer avatar sits flush with the top of the comment box.

Each reply thread has one open chevron at the top of the trunk, pointing up at the parent’s 32px avatar. The tip sits on the avatar center, about 3px below its bottom edge. Reply rows no longer end in a right-pointing arrow: each 12px elbow joins the trunk and stops as a plain line about 3px before the 16px reply avatar, on that avatar’s vertical center. The resting trunk, elbows, and top arrow are one SVG per thread, with the trunk drawn once so a curve meeting the trunk keeps the same 1.75px stroke. The trunk ends at the last reply. Hovering a reply sends the accent stroke from that reply’s avatar, around the elbow, up the trunk, and into the top arrow.

## Round 52

The signed-in comment composer on a market page shows that account’s colored initial. The replica market page takes `user` from `App`, including the display name, handle, and `avatarColorForKey(principal)`, so the composer avatar matches that account’s own comments. A live balance refresh keeps those identity fields. The composer box uses the same 8px gap after the 32px avatar as a parent comment, so its left edge lines up with the gray bubbles below. The reply connector chevron sits on the vertical center of the 16px reply avatar, at rest and on hover.

## Round 51

A second left swipe while the phone dock or Minimal drawer is already open stays on the feed. The open-menu backdrop uses `touch-action: none`, inward swipes on the backdrop or the menu cancel the gesture and keep the menu open, and an outward swipe still closes it. Click suppression lasts the full 650ms window for taps outside the menu, including a delayed ghost click after the backdrop unmounts. A genuine tap on Topics, Create, Sign in, or the Classic / Minimal controls inside the open menu still works immediately.

## Round 50

A phone swipe on a market card stays on the feed even when the thumb travels in a diagonal arc or recoils before lift-off. Peak horizontal travel of 10px arms click suppression, `touchend` cancels the synthetic click when the event is cancelable, and pointer drags on a phone-width viewport are guarded the same way. The suppression window is 650ms and clears on the next touch or pointer down so a follow-up tap still opens `/market/<slug>`. The right and left thumb zones are 112px, and a slightly diagonal inward swipe can still open the dock.

The phone edge is clear at rest. The short vertical handle and pill are gone in Right and Left modes, and no invisible edge button sits over market cards. Swipe inward from the edge to open the dock; tap outside, swipe back, Escape, or a route change closes it.

The phone `•••` menu lists Home, Topics, Create, Board, and Portfolio with icons, highlights the current page, and closes after a tap. The Bottom tab bar and the Bottom navigation option are gone. A saved `bottom` preference maps to Right. The Navigation segment is Right or Left. Mobile pages and the market Trade bar sit on the bottom safe area with no reserved tab-bar space. The desktop sidebar More menu is unchanged.

Phones can choose Classic or Minimal layout, stored in `localStorage["tpg.mobileLayoutMode"]`. Classic keeps the top bar, the `•••` menu, and the 52px icon dock. Minimal hides the top bar, pads the page for the notch, and opens a full-height overlay drawer about one third of the screen wide. The drawer holds the brand, account, the five destinations, and compact Theme, Mode, and Edge controls. Switching to Minimal shows a short “Swipe from right edge for menu” or left-edge hint. Desktop layout is unchanged.

## Round 49

Reply connectors on the market comment list are a 1.75px SVG elbow that ends in a small open chevron, with a 3px gap before the 16px reply avatar. The trunk still runs from the parent avatar through every reply. Hovering or focusing a reply draws the theme accent from the parent down the trunk, around the curve, and into the chevron, then retracts on leave. Reduced motion keeps the colour change and drops the travel. Atelier, Stone, and Charcoal each set `--accent` for that stroke.

## Round 48

A left swipe on a phone market card or its Trade button no longer opens that market. The trailing click after a horizontal swipe is swallowed, so the feed stays on `/` and the side dock can still open from the thumb zone. A tap on the card or Trade still opens `/market/<slug>`. Touchmove is cancelled only when the event is cancelable.

The Right and Left vertical docks show icons only, in a 52px capsule with 40px buttons and 20px icons. Each item keeps an accessible name. The Bottom tab bar still shows icons and labels.

## Round 47

Phones and tablets below `lg` default to a right-edge vertical capsule for Home, Topics, Create, Board, and Portfolio. A 4×44 frosted pill sits on the right edge; tapping it or swiping left from the right thumb zone opens the dock. The dock closes on an outside tap, a right swipe, Escape, or navigation. Horizontal topic chips, fields, charts, and open sheets do not trigger the gesture. The market Trade bar sits on the bottom edge with the home-indicator inset, and page padding no longer reserves space for the old tab bar.

The mobile More menu adds a Navigation control: Right (default), Left, or Bottom. Left mirrors the dock, handle, swipe, and active indicator for left-handed use. Bottom restores the classic fixed tab bar, the extra page padding, and the Trade bar sitting above that bar. The choice is stored in `localStorage["tpg.mobileNavPosition"]` and applies immediately. The desktop `lg` sidebar and 12-column shell are unchanged, and the Navigation control is hidden at `lg`.

## Round 46

Market Share, Price alert, More, and Report popovers stay inside the viewport on a 360px or 390px phone. Each panel is clamped with 12px gutters, so a toolbar that wraps onto the left still opens a fully visible menu, and desktop keeps the right-aligned placement.

The replica sign-in page creates the Internet Identity `AuthClient` when the app starts, then calls `login()` in the tap so iOS Safari can open the window. The provider stays `https://identity.ic0.app`. A blocked pop-up shows “Allow pop-ups for this site, then try again” and the button can be tapped again. After sign-in, a safe `?next=` path such as `/market/<slug>` is honoured.

Phone text fields use a 16px size so iOS Safari does not zoom on focus. The viewport includes `viewport-fit=cover`, and the bottom bar plus the Trade bar sit above the home indicator. The mobile Trade sheet keeps Buy or Sign in to trade on screen.

A market title with a long unbroken token wraps inside the header, so the probability, outcome label, and delta stay on screen at 360px and 390px. The inline reply send arrow posts on tap as well as Ctrl+Enter. Homepage All / For you / Saved stay on one line, and the header wraps instead of overflowing a 360px phone.

## Round 45

The market comment list matches the Manifold thread: each comment is a 32px avatar beside a tinted bubble, replies use a 16px avatar and a 2px curved elbow, and threads stack with a 12px gap under the Sort by menu. The header is the author, an optional creator scales mark, a Bot pill, an inline trade or holding phrase, and a compact timestamp that links to `#comment-<id>`. A ••• menu copies the link and, for the author, edits or deletes. The bubble footer holds the reply toggle, Reply, and a heart. Signed-out hearts stay disabled. On the replica, likes stay in the browser because the social canister does not store them. Live ICP comments join trades, open orders, and share books, pick a stable avatar color per principal, mark the market creator, and flatten replies to one level. Internal `/market/<slug>` and `/m/<slug>` links render a compact market preview card. The 2px trunk under a parent avatar runs the full comment height into the first reply elbow, and each elbow is a transparent border curve with no fill.

## Round 44

The market comment composer matches the Manifold comment box: a 32px avatar sits to the left of one rounded field, the signed-in account shows its colored initial, and a signed-out visitor sees a muted silhouette. The textarea has no inner border or focus ring. A filled plus opens the same insert menu, and a filled send arrow posts. Comment order is a right-aligned “Sort by: Newest” menu under the box, with Newest, Oldest, and Most liked.

## Round 43

The market chart starts at the left edge of the main column and ends 10px before the right-hand tick labels. Binary and scalar charts put the live value pill on that right rail, with a small dot at the end of the line. Categorical and independent charts stay clear of interior badges. Three to five UTC time labels sit on the baseline, with Now at the right when the series is live.

Categorical and independent outcome lists clip hover and selected rows to the rounded container. The market toolbar is a row of borderless 28px ghost icons: bookmark, price alert, share, and a More menu for Report. Creator Update and Close time sit in that menu; Resolve stays a compact text button. A scalar largest fill, activity row, holder column, and comment badge names Higher or Lower.

The comment box is one bordered composer. The placeholder is “What is your prediction?”. A plus menu inserts an image, GIF, embed, market chip, or emoji, and a send arrow posts the comment. Images, GIFs, embeds, and market chips render from sanitized markdown. The social canister still stores a plain comment of at most 2000 characters, so a local image is compressed to fit that limit.

## Round 42

The market page main column is an editorial desk. Save, Report, Share, and the price alert sit on the metadata row. The hero figure uses tabular numbers, a separate unit, and a timeframe delta. The chart puts ticks on the right, draws a live value line, and shows a hover crosshair. Scalar charts and alerts use the market unit. Volume, liquidity, depth, and the largest fill sit in a hairline metrics strip. The scalar expected-value block is a tick-marked settlement ruler. Resolution criteria are editorial prose under a hairline, not a boxed card.

`html` reserves a stable scrollbar gutter, and sidebar nav rows keep one font weight, so switching Home, Topics, Portfolio, Leaderboard, Notifications, Create, or a market does not shift the shell. The TriggerPoint GLOBAL lockup fits the two-column sidebar without clipping GLOBAL. Categorical and independent outcome fills keep a square right edge inside the rounded track.

## Round 1

First play-money desk: binary CPMM, accounts, feed, market page, comments, portfolio, and leaderboard. Seeded markets and the 1,000 TP grant.

## Round 2

Multiple-choice markets, sells, and the activity and holders tabs. Charts gained history from the seed.

## Round 3

Contrast pass on the dark theme, Euro 2028 close date, polls, a visible order book, and a portfolio profit chart.

## Round 4

Liquidity display and subsidies, a creator self-trade block, chart ranges, position markers, markdown criteria, comment likes and edits, related markets, and embed pages.

## Round 5

Three themes: Atelier, Stone, and Charcoal. The switch is stored in `localStorage` and applied before paint.

## Round 6

Command palette, creator updates, follows and tips, and the public `/api/v0` read API with a developers page.

## Round 7

Numeric and date-bucket markets, topic pages, bookmarks with move alerts, streaks and a daily quest, calibration on the leaderboard, and the Docker / Render start path. Merged to `main`.

## Round 8

Two attempts. The editorial redesign (pull request #3) was closed without merging. The owner kept the Round 7 layout.

The features that stayed are on pull request #4: market briefs, resolution confidence, probability alerts, a portfolio allocation, keyboard shortcuts, and English / 简体中文 for the shell, feed, market page, and trade panel. The Atelier buy button uses a lighter olive so the label reads on the dark trade panel.

## Round 9

Organization on the same layout.

- Activity filters by trader and side. Holders state that the list is the largest open positions. About shows how many of the creator's markets have resolved.
- Anyone signed in can flag a market. `/moderation` lists open flags and can dismiss them. There is no admin role.
- Create flow: binary, choice, and numeric templates, a preview, and a duplicate-title warning.
- Portfolio: open / settled filter and a CSV download of positions and trades.
- `/search` filters by status, topic, type, and closing window, and can save a search. The command palette lists recent searches.
- Notifications group by type and still mark all read. `/settings` edits the profile, the browser language and theme, and per-type notification preferences.
- API errors are `{ error, code }`. `error.tsx` and `not-found.tsx` offer a way back. `e2e/smoke.mjs` covers sign-in and the Culture topic.
- New topic **Culture** (`culture`). Blurb: "Film, music, games, and the stories everyone talks about." Simplified Chinese: 文娱. Seeded markets: Best Picture studio (`oscars-picture-2027`), top-film gross (`top-film-gross-2027`), GTA VI on sale (`gta-vi-october-2027`), and a Netflix global-chart question (`netflix-global-h1-2027`). All four close in 2027 and have price history.
- `docs/` and `AGENTS.md` describe the repo for the next agent. Docs are updated in the same round as the code.

## Round 10

The layout stays the Round 7 desk.

- A market past its close shows “Closed, awaiting resolution” and rejects new trades, limits, and subsidies. The creator can still settle it YES, NO, partial (a probability), or N/A / cancel.
- For 48 hours after a resolution, another trader can post a dispute. It stays on the market and notifies the creator.
- Replies stay one level deep. `@name` mentions notify that person. Comments render the same sanitized markdown as the criteria (bold, italic, links).
- Portfolio “Sell” quotes the payout and the price impact, then asks for confirmation.
- The feed loads eight markets at a time, with Load more. Compact density is stored on the user. Sort includes Newly resolved. Closing soon was already there.
- The trade ticket labels the probability move as price impact. Each market has an Open Graph image at `/market/[slug]/opengraph-image`.
- A first-run welcome sheet explains play money, trading, and the shortcuts. Dismissing it is remembered in the browser.
- `npm run check:integrity` checks balances, pool bounds, answer probabilities, and trade ranges. CI runs it. `e2e/smoke.mjs` signs in, trades, creates, comments, and resolves.

## Round 11

The feed search is one command bar. Typed tokens (`topic:ai`, `status:open`, `type:numeric`, `creator:@name`, `closes:<30d`, `vol:>1000`, `prob:>60`) become removable chips. Suggestions group markets, topics, people, and comments. A single row holds the sort, a Filters sheet (status, type, topics including Culture, closing window, probability, volume, liquidity, creator, and my activity), and a list / grid / compact toggle. Active filters and the result count live in the URL. An empty result names the filter that would bring markets back. `/` focuses the field. On the home page, Cmd/Ctrl+K focuses it too. `/api/search` and `/api/v0/markets` understand the same params. The parser is `src/lib/search-query.ts`.

The filter sheet’s section titles are Status and Type, each with an explicit All. On a wide screen the sheet hangs from the Filters button, scrolls inside a max height, and keeps Reset, Save, and Show results in a sticky footer. On a phone it is a bottom sheet with a handle, a scrolling body, and that same footer above the tab bar. Probability is a two-handle range with live minimum and maximum labels. The suggestion list stacks above the sort row, with its own shadow, and closes on Escape or an outside click.

## Round 12

The phone filter sheet keeps its drag handle and title in a header, so the Status row is not covered. On a short desktop window the sheet’s max height stays inside the viewport.

A signed-in language and theme are stored on the user. The next browser applies them after sign-in. Changing the switch still writes `localStorage` and also `POST /api/settings`.

A flag stays open until two people who did not file it agree. The queue shows the count.

Limit orders work on multiple-choice and numeric markets. The order names one answer and a maximum probability. Binary limits are unchanged. Polls still have no limit book.

The share menu shows the question, topic, and probability above Copy link.

On a phone, the portfolio allocation list truncates long questions, and the positions table scrolls inside its card instead of widening the page.

## Round 13

Theme screenshots now click the theme control and wait for `data-theme` and `--canvas` before capture. The three files for one view must differ.

A flag is dismissed by a resolver, not by any two accounts. Elena Voss is the seeded resolver. Recent searches are stored on the user, not only in the browser. Settings can mint, rotate, and revoke a read API key. `/api/v0` still answers without a key, and rejects a key that does not match. A stake, subsidy, tip, or limit above 100,000 TP is refused. The trade and create buttons ignore a second click while the first request is in flight. Escape closes the filter sheet.

Stone's quiet gray and the yes/no chip colors were too light on the page. Charcoal's trade panel now sits on a lighter surface with a clearer border, so it does not disappear into the page.

## Round 14

An Internet Computer deployment sits beside the Next.js app. Rust canisters (`router`, `market_shard`, `ledger_shard`, `social`) use stable memory. The router installs another market shard when a shard's market count crosses a limit, and it refuses to do that when cycles are low. Buys reserve TP, then commit it into the market pot, and a missed commit can be expired. The static UI in `icp/` reuses the desk components. Numeric markets, limit orders, and the social graph are not on the canisters yet. See `docs/ICP_MIGRATION.md`.

## Round 15

Creating a market debits the ante. Resolution pays shareholders, or refunds invested cash on cancel, through the ledger. A spawn lease makes a second shard install wait. Traders can set a display name. Limit orders, numeric and multiple-choice markets, price points, trade history, portfolio positions, and the command-bar filters run on the canisters. Mainnet install is `scripts/deploy-ic.sh`. The first install, on 10 December 2026, used `--mode install` because the canisters were empty, then left them ready for `--mode upgrade`. The live desk is https://bhxfb-wqaaa-aaaap-qvdjq-cai.icp0.io. Polls, comments, and the social graph are still not migrated.

## Round 41

The replica desk reuses one anonymous `HttpAgent` and one signed-in agent instead of creating four actors on every read. Sign-in and sign-out drop the signed-in cache. Home, portfolio, and notifications keep the last successful payload in memory, so returning to those screens paints immediately and then refreshes. Home asks the registry, the market list, and the feed search together, then fills card activity in parallel. A market card starts `get_market` and `activity` on hover, pointer down, or focus. The market page seeds from that cache, loads the pool and the activity together, and fetches comments (and a poll tally only for categorical, numeric, independent, and poll markets) after the trade desk is on screen. A later refresh updates the page in place.

Scalar cards and the scalar trade desk print the settlement unit (`7.11 launches`, `150.5k USD`) and the real low/high bounds. The slider sits at `(estimate − low) / (high − low)`. The chart heading is Expected value. The brief says buy Higher or buy Lower. The trade preview starts at the same expected value as the headline. The trade column wraps long figures so they stay inside the panel at 1280px and 1440px.

## Round 40

The card header’s `(Closes …)` / `(Closed …)` label is regular weight, matching the category and the days-left label.

Independent and scalar markets can be created and traded. Each independent answer is its own YES/NO pool: buying one answer moves only that price, and both YES and NO shares are stored on the existing tail books as `answer:YES` / `answer:NO`. A scalar market keeps its bounds in the tail (`bound-low` / `bound-high`) and trades Higher / Lower on a binary pool. The expected value is `low + long × (high − low)`. Older independent rows with a zero pool open that submarket on the first trade. Older scalar rows that still store the bounds on `yes`/`no` migrate those bounds into the tail on the first trade. Market, tail, and trading-book memory ids 0–6 are unchanged. The replica trade panel loads holdings from the tail books, so Sell works after a buy. Categorical optimistic preview updates every sibling price. Independent preview updates only the traded answer.

## Round 39

The market card title is Readex Pro at regular weight, with a line height of 1.4 and a fixed 4.2em slot. A one-line or two-line question leaves the empty lines in place, so the probability panel, the outcome bars, and the scalar range start at the same height on every card in a row. A longer question still clamps at three lines. Hover on Atelier is `#2E8B3C` / `#59B843`, and on Stone `#2A8249` / `#52B36A`. Charcoal stays `#B5D17A` / `#7C9A47`.

## Round 38

A funded Fast balance trades inside the market shard. `buy`, `buy_choice`, `sell`, and `sell_choice` do not call the ledger when the stake fits in that balance, so the update is one consensus round. The receipt adds `|tbal:<balance>` and still appends `|bal:<wallet>` when the wallet was charged. If the Fast balance is short, the buy falls back to `charge`. A sell always credits the Fast balance. Deposit pulls TP with `charge` into a shard custody pot. Withdraw debits the Fast balance before the ledger pays it back, and restores the debit if that pay is refused. Resolution pays the market ledger pot first and the custody pot for escrow, and leaves trading balances in place. The books are new stable memory: id 5 for the trading book and id 6 for deposit and withdraw keys. Markets, tails, and the ledger balance book are not rewritten. The trade panel shows Fast and Wallet, a deposit and withdraw control, and a Pending on-chain / Confirmed pill. The probability moves from the local preview before the receipt returns, and rolls back if the trade fails. Nothing in this round is deployed.

## Round 37

A buy debits with one ledger call, `charge`, instead of `reserve` then `commit`. The same key returns the balance from the first debit and does not charge again. If the shard cannot apply the trade, `refund_commit` and `refund_charge` put that TP back. `reserve`, `commit`, and `release` stay for limit orders, the ante, and older callers. The buy receipt grows a `|bal:<balance>` field; the earlier fields are unchanged. The router index update and a limit fill run on a zero-delay timer after the trade has replied, and a market with no resting limit does not call the ledger to fill. The desk fires the price note in the background and reads the balance from the receipt, so the submit button is not held for `my_balance` or `note_price`. A comment typed with the trade is still posted, and it does not hold the confirmation. Upgrade `ledger_shard` first, then `market_shard`, then the router's stored market-shard wasm, then the frontend. The balance book on memory id 0 is not rewritten. Charge balances are a new map on memory id 8.

## Round 36

Hovering a market card turns the border and the title the same olive, together, over 150ms. The category and the days-left label in the header stay regular weight. Atelier uses `#3F5E2A` on the title and `#88A652` on the border. Stone uses `#3D5342` and `#8C9A68`. Charcoal uses `#B5D17A` and `#7C9A47`. The card corner stays 12px in Atelier. The theme rule that set every surface to 18px no longer wins.

## Round 35

The desk sans is Inter, loaded by Next and shipped as woff2 on the asset canister. Feed cards are tighter: 12px corners, a 6px panel, 24px bars with a 4px radius, and 28px footer buttons. Each multiple-choice card takes its own three colours from the six bar tokens, chosen from the slug so a reload does not reshuffle them. The big figure is a softer purple.

## Round 34

Feed cards match the four-type reference more closely. Outcome bars are ranked: warm yellow, salmon, then soft blue, on a light track, with the percent in bold at the right. The panel’s outcome name is dark and the big figure is a lighter purple. The type control is a bordered rectangle the same height as Trade. Categorical and independent cards always show “+N more answers”.

## Round 33

`reset_market_wasm` clears the market-shard wasm template on router memory id 5. `append_market_wasm` still only appends, so uploading over the blob already stored (`market_wasm_hash` `000be3e0…`) would have concatenated the new file onto it. The registry and the market index are not touched. `scripts/deploy-ic.sh` calls reset before the chunked upload when the hash differs, then checks `market_wasm_hash`. A deploy of this change upgrades the router only.

## Round 32

The binary sparkline is drawn on a 0–1 scale. A constant series used to sit on the bottom pad, because the chart stretched whatever range it was given and a flat price has no range. A market with no points in the last 7 days is now a flat line at the current probability, so 86% sits near the top and 40% sits below the middle. On the replica, each `activity` point is `{ t, p }`: `t` is milliseconds and `p` is a 0–1 probability, the same unit as `Market.probability`. The ICP feed copies those points onto the card. It does not treat them as percents or basis points.

## Round 31

`docs/MARKET_MECHANICS_REVIEW.md` compares the four-mode note with the canisters. Independent prices stay as given, and a scalar payout is the clamped linear share of the range. The market shard can open both kinds without new stable-memory fields, and it refuses a buy or a sell before any pool write. An unreadable tail panics instead of being replaced with an empty book. A deploy of this Rust change upgrades `market_shard` only, with Rust 1.88.

## Round 30

Cards for all four modes share one header and footer. Binary shows Current probability and a 7-day sparkline. Categorical and independent markets show the top three coloured bars. A scalar market shows the implied estimate and the settlement range. A money bucket still reads “$100,000 – $149,999”. The market page names Independent and Scalar, and a scalar headline shows the estimate with its unit.

## Round 29

Every feed card uses one footer: volume, traders, and the UTC close on the left, Trade on the right, pinned to the bottom of the card so a row lines up. The question clamps at three lines. A binary card shows a tinted “Current probability” panel for Yes and a 140px sparkline of the stored history. The Yes and No buttons are gone. A multiple-choice, numeric, or poll card keeps the leading-outcome panel. Its rows are full-width rounded bars, sorted by probability, in a stable palette colour. The top three show, then “+N more answers”. Name badges are gone. A money bucket still reads “$100,000 – $149,999”.

## Round 28

Multiple-choice, numeric, and poll cards put the question across the full width. A tinted panel names the leading outcome and shows its accent percent. Each visible outcome has its label, a bold percent, and a rounded bar on a light accent track. The leader’s label is accent and semibold, and its bar is the full accent and a step thicker. A name such as NVIDIA gets a small rounded initial; a numeric range does not. Lists longer than four rows still end in “+N more”. The footer is one muted line — volume, traders, and the UTC close — with Trade on the same row. A bucket stored as “100,000 to 149,999” is shown in full as “$100,000 – $149,999”. Binary cards are unchanged.

## Round 27

Binary feed cards put the question on the left and the accent percent on the right, with CHANCE under the number. A full-width sparkline draws the stored YES probability history in the theme’s green (`--yes`). A market with no points draws a flat line at the current price. Yes and No are equal buttons, label on the left and the price in cents on the right, using the yes and no tints. Charcoal keeps the darker tints already on those tokens. Each button opens the market with `?side=YES` or `?side=NO`, and the trade panel starts on that side. The footer is one muted line: volume, traders, and the UTC close. Multiple-choice, numeric, and poll cards stay on the Round 26 layout.

## Round 26

The feed card matches the reference desk card. A round avatar, the creator’s name, and the topic sit on one line. The question is bold and clamps at three lines. Under it, a large probability uses the theme accent, with “Market probability” beneath, and the leading outcome’s label sits opposite “Leading outcome”. A segmented bar gives one piece to each outcome; the leader uses the accent and the rest use the pill tone. Outcome rows show the label and a bold percent, the leader in the accent, and lists longer than four rows end in “+N more”. The footer is a volume and trader count, the UTC close date, and a Trade button in the existing primary style. Binary markets use the same card: the large percent is YES, and Yes and No are the two rows. Resolved markets keep the layout and replace Trade with the resolution. The sparkline and the inline yes/no stake are gone from the card.

## Round 25

The centered shell matches Manifold’s desktop grid, measured in headless Chromium on 17 December 2026. Manifold’s outer box is `mx-auto w-full max-w-[1440px] lg:grid lg:grid-cols-12` with no column gap. The sidebar is `lg:col-span-2` and `px-2`. The main column is `col-span-7` and `lg:px-4`. The last three columns are empty. At 1280 the columns are 213px, 747px, and 320px, and the box is the full viewport. At 1440 they are 240px, 840px, and 360px, still flush with the viewport. At 1920 the box stays 1440px and the side gutters are 240px each. Below the `lg` breakpoint the nav is hidden and the page is one column.

Our shell uses that same `max-w-[1440px]` and 12-column grid. The sidebar is 2 columns, the feed is 7, and the right rail is the 3 columns Manifold leaves empty. The old shell was `max-w-[1360px]`, with a fixed 248px sidebar and a fixed 300px rail. Phones and tablets stay stacked. Card styles, type, themes, the logo, and the More menu are unchanged.

## Round 24

The logo is static. Five dots in `#76B033` sit beside TriggerPoint in `#9DBC22`, with GLOBAL in `#748D5B` on the same baseline at about 45% of that size, in the regular weight of the UI sans. The colours stay the same in Atelier, Stone, and Charcoal. The rising and falling fork, the red and green cycle, and the reduced-motion colour branch are gone. The phone header uses a smaller copy of the same line. `public/brand/triggerpoint-wordmark.svg` is that lockup. The square mark, favicon, and apple touch icon are the same five dots, centred, with a dark neutral ground where the file needs one. The same files are under `icp/public`.

The sidebar order is the logo, Home, Topics, Portfolio, Leaderboard, Notifications, a full-width Create market button, and a More row. Sign in, Create account, the play-money note, the API reference, and the theme switch are no longer in the sidebar footer. More opens a popover: Sign in and Create account when signed out, or the name, handle, Settings, and Sign out when signed in; then Atelier, Stone, and Charcoal as a compact segment (the active choice is a light raised pill, the others are plain text, and there are no borders); then the API reference and “Play-money markets. TP has no cash value.” Escape or a click outside closes it. The phone header puts that same menu behind a menu button. The phone header still shows the balance when someone is signed in.

## Round 23

The sidebar and the phone header drop the black square. The brand block is a compact fork (one start dot, three rising, three falling) beside TriggerPoint, with GLOBAL on the same baseline in a small tracked sans. The rising dots turn green one after another, then the falling dots turn red, then they fade back to the neutral dot color, pause, and repeat on a 4.8 second CSS loop. Reduced motion keeps the colored dots still. Colors come from the theme tokens. `public/brand/triggerpoint-wordmark.svg` is the static lockup. The favicon files are unchanged.

## Round 22

Trade-panel segments (Buy/Sell, Yes/No, Market/Limit, and the amount chips) use a solid tint for the active choice and plain text for the rest. The active segment has no border and no light outline. The tracks are 40px and the chips are 36px. The submit button stays a step taller. Each theme keeps its own fill.

The sidebar and header mark is the owner's fork: a black square, a white dot, five green dots, and five red dots. Files: `public/brand/triggerpoint-logo-mark.svg`, `public/brand/triggerpoint-logo-mark-transparent.svg`, `public/favicon.svg`, `public/favicon-32.png`, and `public/apple-touch-icon.png`. The same files are copied under `icp/public` for the asset canister.

## Round 21

The owner decided the site is English only. The EN/中文 switch is gone from the sidebar, the phone header, and Settings. A saved `zh` preference in the browser or on the account is cleared, and the Chinese copy is not in the UI. The centered shell and the three themes are unchanged.

The cancelled create-form translation and the router idle-timer change were reverted and are not deployed. A deploy still skips a backend whose module hash already matches, so unchanged canisters are not reinstalled.

## Round 20

An operator who is a controller, or on the router allowlist, sees a cycles warning when any watched canister is under 2 trillion. Other visitors do not. The deploy script prints the same warning and still refuses the deploy under 1 trillion. Topic blurbs and the comment box follow 中文. The operator list is a new router map on memory id 9. The registry maps are not rewritten.

## Round 19

Show more, Distribution, the bucket caption, and the footer API link follow 中文. The trade panel says “若结果为「是」可得” instead of a glued phrase, and the market brief uses 「是」 and 「否」. Read API keys are hashed in two new ledger maps (memory ids 6 and 7). The balance book on memory id 0 is not rewritten. Rotating a key invalidates the previous one.

The owner approved a centered shell. Sidebar, feed, and rail sit together in one `max-w-[1360px]` container. Wide screens keep empty margins on both sides. Desktop still shows two cards per row. Phones and tablets stay as they were.

## Round 18

The market page, trade panel, order book, portfolio, notifications, topics, and create form follow 中文. Price charts replay the opening pool and each stored trade, so a market that moved no longer draws a flat line at the last price. Price alerts live in a new social stable map (memory id 1). The comment book on memory id 0 is not rewritten.

## Round 17

Choice and numeric markets count distinct holders the same way binary markets do. An upgrade fills that count from the books already stored with each market. It does not rewrite pools or the ledger. The home draws cards as soon as the market list arrives, then fills answer bars in the background. Card Trade buttons, topic names, and the rail topic list follow 中文. A saved search stays in this browser.

## Round 16

Comments, poll votes, follows, notifications, bookmarks, flags, and disputes have a social canister and engine tests. The home page uses the full width: the feed sits against the sidebar, two cards per row on desktop, and the rail is pinned to the right edge with trending topics, closing markets, new markets, and top traders. Close dates are labeled in UTC. A one-result count is singular. A new Internet Identity account can set a display name and handle, or skip. Trader counts on cards come from the market record, not a search row that omitted them. Fraunces and Outfit are served by the asset canister.

## Known gaps

See `docs/ROADMAP.md`. The important ones: anonymous public reads are still allowed, and a seed does not add markets to an existing database.
