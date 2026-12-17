# TriggerPointGlobal

Play-money prediction markets. The desk follows the browse, trade, and resolve flow of a modern prediction market, with a constant-product market maker and a low-saturation stone, sage, and terracotta palette.

New accounts start with **1,000 TP**. TP has no cash value.

## Stack

- Next.js (App Router) and React
- TypeScript
- Tailwind CSS
- Prisma with SQLite. The models are Postgres-compatible: change the datasource provider to `postgresql`, point `DATABASE_URL` at your database, and run `npx prisma db push`. The shipped app and the Docker image keep SQLite so a single disk can hold the desk.

## Run it

```bash
npm install
npm run dev
```

`npm run dev` creates the SQLite database, seeds it if it is empty, and starts the app at [http://localhost:3000](http://localhost:3000). The browse feed is at [http://localhost:3000/?fy=0](http://localhost:3000/?fy=0).

Open **Continue as demo** on the sign-in page to trade immediately. The demo password is `demo` if you would rather type it. Other seeded desks use the username as the password (`elena`, `marcus`, `priya`, …).

### Internet Computer replica

The Next.js app above is unchanged. A second frontend in `icp/` talks to Rust canisters. On Windows, use WSL: the replica is a Linux program.

```powershell
wsl
cd /path/to/trigger-point-global
./scripts/dfx-deploy.sh
./scripts/force-shard.sh
```

The deploy script prints the local URL (`http://<frontend-id>.localhost:4943`). Details, the canister map, and mainnet steps are in `docs/ICP_MIGRATION.md`.

### Other commands

```bash
npm test          # CPMM math, ledger conservation, and database trades
npm run typecheck
npm run lint
npm run build
npm start         # production; seeds first if the database is empty
npm run seed      # idempotent: does nothing if markets already exist
```

To reseed from scratch, stop the app, delete `prisma/dev.db`, and run `npm run seed`.

## Production on this machine

`npm start` applies the schema, seeds an empty database, and listens on `PORT` (3000 if unset), on every interface.

```bash
npm run build
PORT=3464 npm start
```

Open [http://127.0.0.1:3464](http://127.0.0.1:3464). The first boot creates `prisma/dev.db` and the seeded markets. Later boots keep that file.

## Deploy with a persistent disk

The `Dockerfile` runs the same production path. `render.yaml` mounts a disk at `/app/prisma`, which is where SQLite writes `dev.db`.

Render:

1. Push this repository.
2. New Blueprint, point it at `render.yaml`.
3. Set nothing else. `AUTH_SECRET` is generated, and the disk survives deploys.

Any host with Docker and a volume:

```bash
docker build -t triggerpoint-global .
docker run --rm -p 3464:3000 -v tpg-data:/app/prisma -e AUTH_SECRET=replace-me triggerpoint-global
```

The volume must stay mounted at `/app/prisma`. Without it, the next container starts from an empty database and seeds again.

## What’s included

- Market feed with search, topics, sort, and binary / multiple-choice filters
- Feed cards with a Trade button, and a sticky trade ticket (a bottom sheet on small screens)
- CPMM-1 binary pools and a fixed-product multiple-choice pool, including sells
- Probability history with 1D / 1W / 1M / ALL
- Comments with replies, an activity log, holders, and resolution criteria
- Create a market, then resolve it YES, NO, at a percentage, to an answer, or N/A
- Portfolio, public profiles, leaderboard, and notifications
- Twenty seeded markets with historical trades so the charts are already alive
- Numeric bucket markets, topic pages, a saved-market feed, streaks, calibration on the leaderboard, and three themes: Atelier, Stone, and Charcoal

The trading rules live in `src/lib/cpmm.ts` and `src/lib/ledger.ts`. Buys, sells, percentage resolutions, and cancellations conserve the supply of TP.

Topics include **Culture** (film, music, games). The Chinese UI calls it 文娱. An existing database does not pick up new seed markets until you delete `prisma/dev.db` and seed again.

## Docs

Start with [AGENTS.md](AGENTS.md) if you are changing the repo. The map is in [docs/](docs/ARCHITECTURE.md):

- [Architecture](docs/ARCHITECTURE.md)
- [Data model](docs/DATA_MODEL.md)
- [Market engine](docs/MARKET_ENGINE.md)
- [API](docs/API.md)
- [Features](docs/FEATURES.md)
- [Conventions](docs/CONVENTIONS.md)
- [Roadmap](docs/ROADMAP.md)
- [Changelog](docs/CHANGELOG.md)
