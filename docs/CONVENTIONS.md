# Conventions

TypeScript, function components, and the existing Tailwind tokens. Match the surrounding file. Do not add a new visual system. Prefer a server page that fetches and a client component that posts.

## Commands

```bash
npm test            # vitest, including market-service against a temp SQLite file
npm run lint        # next lint
npm run typecheck   # tsc --noEmit
npm run build       # prisma generate and next build
npm run dev         # db push, seed if empty, next dev
npm run seed        # db push, then seedDatabase (no-op if markets exist)
npm run check:integrity
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, test, the integrity check, the production build, and `e2e/smoke.mjs` on Node 22. Locally, with the app listening, `TPG_BASE=http://127.0.0.1:3464 node e2e/smoke.mjs`. Install the browser once with `npx playwright install chromium`.

To reseed, stop the app, delete `prisma/dev.db`, and run `npm run seed`.

## Add a page

Create `src/app/<path>/page.tsx` as a server component. Read with `getCurrentUser` and a function in `queries.ts`. Redirect to `/signin?next=` when the page is private. Reuse `surface`, `field`, and `btn-primary`. Add a link from the sidebar only when the page is part of daily navigation. Settings and moderation stay linked from the More menu, the palette, or the page that needs them.

## Add an API route

Create `src/app/api/.../route.ts`. Check the session, call `rateLimit(clientKey(...))`, call a function in `market-service.ts`, and return `NextResponse.json`. Throw `TradeError` for expected failures so `apiError` can set `error` and `code`. Do not write Prisma from the route if the same write belongs next to the other market writes.

## Add a model

Edit `prisma/schema.prisma`. Add the relation on both sides. Run `npx prisma generate` and `npx prisma db push`. Delete the new rows in `reset()` inside `src/lib/market-service.test.ts` before users or markets. Document the model in `docs/DATA_MODEL.md`.

## Add a theme token

Add the variable under `[data-theme="atelier"]`, `[data-theme="stone"]`, and `[data-theme="charcoal"]` in `src/app/globals.css`. Use it through Tailwind's existing color names (`bg-canvas`, `text-ink`). Comment bubbles use `--comment-bubble`, `--comment-embed`, and `--comment-thread`. Reply-connector hover uses `--accent`. Do not introduce a new theme id unless all three existing themes stay intact.

## Add a filter

Add the key to `FILTER_KEYS` in `src/lib/search-query.ts`, validate it in `validate`, apply it in `applyToken`, and teach `marketMatches` what it means. Round-trip it through `filtersFromParams` and `filtersToParams` so the URL stays the source of truth. Cover a valid token, an invalid one, and a match in `search-query.test.ts`. Then add a control in `src/components/command-bar.tsx` and a string in `copy.en`.

## Add a string

Add the key to `copy.en` in `src/lib/i18n.ts`. `CopyKey` is derived from that object. Call `t("theKey")` from a client component under `LangProvider`. The owner decided the site is English only. Do not add a Chinese copy or a language switch.

Topic names use `topicSomething` and a line in `topicKeys` inside `topicCopyKey`. Store the English label on `Market.topic`. Show `t(topicCopyKey(id))` on cards, the market page, and the rail.

## Tests

Put pure tests next to the module (`brief.test.ts`, `limits.test.ts`). Database tests belong in `market-service.test.ts`, which resets SQLite in `/tmp`. A new server rule needs a test there before the round is done. Do not assert on colors. Assert on numbers, slugs, and error codes.

Signed-in theme goes through `updateSettings`, not a new route. Language is English. A saved `zh` value is written back as `en`. The browser copy in `localStorage` is only the signed-out cache for theme. A screenshot of a signed-in page has to change the theme through that control, then check `data-theme`, or every theme looks like the account default.

## Seed

`seedDatabase` returns immediately when any market exists. New markets belong in the `specs` array in `src/lib/seed.ts`, with a `path` so the chart has points and a `closeOn` date when the close must be a real calendar day. Topic strings are labels (`"Culture"`), not ids.

## Brand

The sidebar and the phone header use `BrandLockup` in `src/components/shell.tsx`. The mark is five solid dots, `#76B033`, in a `0 0 23 22` viewBox: `(3.5,11.5)` r2.5, `(12,7.5)` r2, `(12,15)` r2, `(20,4)` r2, `(20,19)` r2. TriggerPoint is `#9DBC22` in the regular UI sans, and GLOBAL is `#748D5B` on the same baseline at about 45% of that size, with normal tracking. The desk lockup stays at 15px and keeps `GLOBAL` inside the two-column sidebar at 1280px and wider. The phone header scales that line down. The colours do not change with the theme. There is no animation. `public/brand/triggerpoint-wordmark.svg` is the lockup. The square files are the same dots, centred: `public/brand/triggerpoint-logo-mark.svg` and `public/favicon.svg` use a dark neutral ground, `public/brand/triggerpoint-logo-mark-transparent.svg` does not, and `public/favicon-32.png` plus `public/apple-touch-icon.png` match the square. Copy those files to `icp/public`. Sign in, the theme switch, the API reference, and the play-money note live in the More menu (`src/components/more-menu.tsx`), not in the sidebar footer. The active theme segment is a light raised pill; the other two are plain text, with no borders.

## Canisters

Rust lives under `canisters/`. The frontend that talks to them is `icp/`, built with Vite, and it reuses the components in `src/components`. Do not put `icp/` into the Next.js `tsconfig` include. Replica reads go through the cached actors in `icp/src/agent.ts`. Call `resetActorCache` after sign-in or sign-out. `npm run test:engine` runs the engine tests. A local replica needs WSL or Linux and `./scripts/dfx-deploy.sh`. The Next.js app stays the default for `npm run dev`. Replica sign-in preloads `AuthClient` in `icp/src/agent.ts` and must keep `https://identity.ic0.app` as the Internet Identity provider. The owner approved a centered shell that follows Manifold’s grid: `max-w-[1440px]`, `lg:grid-cols-12`, sidebar `lg:col-span-2`, feed `lg:col-span-7`, right rail `lg:col-span-3`, no column gap. At 1920 the side gutters are 240px. Do not pin the columns to the viewport edges. Phones and tablets stay stacked below `lg`. Below that breakpoint, navigation follows `localStorage["tpg.mobileNavPosition"]`: Right or Left icon-only side dock. A saved `bottom` value maps to Right. The default is Right. Layout mode follows `localStorage["tpg.mobileLayoutMode"]`: Classic (default) or Minimal. The phone `•••` menu also lists the five main destinations. Keep close dates in UTC.
