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
```

CI (`.github/workflows/ci.yml`) runs lint, typecheck, test, and build on Node 22. It does not run the browser smoke. With the app already listening, `node e2e/smoke.mjs` signs in as demo and checks the Culture topic. Set `TPG_BASE` if the port is not 3464. Playwright must be installed (`npx playwright install chromium` once).

To reseed, stop the app, delete `prisma/dev.db`, and run `npm run seed`.

## Add a page

Create `src/app/<path>/page.tsx` as a server component. Read with `getCurrentUser` and a function in `queries.ts`. Redirect to `/signin?next=` when the page is private. Reuse `surface`, `field`, and `btn-primary`. Add a link from the sidebar only when the page is part of daily navigation. Settings and moderation stay linked from the user card, the palette, or the page that needs them.

## Add an API route

Create `src/app/api/.../route.ts`. Check the session, call `rateLimit(clientKey(...))`, call a function in `market-service.ts`, and return `NextResponse.json`. Throw `TradeError` for expected failures so `apiError` can set `error` and `code`. Do not write Prisma from the route if the same write belongs next to the other market writes.

## Add a model

Edit `prisma/schema.prisma`. Add the relation on both sides. Run `npx prisma generate` and `npx prisma db push`. Delete the new rows in `reset()` inside `src/lib/market-service.test.ts` before users or markets. Document the model in `docs/DATA_MODEL.md`.

## Add a theme token

Add the variable under `[data-theme="atelier"]`, `[data-theme="stone"]`, and `[data-theme="charcoal"]` in `src/app/globals.css`. Use it through Tailwind's existing color names (`bg-canvas`, `text-ink`). Do not introduce a new theme id unless all three existing themes stay intact.

## Add a translation

Add the same key to `copy.en` and `copy.zh` in `src/lib/i18n.ts`. `CopyKey` is derived from the English object, so the keys must match. Call `t("theKey")` from a client component under `LangProvider`.

Topic names are the exception. Add `topicSomething` to both languages and a line in `topicKeys` inside `topicCopyKey`. Store the English label on `Market.topic`. Culture's Chinese name is 文娱.

## Tests

Put pure tests next to the module (`brief.test.ts`, `topics.test.ts`). Database tests belong in `market-service.test.ts`, which resets SQLite in `/tmp`. Do not assert on colors. Assert on numbers, slugs, and error codes.

## Seed

`seedDatabase` returns immediately when any market exists. New markets belong in the `specs` array in `src/lib/seed.ts`, with a `path` so the chart has points and a `closeOn` date when the close must be a real calendar day. Topic strings are labels (`"Culture"`), not ids.
