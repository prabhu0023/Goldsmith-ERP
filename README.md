# Goldsmith-ERP

JGD Enterprise Suite for Jai Gulab Dev Jewellers. Today the web app is the clickable prototype on in-memory demo data; the api is a minimal Node + TypeScript server that grows from EP-02 onward. Planning documents are in [docs/](docs/).

## Layout

npm workspaces monorepo:

| Package | Folder | What it holds |
| --- | --- | --- |
| `@goldsmith/shared` | `packages/shared` | Pure domain rules (weights, match, leads, edits, clock) and types. No React, no I/O. Used by both web and api. |
| `@goldsmith/web` | `packages/web` | React 19 + Vite 8 + Tailwind 4 app (the prototype). |
| `@goldsmith/api` | `packages/api` | Express + TypeScript API. Health endpoint today; database in EP-02, sign-in in EP-04. |

Do not copy a shared module into web or api: `npm run lint` fails and names the copy.

## Prerequisites

Node 22.18 or newer (the team uses Node 26, see `.nvmrc`) and npm 11.

## Install

```sh
npm ci            # or npm install when you change dependencies
```

## Configure

All configuration comes from environment variables. `.env.example` lists every variable with no values.

```sh
cp .env.example .env
```

Fill in at least `APP_ENV=development`, `APP_URL=http://localhost:3000` and `SESSION_SECRET` (32 or more characters, e.g. `openssl rand -hex 32`). `.env` is git-ignored; never commit a real value. The api refuses to start and names the variable when a required one is missing. Staging and production values are set in the hosting provider's secret store (decision D1a), never in a file.

## Run

```sh
npm run dev
```

This starts web on http://localhost:3000 (`WEB_PORT`) and the api on http://localhost:4000 (`API_PORT`); check http://localhost:4000/health. Editing `packages/shared` reloads web and restarts the api. If either process stops, the other is stopped too and the output names the one that failed. Press Ctrl+C to stop both.

One package only: `npm run dev -w @goldsmith/web` (needs no `.env`) or `npm run dev -w @goldsmith/api`.

Two branches at once on one machine: give each worktree its own lane (`LANE=a`, `LANE=b`) for separate databases and ports. See [docs/setup/parallel-lanes.md](docs/setup/parallel-lanes.md).

The api's endpoints, error format and how to add an operation are in [docs/setup/api.md](docs/setup/api.md). How a web screen reads and writes server data (queries, actions, live events, weights, moving a screen off the prototype store) is in [docs/setup/web-data.md](docs/setup/web-data.md). The web and the api need a signed-in session (EP-04). Seeded users have no password yet: give one a password with `npm run db:dev-password -- "Rajesh Verma" "counter-2026"`, then sign in on the web with phone `98410 11111`, or see docs/setup/api.md for signing in with curl.
Karigar portal (EP-20): the `k-jobs` phone screen, its operations, sentences and acceptance map are in [docs/setup/karigar-portal.md](docs/setup/karigar-portal.md).
Customers (EP-17): operations, consent, phone matching, erase and the acceptance map are in [docs/setup/customers.md](docs/setup/customers.md).
Leads (EP-28, EP-29): manual intake, automatic WhatsApp and email (SES) intake, review and keep, inbox, SLA, decisions and the acceptance map are in [docs/setup/leads.md](docs/setup/leads.md).
Gmail lead intake: a poller reads one Gmail mailbox every 15 minutes and makes a lead from each order-inquiry email; the OAuth set-up, variables and how to run it are in [docs/setup/leads.md](docs/setup/leads.md#gmail-lead-intake).
Lead conversion (EP-30): link a lead line to an in-stock piece or send it to make; the operations, rules and acceptance map are in the EP-30 section of [docs/setup/leads.md](docs/setup/leads.md#ep-30-lead-conversion).
Scale registry (EP-14): the owner's register, edit and retire of scales with their audit entries, the scale picker, the last scale remembered for the session, the server ceiling (G10) and the capacity warning are in [docs/setup/scales.md](docs/setup/scales.md).
Parcel intake and tagging (EP-21): arrival, trays, tags, photos, checks, send-back, freeze, live tags and presence, with the acceptance map, are in [docs/setup/parcels.md](docs/setup/parcels.md).
Stock and piece lifecycle (EP-22): the six states, the one transition function, the stock screen, live stock events and the acceptance map are in [docs/setup/stock.md](docs/setup/stock.md).

Edit proposals (EP-25): propose, agree with a WhatsApp token, apply or refuse, the token limits, void on sale or scrap and the acceptance map are in [docs/setup/edits.md](docs/setup/edits.md).
Scrap (EP-27): the scrap request, the owner's mark-as-scrap and decline, the gold back in the pool, the aged-piece pick list, the scrap screens and the acceptance map are in [docs/setup/scrap.md](docs/setup/scrap.md).
Stock-out (EP-26): the sale operation and its transaction, the seller count, the stock-out screen, the seams and the acceptance map are in [docs/setup/stock-out.md](docs/setup/stock-out.md).
Touch estimates: the estimate rules, operations, tables, sentences and acceptance map are in [docs/setup/estimates.md](docs/setup/estimates.md).
Exact-match gate and owner clearance (EP-23): the verdict, release, send-back, re-check, accept-loss and the karigar's recent gaps, with the acceptance map, are in [docs/setup/match-gate.md](docs/setup/match-gate.md).
Stop the line (EP-24): raising and clearing a problem on a parcel, job or piece, the freeze and restore rules, live events, audit and the acceptance map are in [docs/setup/problems.md](docs/setup/problems.md).
Shop settings (EP-13): the owner's decisions, the settings page and the acceptance map are in [docs/setup/settings.md](docs/setup/settings.md).
Background jobs (scheduler, job list, configuration, open items) are described in [docs/setup/jobs.md](docs/setup/jobs.md).

Notifications (EP-11: rules per event, channels, templates, Gmail email, the WhatsApp seam) are described in [docs/setup/notifications.md](docs/setup/notifications.md).

WhatsApp (EP-12: Meta WhatsApp Cloud API, `WHATSAPP_*` variables, templates, sends, the signed webhook, opt-out and receipts) is described in [docs/setup/whatsapp.md](docs/setup/whatsapp.md).

Wishes (EP-33: the birthday and anniversary queue, Send now, the 9 am auto-send, senders, message versions, preview and the sent list) are described in [docs/setup/wishes.md](docs/setup/wishes.md).
Broadcast and catalogue share (EP-34: audiences, the approved message texts, in-stock pieces by link, send, schedule, delivered, opened and replied, showcases, the public showcase link and page) are described in [docs/setup/broadcast.md](docs/setup/broadcast.md).
Decisions (EP-32: the owner's home with the exception queue, what went through today, the rules panel, where the gold is, karigars worst first, the ageing alert and the live badge) is described in [docs/setup/decisions.md](docs/setup/decisions.md).
Staff Today home (EP-31: the "needs you now" cards and their order, the start tiles, the showcase figures, today's wishes, piece search, live follow and the acceptance map) is described in [docs/setup/today.md](docs/setup/today.md).

File storage (EP-09): `npm run storage:up && npm run storage:create` starts the local S3-compatible store (SeaweedFS) and creates the lane's buckets; add the `STORAGE_*` lines from [docs/setup/files.md](docs/setup/files.md) to `.env`. Routes, limits, roles and open items are in that file.
Backup and recovery (EP-38): `npm run backup:db`, `backup:files`, `restore:db`, `drill:run` and the rest are described in [docs/setup/backup.md](docs/setup/backup.md); the restore drill is in [docs/setup/restore-drill.md](docs/setup/restore-drill.md).
Observability (EP-37): JSON log lines with one request id, alerts to `ALERT_EMAIL`, `npm run ops:watch` (uptime, missed job runs, live delivery), `alerts:list`, `alerts:ack` and `ops:dashboard` are described in [docs/setup/observability.md](docs/setup/observability.md).
Security and data protection (EP-39: rate limits, consent ledger, deletion requests, access review, the audit secret guard, secret rotation with `npm run secret:record`, pen-test records with `npm run pentest:*`) is described in [docs/setup/security.md](docs/setup/security.md).
Staff walkthrough, one order from enquiry to sale in the order the shop works, with what is built and what is not: [docs/setup/staff-walkthrough.md](docs/setup/staff-walkthrough.md).
Staff end-to-end test cases, with the expected seed data and database checks: [docs/setup/e2e-test-cases-staff.md](docs/setup/e2e-test-cases-staff.md).
Frontend and backend in separate terminals (to read their logs apart): `bash scripts/run-backend.sh` and `bash scripts/run-frontend.sh` ([docs/setup/end-to-end-setup.md](docs/setup/end-to-end-setup.md#two-terminals-frontend-and-backend-logs-apart)).
One-command local setup: `bash scripts/setup-local.sh` (see [docs/setup/end-to-end-setup.md](docs/setup/end-to-end-setup.md#shortcut-one-script)).
End-to-end setup and deployment (everything in order: tools, `.env`, Docker services, database, api, web, sign-in for each role, Gmail, WhatsApp and SES, build and CI, deployment, operations, and the open items) is described in [docs/setup/end-to-end-setup.md](docs/setup/end-to-end-setup.md).
Database backend, complete (every step from a clean machine to a running database, then deployment: the two database logins, migrations, seed, pool and timeouts, audit-log protection, object store, jobs, backups and restore, monitoring, every variable and database npm script, the rules for development, staging and production, and the open deployment items) is described in [docs/setup/database-backend.md](docs/setup/database-backend.md).

## Database (local)

PostgreSQL 17 runs in Docker (`docker-compose.yml`; on macOS use Colima, `colima start`). Add these lines to `.env`:

```sh
DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_dev
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_test
```

The `postgres` / `postgres` credentials are local-only: the container listens on 127.0.0.1 and the same values never go to staging or production.

```sh
npm run db:up       # start PostgreSQL and wait until it is healthy (creates goldsmith_dev and goldsmith_test)
npm run db:create   # create the databases DATABASE_URL and TEST_DATABASE_URL name if missing (e.g. a lane's); safe to repeat
npm run db:migrate  # apply pending migrations from packages/api/migrations; "up to date" when none
npm run db:status   # each migration: version, name, applied time (UTC), checksum, state (applied, pending, changed, missing)
npm run db:new -- <name>  # create an empty packages/api/migrations/YYYYMMDDTHHMM_<name>.sql (UTC time)
npm run db:seed     # load the web prototype's data into an empty database (refuses a non-empty one and production)
npm run db:reset    # drop everything in goldsmith_dev and migrate again (refused unless APP_ENV=development)
npm run db:down     # stop the container (data stays in the pgdata volume; `docker compose down -v` deletes it)
```

To start over with demo data: `npm run db:reset && npm run db:seed`.

New migrations are named `YYYYMMDDTHHMM_<name>.sql` (UTC minute, e.g. `20261121T1030_metal_pool_ledger.sql`), so branches built in parallel never take the same number; `0001` to `0015` keep their names and run first. Rules: [docs/setup/parallel-lanes.md](docs/setup/parallel-lanes.md#migration-names).

The api database tests run against `TEST_DATABASE_URL` and wipe that database at the start of each run, so they refuse any database whose name does not end in `_test`. Without it they are skipped locally (with a notice); CI always sets it.

Weights are stored as integers of 0.0001 g (`48.65 g` is `486500`), converted only with `gramsToUnits` / `unitsToGrams` from `@goldsmith/shared`. Schema, tool choices and the EP-02 acceptance map: [docs/setup/database.md](docs/setup/database.md). The whole database setup in one place, local and deployed: [docs/setup/database-backend.md](docs/setup/database-backend.md).

## Check and build

```sh
npm run lint       # Biome lint + shared-duplicate check
npm run typecheck  # tsc --noEmit in every package
npm test           # Vitest in every package
npm run build      # shared, then web (packages/web/dist), then api (packages/api/dist)
npm run clean      # remove every package's dist
```

## CI

`.github/workflows/ci.yml` runs Lint, Typecheck, Test, Build and Secret scan (gitleaks) on every push and pull request. The Test job starts a PostgreSQL 17 service, migrates and seeds it, then runs the database tests. A green run on main stores the build as the `release-<commit sha>` artefact. Merges into main need all five checks green: see [docs/setup/branch-protection.md](docs/setup/branch-protection.md). Where the repository lives and who administers it: [docs/setup/repository.md](docs/setup/repository.md).
