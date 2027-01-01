# Database backend: complete setup and deployment guide
One document that takes a person from a clean machine to a running database backend, and from there through deployment, using only what the repository defines. It joins what is spread over [database.md](database.md), [parallel-lanes.md](parallel-lanes.md), [backup.md](backup.md), [restore-drill.md](restore-drill.md), [files.md](files.md), [security.md](security.md), [observability.md](observability.md), [jobs.md](jobs.md), [branch-protection.md](branch-protection.md) and [repository.md](repository.md), and checks each statement against the code, the migrations, `docker-compose.yml`, `.env.example`, both `package.json` files and `.github/workflows/ci.yml`. The "database backend" here means everything the api needs from PostgreSQL and its neighbours: the database and its two roles, migrations, seed, the api's connection pool, audit-log protection, the object store, background jobs, backups and restore, and the monitoring that watches them.
For the whole product (web, api, integrations, CI, deployment) see [end-to-end-setup.md](end-to-end-setup.md); this page is the database part of it.
Verified against commit `17e7137` of `main`. Where this guide and a code file disagree, the code file is right: fix this guide.
## How to read this guide
Each deployment step carries one tag, because the repository defines local development completely and deployment only in part:
| Tag | Meaning |
| --- | --- |
| **[repo]** | A repository file states it as a procedure or a rule. The file is named. |
| **[code]** | No file describes it as a procedure, but the code or SQL does exactly this. The file is named. |
| **[gap]** | The repository does not say. It is recorded in [Open items and gaps](#open-items-and-gaps) and nothing is invented. |
Contents:
- [What the database backend is](#what-the-database-backend-is)
- [What exists today](#what-exists-today)
- [Part A: local setup from a clean machine](#part-a-local-setup-from-a-clean-machine)
- [Part B: reference](#part-b-reference): [environment variables](#environment-variables), [roles](#database-roles-and-privileges), [migrations](#migrations), [pool and health](#connection-pool-timeouts-and-health), [audit log](#audit-log-protection), [seed](#seed), [object store](#object-store), [jobs](#background-jobs), [backup and restore](#backup-and-restore), [monitoring](#monitoring-and-alerts), [secrets](#secrets-and-rotation), [tests and CI](#tests-and-ci), [every npm script](#every-npm-script)
- [Part C: deployment](#part-c-deployment)
- [Open items and gaps](#open-items-and-gaps)
- [Appendix: migration inventory](#appendix-migration-inventory)
## What the database backend is
| Piece | What it is | Where it lives |
| --- | --- | --- |
| PostgreSQL 17 | The only system of record. Locally `postgres:17` in Docker; CI uses the same image as a service container; the chosen cloud target is Amazon RDS for PostgreSQL in ap-south-1 (decision D1a). | `docker-compose.yml`, `.github/workflows/ci.yml`, [PRODUCTION-SCOPE.md](../PRODUCTION-SCOPE.md) |
| Databases | `goldsmith_dev` (development), `goldsmith_test` (tests, wiped on every run). A lane adds its letter (`goldsmith_dev_a`, `goldsmith_a_test`). | `docker/postgres/init/01-test-database.sql`, `packages/api/src/lane.ts` |
| Owner role | The login in `DATABASE_URL`. Owns every table. Runs migrations, seed, reset, backups, restores and the monitoring commands. Locally `postgres`. | `packages/api/src/db/db-env.ts` |
| App role `goldsmith_app` | The login the api server uses (`APP_DATABASE_URL`). Reads and writes every table, but can only `SELECT` and `INSERT` on `audit_entries`, and owns nothing. | `packages/api/migrations/20261122T1732_ep06_audit_log.sql`, `packages/api/src/db/app-role.ts` |
| Migrations | Forward-only SQL files applied by an own runner, history in `schema_migrations`. | `packages/api/migrations/`, `packages/api/src/db/migrator.ts` |
| Seed | Loads the web prototype's data into an empty database. Never in production. | `packages/api/src/db/seed/` |
| Data layer | `pg` pool, UTC connections, `bigint` as plain numbers, shop-scoped inserts, versioned updates, per-shop code counters. | `packages/api/src/db/` |
| Object store | S3-compatible bucket for photos and PO files. Locally SeaweedFS in Docker; target Amazon S3. | `docker-compose.yml`, `packages/api/src/files/` |
| Background jobs | An in-process scheduler that stores its queue and history in PostgreSQL. No Redis. | `packages/api/src/jobs/` |
| Backups | Encrypted `pg_dump` and file copies in a host folder, restore, audit check, drill. | `packages/api/src/ops/` |
| Monitoring | Uptime check, missed-run check, alerts table, dashboard, retention. | `packages/api/src/observability/` |
Scale of the schema: 77 base tables in schema `public` on a database migrated from the current 54 migration files (counted with `information_schema.tables`, including `schema_migrations`). `npm run db:status` is the authority for the migration count.
## What exists today
| Environment | State | Source |
| --- | --- | --- |
| Local development | Built and tested. Part A. | README, `docker-compose.yml` |
| CI | Built. Lint, Typecheck, Test (with PostgreSQL 17 and SeaweedFS), Build and Secret scan on every push and pull request; the Build job of a push to `main` stores the artefact `release-<commit sha>`. | `.github/workflows/ci.yml` |
| Staging | Does not exist. The deploy job (EP-01-S12) is not started. | [followups.md](../followups.md) FU-008, FU-020; `docs/STORY-STATUS.md` |
| Production | Does not exist. Promotion (EP-01-S13) is not started. | same |
| Cloud target (decided) | AWS, Mumbai (ap-south-1): RDS for PostgreSQL, S3 for files, the Node api on an AWS compute service "chosen when deployment is built". All in one account and region, the api reaching RDS and S3 over the private network. Browsers talk only to the api, never to the database or the bucket. | PRODUCTION-SCOPE.md D1, D1a, D10; [D1-backend-approach.md](../decisions/D1-backend-approach.md) |
Part C therefore gives the deployment procedure that the code requires, tagged by how well the repository backs each step, and lists the missing decisions as gaps.
## Part A: local setup from a clean machine
Result: PostgreSQL 17 and an object store running in Docker, a migrated and seeded `goldsmith_dev`, the api answering `/health` with the database `up`, and the database tests passing.
### A1. Install the tools
| Tool | Version | Why | Source |
| --- | --- | --- | --- |
| Node.js | 22.18 or newer; the team uses 26 (`.nvmrc` holds `26`) | The api's database, storage, backup and monitoring scripts run `node --env-file-if-exists=../../.env --import tsx`; root `package.json` has `engines.node >=22.18` | README, `.nvmrc`, `package.json` |
| npm | 11 | Workspaces (`packages/shared`, `packages/web`, `packages/api`) | README |
| git | any | Clone, worktrees for lanes | [repository.md](repository.md) |
| Docker with the `docker compose` plugin | any recent | PostgreSQL and the object store; the scripts call `docker compose up -d --wait` | `package.json` scripts `db:up`, `storage:up` |
| Colima (macOS) | any | The Docker runtime on macOS: `colima start` | README "Database (local)" |
| openssl | any | Generates secrets (`openssl rand -hex 32`) | `.env.example` |
The repository does not say how to install these. On macOS a common way is Homebrew (`brew install colima docker docker-compose node`); that line is a suggestion, not repository content. `psql` and `pg_dump` are not needed on the host: backups run the container's own `pg_dump` (see [Backup and restore](#backup-and-restore)). `gitleaks` is optional and only for running the secret scan by hand ([testing.md](testing.md)).
### A2. Get the code and install dependencies
```sh
git clone https://github.com/prabhu0023/Goldsmith-ERP.git
cd Goldsmith-ERP        # the clone folder is the repository root
npm ci
```
The repository lives at `prabhu0023/Goldsmith-ERP` ([repository.md](repository.md)); its root is the product folder. Use `npm install` only when you change dependencies. After this step `.nvmrc` should match `node -v` (CI reads `.nvmrc`).
### A3. Create `.env`
```sh
cp .env.example .env
```
`.env` is git-ignored (`.gitignore` has `.env*` and `!.env.example`); never commit it and never put a real value in `.env.example`. Edit `.env` and set at least these values:
```sh
APP_ENV=development
APP_URL=http://localhost:3000
SESSION_SECRET=<64 hex characters from: openssl rand -hex 32>
DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_dev
APP_DATABASE_URL=postgres://goldsmith_app:localapp@localhost:5432/goldsmith_dev
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_test
```
- `APP_ENV`, `APP_URL` and `SESSION_SECRET` are the three variables the api refuses to start without. `SESSION_SECRET` must be at least 32 characters.
- `postgres` / `postgres` and `goldsmith_app` / `localapp` are local-only values published in the repository (README, `docker-compose.yml`, `app-role.ts`). The container listens on `127.0.0.1` only. The same values never go to staging or production.
- Leave the other variables empty: an empty line counts as unset. Every variable is explained in [Environment variables](#environment-variables).
- Every script reads `.env` itself (`--env-file-if-exists=../../.env`), and a variable already set in your shell wins over the file. The exception is `npm run db:new`, which reads nothing.
### A4. Start the Docker runtime and PostgreSQL
```sh
colima start        # macOS only; start your Docker runtime however you normally do elsewhere
npm run db:up
```
`db:up` is `docker compose up -d --wait postgres`. It starts the `postgres` service of the compose project `goldsmith-erp`, waits for its healthcheck (`pg_isready -U postgres -d goldsmith_dev`, every 2 s, up to 30 tries) and returns. What you get:
| Fact | Value |
| --- | --- |
| Image | `postgres:17` |
| Container | `goldsmith-erp-postgres-1` |
| Address | `127.0.0.1:5432` only (not reachable from other machines) |
| Superuser | `postgres` / `postgres` (`POSTGRES_USER`, `POSTGRES_PASSWORD`) |
| First database | `goldsmith_dev` (`POSTGRES_DB`) |
| Second database | `goldsmith_test`, created once by `docker/postgres/init/01-test-database.sql` on an empty volume |
| Data | Docker volume `goldsmith-erp_pgdata`; survives `npm run db:down`; removed only by `docker compose down -v` |
Run `db:up` and `db:down` from the main checkout only. From a worktree the container can be recreated because the mount path differs ([parallel-lanes.md](parallel-lanes.md)).
### A5. Start the object store (optional but recommended before the seed)
```sh
npm run storage:up
```
This is `docker compose up -d --wait objectstore`: SeaweedFS (`chrislusf/seaweedfs:4.48`) with an S3 gateway on `127.0.0.1:8333`, data in volume `goldsmith-erp_objectdata`, local-only credentials from `docker/seaweedfs/s3.json` (`goldsmith-local` / `goldsmith-local-only`). Without it the api starts with file features off and the seed skips its images. Add to `.env`:
```sh
STORAGE_ENDPOINT=http://localhost:8333
STORAGE_BUCKET=goldsmith-files
STORAGE_ACCESS_KEY_ID=goldsmith-local
STORAGE_SECRET_ACCESS_KEY=goldsmith-local-only
```
Details and limits: [Object store](#object-store).
### A6. Create the databases and the app login
```sh
npm run db:create
npm run storage:create     # only when you did A5
```
`db:create` creates the databases `DATABASE_URL` and `TEST_DATABASE_URL` name when missing and prints `Created` or `Exists` for each; it never drops anything, so it is safe to repeat. With `APP_ENV=development` and `APP_DATABASE_URL` set it also creates the role `goldsmith_app` with `LOGIN` and the password from `APP_DATABASE_URL`, and prints `App role goldsmith_app: login ready`. Without that line the api cannot connect as the app role. `storage:create` makes the bucket `goldsmith-files` and, in development, `goldsmith-files-test`, and prints `Bucket ready  <name>`.
### A7. Apply the migrations
```sh
npm run db:migrate
npm run db:status
```
`db:migrate` prints `Applied <file>` for each file it applies, in name order, or `Database is up to date (N migrations applied).` when none is pending. `db:status` prints a table: version, name, applied time (UTC), the first 12 characters of the checksum, and state (`applied`, `pending`, `changed`, `missing`). All 54 files should read `applied`. Run `db:migrate` a second time: it must apply nothing (CI does exactly this).
### A8. Load demo data (optional)
```sh
npm run db:seed
```
Loads the web prototype's data into one shop, "Jai Gulab Dev Jewellers", in one transaction and prints the row count of each of the 41 seeded tables. It refuses a database that already has a shop. To start over: `npm run db:reset && npm run db:seed`. More: [Seed](#seed).
### A9. Start the api and check it
```sh
npm run dev                          # web on :3000 and api on :4000
# or only the api:
npm run dev -w @goldsmith/api
curl -s localhost:4000/health
```
Expected: HTTP 200 and JSON with `"status":"ok"`, `"database":"up"`, `"shared":"ok"` (the body can also carry a `whatsapp` key when a WhatsApp provider is configured; it never changes the status). Start-up log lines include `[api] ready on http://localhost:4000 (APP_ENV=development)`, `[jobs] scheduler started (poll 15000 ms)` and, with storage set, `[files] object storage bucket goldsmith-files ready`. With `APP_DATABASE_URL` unset the api uses `DATABASE_URL` and logs a warning about audit entries.
Seeded users have no password. To sign in as the owner:
```sh
npm run db:dev-password -- "Sanjay Seth" "counter-2026"
curl -s -c /tmp/jar -X POST localhost:4000/api/auth/signIn \
  -H 'content-type: application/json' -d '{"phone":"98410 33333","password":"counter-2026"}'
```
(`Sanjay Seth` is the seeded owner, `98410 33333`; the README uses `Rajesh Verma`, `98410 11111`, who is staff. `db:dev-password` and `db:dev-session` work only with `APP_ENV=development`.)
### A10. Look inside the database
```sh
docker exec goldsmith-erp-postgres-1 psql -U postgres -d goldsmith_dev -c '\dt'
docker exec goldsmith-erp-postgres-1 psql -U postgres -d goldsmith_dev -c 'select count(*) from audit_entries'
docker exec goldsmith-erp-postgres-1 psql -U goldsmith_app -d goldsmith_dev -c 'delete from audit_entries'
```
The last command must fail with `permission denied` (`42501`): that is the audit-log protection working. If `psql` asks for a password, use `PGPASSWORD=localapp`.
### A11. Run the database tests
```sh
npm test -w @goldsmith/api
```
The api global setup (`packages/api/test/db/global-setup.ts`) drops and recreates schema `public` in the database `TEST_DATABASE_URL` names, then applies every migration, then the tests run. It refuses any name that does not end in `_test`. Without `TEST_DATABASE_URL` the database suites are skipped with a notice locally; with `CI` set the run fails instead. Two api test runs in one lane must not overlap. Everything CI runs: `npm run lint && npm run typecheck && npm test && npm run build` ([testing.md](testing.md)).
### A12. Everyday commands
| Task | Command |
| --- | --- |
| Stop the database, keep the data | `npm run db:down` |
| Delete all local data | `docker compose down -v` (removes both volumes) |
| Back to demo data | `npm run db:reset && npm run db:seed` |
| New migration | `npm run db:new -- <name>` then write the SQL ([Migrations](#migrations)) |
| Second branch at the same time | Use a lane: `LANE=a` ([parallel-lanes.md](parallel-lanes.md)) |
| Take a local backup | `BACKUP_ENCRYPTION_KEY` in `.env`, then `npm run backup:db` ([Backup and restore](#backup-and-restore)) |
### A13. When something fails
| Message or symptom | Cause | Fix |
| --- | --- | --- |
| `[api] Invalid api configuration:` then a list | `loadConfig` names every missing or bad variable, never its value | Fix each named variable in `.env` |
| `DATABASE_URL is required but missing or empty` | A database command ran without `DATABASE_URL` | Set it ([A3](#a3-create-env)) |
| `APP_ENV is required but missing or empty` or `APP_ENV must be one of development, staging, production` | Database and ops commands need `APP_ENV` | Set it |
| `db:reset is refused when APP_ENV=staging` (or production) | Reset is for development only | None by design |
| `db:seed is refused when APP_ENV=production` | Seed never runs in production | None by design |
| `The database already has a shop; db:seed only fills an empty database` | Seed is for empty databases | `npm run db:reset` first (development) |
| `Migration <file> was changed after it was applied ... Nothing was applied.` | An applied file was edited | Restore the original file; write a new migration instead |
| `Applied migration <file> is missing from the migrations folder ... Nothing was applied.` | An applied file was deleted or renamed | Restore it |
| `Two migrations share number ...` | Two files have the same timestamp | Run `npm run db:new` again on the branch not yet merged and move the SQL |
| `Migration <file> failed: ...` | The SQL failed; the file and its history row rolled back together | Fix the SQL; nothing was half-applied |
| `database tests skipped: TEST_DATABASE_URL is not set` | Local tests without a test database | Set `TEST_DATABASE_URL` |
| `TEST_DATABASE_URL names database "x", which does not end in _test` | The wipe guard | Use a `_test` database |
| `[api] the database connection can change audit entries; set APP_DATABASE_URL to the goldsmith_app role` | In staging or production the api's connection owns or can alter `audit_entries` (in development it is a warning) | Point `APP_DATABASE_URL` at `goldsmith_app` |
| `[files] object storage is not reachable: ...` and exit 1 | `STORAGE_BUCKET` is set but the store did not answer at start | `npm run storage:up`, or unset `STORAGE_BUCKET` |
| `/health` answers 503 with `"database":"down"` | No database URL set, the database is not running, or it did not answer within 2 s | `npm run db:up`; check `DATABASE_URL` / `APP_DATABASE_URL` |
| `password authentication failed for user "goldsmith_app"` | The role has no login yet | `npm run db:create` with `APP_ENV=development` and `APP_DATABASE_URL` set |
| `bigint ... is outside the safe integer range` | A weight or counter beyond 2^53 | A data error; the pool refuses it instead of rounding |
## Part B: reference
### Environment variables
All configuration is environment variables. `.env.example` lists every name with no value (90 names; this section covers each one). Locally they come from the git-ignored `.env`; in staging and production they are set in the hosting provider's secret store, one separate set per environment, never in a file (decision D1a, `.env.example` header). Two rules hold everywhere: errors name the variable and never print its value, and an empty value counts as unset.
Who reads what:
| Reader | Variables | File |
| --- | --- | --- |
| The api server | Everything in `ENV_VARS`, validated once at start | `packages/api/src/config.ts` |
| Database commands (`db:*`) | `DATABASE_URL`, `APP_ENV`, `LANE`, `TEST_DATABASE_URL`, `APP_DATABASE_URL`; `db:seed` also `STORAGE_*` | `packages/api/src/db/db-env.ts` |
| Backup and restore commands | The database set, plus `BACKUP_*`, `STORAGE_*` (file commands), `ALERT_EMAIL`, `ALERT_GROUP_MINUTES` and the email sender settings | `packages/api/src/ops/ops-env.ts` |
| Monitoring commands | The database set, plus `ALERT_*`, `UPTIME_*`, `JOB_MISSED_GRACE_MINUTES`, `LIVE_LATENCY_*`, `LOG_RETENTION_DAYS`, `OBSERVABILITY_DIR`, the email sender settings | `packages/api/src/observability/watch-env.ts` |
| `storage:create` | `STORAGE_*`, `LANE`, `APP_ENV` | `packages/api/src/files/storage-config.ts`, `storage-cli.ts` |
| The web dev server and build | `WEB_PORT`, `API_PORT`, `LANE`, `DISABLE_HMR`, `VITE_*` | `packages/web/vite.config.ts` |
Scope column: **DB** is part of the database backend and Part A or C needs it; **Related** changes a behaviour that touches the database (limits, retention, jobs); **Other** belongs to another feature, is read by the api, and is listed so that none is missing.
#### Core
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `APP_ENV` | yes | none | DB | `development`, `staging` or `production`. Decides the guards in [Environment rules](#environment-rules-by-app_env). |
| `APP_URL` | yes | none | Related | Absolute URL of the web app (`http://localhost:3000` locally). Used in activation and reset links and for the live stream's `Origin` check. |
| `SESSION_SECRET` | yes | none | Related | At least 32 characters. Keys the HMAC of phones and client addresses in the rate-limit tables, signs file links and edit tokens. Generate: `openssl rand -hex 32`. Rotation: [Secrets and rotation](#secrets-and-rotation). |
| `LANE` | no | unset | DB | One letter `a` to `z` for a second worktree. Adds the letter to database names and bucket names and sets ports 4000 + n and 3000 + n. Development only. |
| `API_PORT` | no | `4000` (`4000 + n` in lane n) | DB | Port the api listens on, 0 to 65535. |
| `WEB_PORT` | no | `3000` (`3000 + n`) | Other | Web dev server port. Read only by Vite. |
| `API_MAX_BODY_BYTES` | no | `102400` | Related | Largest JSON body the api parses; bigger is refused with 413. |
| `IDEMPOTENCY_RETENTION_HOURS` | no | `24` | Related | Hours a create's idempotency key (table `idempotency_records`) is valid for a retry. Nothing deletes expired rows yet (see Open items, table growth). |
| `RELEASE_VERSION` | no | `dev` | Related | The release named in every error report. Meant to be set by the deploy, which does not exist yet. |
| `CLOUD_REGION` | no | unset | Other | Hosting region name (an India region, D10). `config.ts` reads it into the config object; no other code uses it today. |
#### Database
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `DATABASE_URL` | for every `db:*`, backup and monitoring command; optional for the api itself | none | DB | Connection string of the **owner** login. Migrations, seed, reset, backups, restores and monitoring use it. The api uses it only when `APP_DATABASE_URL` is unset. Local: `postgres://postgres:postgres@localhost:5432/goldsmith_dev`. The lane letter is added to the database name. The database name must use only `a-z`, `0-9`, `_`. |
| `APP_DATABASE_URL` | development: optional; staging and production: effectively required | unset | DB | Connection string of the `goldsmith_app` login, the one the api server uses. Staging and production stop at start when the connection could change audit entries. Local: `postgres://goldsmith_app:localapp@localhost:5432/goldsmith_dev`. Deployed: its password is a secret you generate (see [C5](#c5-provision-postgresql-and-create-the-logins-code)). |
| `DATABASE_CONNECT_TIMEOUT_MS` | no | `5000` | DB | The api's pool gives up opening a connection, or waiting for a free one, after this long. Positive integer. |
| `DATABASE_QUERY_TIMEOUT_MS` | no | `30000` | DB | The api's pool sets `statement_timeout` (server cancels) and `query_timeout` (client stops waiting) to this. Not applied to `db:migrate`. |
| `TEST_DATABASE_URL` | for the api tests | unset | DB | A database the tests may wipe; its name must end in `_test`. Unset: database tests are skipped locally, and fail when `CI` is set. Local: `postgres://postgres:postgres@localhost:5432/goldsmith_test`. |
#### Background jobs
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `JOBS_ENABLED` | no | `true` | DB | `false` keeps the scheduler off in this process; the api still serves requests. Must be exactly `true` or `false`. |
| `JOBS_POLL_INTERVAL_MS` | no | `15000` | DB | How often the scheduler looks for due jobs, 1000 to 60000. |
#### Object storage and files
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `STORAGE_BUCKET` | no | unset = file features off | DB | Bucket name; the lane is added (`goldsmith-files-b`). Tests use `<bucket>-test`. |
| `STORAGE_ACCESS_KEY_ID` | no | unset = the AWS SDK's default credential chain | DB | Access key id. Local: `goldsmith-local`. Secret store only when deployed. |
| `STORAGE_SECRET_ACCESS_KEY` | no | unset | DB | Secret key. Local: `goldsmith-local-only`. Secret store only when deployed. |
| `STORAGE_ENDPOINT` | no | unset = the provider's default endpoint | DB | S3 endpoint, absolute URL. Local: `http://localhost:8333`. Setting it switches the client to path-style addressing. Setting it without `STORAGE_BUCKET` is an error in the CLI tools. |
| `STORAGE_REGION` | no | `us-east-1` | DB | S3 region. Production should name an India region (D10, ap-south-1). |
| `FILE_MAX_BYTES` | no | `10485760` (10 MB) | Related | Largest upload. |
| `FILE_LINK_TTL_SECONDS` | no | `900` | Related | Lifetime of a signed file link. |
| `FILE_RETENTION_PO_DAYS` | no | `365` | Related | Days a purchase-order file is kept before the daily retention run removes it. |
| `FILE_RETENTION_STANDARD_DAYS` | no | unset = kept forever | Related | Days a photo, reference or bench file is kept. |
#### Sessions, sign-in limits and API limits
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `SESSION_IDLE_MINUTES` | no | `720` | Related | Idle minutes after which a session ends (table `sessions`). |
| `AUTH_RATE_WINDOW_MINUTES` | no | `15` | Related | Window of the sign-in and reset limits (table `rate_limit_counters`). |
| `AUTH_SIGN_IN_PER_PHONE` | no | `10` | Related | Sign-in attempts per phone per window. |
| `AUTH_SIGN_IN_PER_DEVICE` | no | `30` | Related | Sign-in attempts per client address per window. |
| `AUTH_RESET_PER_PHONE` | no | `3` | Related | Reset requests per phone per window. |
| `AUTH_RESET_PER_DEVICE` | no | `10` | Related | Reset requests per client address per window. |
| `API_RATE_WINDOW_SECONDS` | no | `60` | Related | Window of the general limit; `/health` is never counted. Provisional. |
| `API_RATE_PER_USER` | no | `300` | Related | Requests per signed-in user per window. |
| `API_RATE_PER_ADDRESS` | no | `1200` | Related | Requests per client address per window. See the proxy warning in [C9](#c9-put-the-api-behind-https-and-a-proxy-gap). |
| `EDIT_TOKEN_MAX_ATTEMPTS` | no | `3` | Related | Wrong tokens before an edit token is burnt. |
| `EDIT_TOKEN_PER_PROPOSAL` | no | `3` | Related | Tokens sent per proposal per window. |
| `EDIT_TOKEN_PER_OWNER` | no | `10` | Related | Tokens one owner may be sent per window. |
| `EDIT_TOKEN_WINDOW_MINUTES` | no | `15` | Related | Window of the edit-token limits. |
| `ACCESS_REVIEW_INTERVAL_DAYS` | no | `90` | Related | Days between the owner's access reviews. |
All of these must be positive integers; a bad value stops the api at start and names the variable.
#### Email and notices
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `ACCOUNT_EMAIL_MODE` | no | unset: `stub` outside production, disabled in production | Other | `stub` keeps emails in api memory at `<api>/dev/mailbox`; `gmail` sends through `smtp.gmail.com`. `stub` in production stops the api at start. |
| `GMAIL_USER` | with `gmail` | none | Other | The sending Gmail account. |
| `GMAIL_APP_PASSWORD` | with `gmail` | none | Other | A Gmail app password (Google account, Security, App passwords), never the account password. Secret store only. |
#### WhatsApp (Meta WhatsApp Cloud API)
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `WHATSAPP_DELIVERY_MODE` | no | unset: `stub` outside production, disabled in production | Other | `stub` or `whatsapp`. `stub` in production stops the api at start. |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | with `whatsapp` | none | Other | Meta WhatsApp Business Account id. |
| `WHATSAPP_PHONE_NUMBER_ID` | with `whatsapp` | none | Other | Meta phone number id of the default sender; must be one entry of `WHATSAPP_SENDERS`. |
| `WHATSAPP_ACCESS_TOKEN` | with `whatsapp` | none | Other | Meta system-user token. Secret store only. |
| `WHATSAPP_APP_SECRET` | with `whatsapp` | none | Other | Meta app secret; checks `X-Hub-Signature-256` on webhook calls. Secret store only. |
| `WHATSAPP_VERIFY_TOKEN` | with `whatsapp` | none | Other | The verify token you enter in Meta's webhook setup; you choose it (for example `openssl rand -hex 16`). Secret store only. |
| `WHATSAPP_SENDERS` | with `whatsapp` | none | Other | `Display Name\|+919800000000\|<phone number id>` entries separated by `;`. |
| `WHATSAPP_API_BASE_URL` | no | `https://graph.facebook.com/v21.0` | Other | Meta Graph API base. |
| `WHATSAPP_OPT_OUT_KEYWORDS` | no | `STOP` | Other | Comma list of whole-message replies that switch consent off (webhook). |
| `WHATSAPP_OPT_OUT_WORDS` | no | `STOP` | Other | Comma list matched by the consent function, trimmed, any case. |
#### Email intake, IMAP and LLM
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `EMAIL_INTAKE_MODE` | no | unset = off | Other | `ses` mounts `POST /api/email/inbound` and registers the `email-intake` job. |
| `EMAIL_INBOX_ADDRESS` | with `ses` | none | Other | The shop inbox; other recipients are refused. |
| `EMAIL_INTAKE_SNS_TOPIC_ARN` | with `ses` | none | Other | The only SNS topic accepted. |
| `EMAIL_INTAKE_BUCKET` | with `ses` | none | Other | S3 bucket the SES receipt rule writes raw emails to; read with the AWS SDK default credentials. |
| `EMAIL_INTAKE_REGION` | no | `ap-south-1` | Other | SES and S3 region for intake. |
| `GMAIL_INTAKE_MODE` | no | unset = off | Other | `gmail` registers the `gmail-lead-poll` job (Gmail lead intake, [leads.md](leads.md#gmail-lead-intake)). |
| `GMAIL_INTAKE_ADDRESS` | with `gmail` | none | Other | The mailbox address; the token must belong to it. |
| `GMAIL_INTAKE_CLIENT_ID` | with `gmail` | none | Other | Google OAuth client ID. |
| `GMAIL_INTAKE_CLIENT_SECRET` | with `gmail` | none | Other | Google OAuth client secret. Secret store only. |
| `GMAIL_INTAKE_REFRESH_TOKEN` | with `gmail` | none | Other | OAuth refresh token for `gmail.readonly`. Secret store only. |
| `GMAIL_INTAKE_POLL_MINUTES` | no | 15 | Other | Minutes between polls, integer 1 to 1440. |
| `GMAIL_INTAKE_MAX_MESSAGES` | no | 50 | Other | Messages read per page, integer 1 to 200. |
| `GMAIL_INTAKE_KEYWORDS` | no | built-in list | Other | Comma list of order-inquiry words; at least one if set. |
| `EMAIL_IMAP_HOST` | no | unset | Other | IMAP host. Read into the config; no code uses it today. |
| `EMAIL_IMAP_USER` | no | unset | Other | IMAP user. Same. |
| `EMAIL_IMAP_PASSWORD` | no | unset | Other | IMAP password. Same. Secret store only. |
| `GEMINI_API_KEY` | no | unset | Other | LLM key. Read into the config; no code uses it today. Secret store only. |
#### Monitoring and alerts
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `ALERT_EMAIL` | no | unset: alerts are stored in `ops_alerts` and logged, not emailed | DB | Where every operational alert goes, at any hour. |
| `ALERT_GROUP_MINUTES` | no | `60` | DB | Repeats of the same kind and error inside this window are one alert with a count. |
| `LOG_RETENTION_DAYS` | no | `30` | DB | Days client timings, request metrics, closed alerts and `uptime.jsonl` lines are kept. |
| `ALERT_RESEND_MINUTES` | no | `60` | DB | Minutes after which an unacknowledged high-severity alert is emailed again. |
| `UPTIME_TARGET_URL` | no | `http://localhost:<lane api port>/health` | DB | The health URL `uptime:check` calls. Absolute URL. |
| `UPTIME_FAILURES_BEFORE_ALERT` | no | `3` | DB | Failed checks in a row before the uptime alert. |
| `UPTIME_TIMEOUT_MS` | no | `5000` | DB | A slower health answer counts as failed. |
| `JOB_MISSED_GRACE_MINUTES` | no | `30` | DB | Minutes after a scheduled time before a missing run raises an alert. |
| `LIVE_LATENCY_WINDOW_MINUTES` | no | `15` | DB | Window of the live-delivery median. |
| `LIVE_LATENCY_MIN_SAMPLES` | no | `20` | DB | Fewest samples before a median over 1 s raises an alert. |
| `OBSERVABILITY_DIR` | no | `.observability` in the repository | DB | Folder of `uptime.jsonl` and `uptime-state.json`; a lane subfolder is added. Git-ignored. |
| `VITE_LIVE_TIMING_SAMPLE_RATE` | no | `0.1` | Other | Web build: share of live-event arrivals reported, 0 to 1. |
| `VITE_SCREEN_TIMING_SAMPLE_RATE` | no | `0.25` | Other | Web build: share of screen loads reported, 0 to 1. |
#### Backup and recovery
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `BACKUP_ENCRYPTION_KEY` | for `backup:db`, `backup:files`, `restore:db`, `restore:files`, `drill:run` | none | DB | Exactly 64 hex characters (32 bytes). Generate: `openssl rand -hex 32`. Keep a copy in a password manager apart from the backups: a lost key makes every backup unreadable. There is no unencrypted mode. |
| `BACKUP_DIR` | no | `.backups` in the repository | DB | Backup folder, kept apart from the live database and bucket; a lane subfolder (`default` without a lane) is added. Git-ignored. |
| `BACKUP_RETENTION_DAYS` | no | `30` (provisional) | DB | Days a backup is kept before `backup:prune` deletes it. Whole number, at least 1. |
| `BACKUP_GRACE_HOURS` | no | `2` | DB | Hours added to 24 before `backup:check` calls a backup missing. |
| `BACKUP_ALERT_GROUP_MINUTES` | no | `60` | DB | The same backup failure is alerted once in this window. |
| `BACKUP_PG_CONTAINER` | no | unset: the container publishing the `DATABASE_URL` port, else the host's `pg_dump` | DB | Docker container whose `pg_dump` and `pg_restore` are used. |
#### Web dev server
| Variable | Required | Default | Scope | Meaning |
| --- | --- | --- | --- | --- |
| `DISABLE_HMR` | no | unset | Other | Web dev server only: `true` switches off hot reload and file watching. |
### Environment rules by `APP_ENV`
These are the rules the code applies. Each row names the file.
| Behaviour | development | staging | production | File |
| --- | --- | --- | --- | --- |
| Required variables | `APP_ENV`, `APP_URL`, `SESSION_SECRET` | same | same | `config.ts` |
| `db:reset` | allowed | refused | refused | `db/cli.ts` |
| `db:seed` | allowed (empty database only) | allowed (empty database only) | refused | `db/seed/seed-database.ts` |
| `db:dev-session`, `db:dev-password` | allowed | refused | refused | `db/dev-session.ts`, `db/dev-password.ts` |
| `db:create` gives `goldsmith_app` a login | yes | no | no | `db/cli.ts` |
| `storage:create` also makes the `-test` bucket | yes | no | no | `files/storage-cli.ts` |
| Api when its connection can change audit entries | warning | logs the message and exits 1 | logs the message and exits 1 | `index.ts` |
| `ACCOUNT_EMAIL_MODE=stub` or `WHATSAPP_DELIVERY_MODE=stub` | allowed | allowed | configuration error | `config.ts` |
| Both modes unset | stub | stub | disabled (no email, no WhatsApp) | `config.ts` |
| Session cookie | no `Secure` flag | `Secure` | `Secure` | `app.ts`, `auth/session-cookie.ts` |
| `/dev/mailbox` (only with the stub mailer), `/api/dev/live/emit` and the dev stock route | mounted | mounted | not mounted | `app.ts` |
| `restore:db`, `restore:drop`, `restore:files`, `check:audit`, `check:files` | allowed with a guarded throwaway name | refused unless `--allow-staging` | always refused | `ops/ops-guards.ts` |
| `drill:run` | allowed | refused (it passes no `--allow-staging`) | refused | `ops/drill-run.ts` |
| `backup:db`, `backup:files`, `backup:list`, `backup:check`, `backup:prune`, `restore:sends` | allowed | allowed | allowed | `ops/cli.ts` |
Important limit of these guards: they test the `APP_ENV` value, not the host the URL points at. A production `DATABASE_URL` combined with `APP_ENV=development` passes every development guard, including `db:reset`. Keep each environment's URLs only in that environment's secret store, and never put a deployed URL in a developer's `.env`.
### Database roles and privileges
Two logins, with different jobs:
| | Owner (`DATABASE_URL`) | App (`APP_DATABASE_URL`, role `goldsmith_app`) |
| --- | --- | --- |
| Used by | `db:migrate`, `db:status`, `db:seed`, `db:reset`, `db:create`, all backup, restore and monitoring commands | The api server (pool of 10) |
| On tables | Owns them | `SELECT`, `INSERT`, `UPDATE`, `DELETE` on every table and `USAGE`, `SELECT` on every sequence in `public`, plus default privileges for tables later migrations create |
| On `audit_entries` | Owns it | `SELECT` and `INSERT` only |
| On `schema_migrations` | Owns it | No access |
| Can create databases or roles | Locally yes (superuser) | No; it owns nothing, so it cannot drop or disable the append-only triggers |
Where the role comes from:
1. Migration `20261122T1732_ep06_audit_log.sql` creates `goldsmith_app` as `NOLOGIN` when it does not exist (roles are cluster-wide, so every database and lane shares it), then grants as above and sets default privileges.
2. A login needs a password: locally `npm run db:create` and the test setup run `create role "goldsmith_app" login password '...'` or `alter role ... login password '...'` with the password found in `APP_DATABASE_URL`. In staging and production nothing does this for you ([C5](#c5-provision-postgresql-and-create-the-logins-code), FU-008).
3. The default privileges apply to tables created later **by the role that ran that `alter default privileges`**, which is the owner login. Run every migration as the same owner login in every environment ([code]: `alter default privileges` without `for role` in the migration).
Check the grants on any database (this is the query the api runs at start; `problem` must be `false`):
```sql
select pg_has_role('goldsmith_app', c.relowner, 'USAGE')
    or has_table_privilege('goldsmith_app', c.oid, 'UPDATE')
    or has_table_privilege('goldsmith_app', c.oid, 'DELETE')
    or has_table_privilege('goldsmith_app', c.oid, 'TRUNCATE') as problem
  from pg_class c where c.oid = to_regclass('audit_entries');
```
### Migrations
The runner is `packages/api/src/db/migrator.ts`. It is forward-only: there are no down migrations and no rollback command.
| Rule | Detail |
| --- | --- |
| Where | `packages/api/migrations/*.sql`; file names must match `NNNN_name.sql` (the 15 legacy files `0001` to `0015`) or `YYYYMMDDTHHMM_name.sql` (UTC); `name` uses only `a-z`, `0-9`, `_` |
| Order | File-name order; the legacy four-digit names sort before every timestamp. Never add another four-digit file. |
| Pending files | Every file without a history row is applied, even one that sorts before an applied file (two branches merged in either order) |
| History | Table `schema_migrations (version bigint primary key, name, checksum sha256, applied_at timestamptz)`; version is `7` for `0007` and `202611211030` for `20261121T1030`; an old `integer` column is widened to `bigint` on the next run |
| Atomic | Each file and its history row commit in one transaction; a failed file leaves nothing |
| Guards | Before applying anything: a changed applied file (checksum) or a missing applied file stops the run and names the file; two files with the same timestamp stop it too |
| Locking | `pg_advisory_lock(72020001)`, so two runs never apply at once |
| Timeouts | None: the CLI pool has no statement timeout, so a long migration is not cut off |
| Exit code | 0 on success; 1 with one `Error: ...` line otherwise. A deploy step can gate on it. |
Write a new migration:
```sh
npm run db:new -- metal_pool_ledger     # creates packages/api/migrations/<UTC timestamp>_metal_pool_ledger.sql
```
Then write the SQL, run `npm run db:migrate`, and test with `npm test -w @goldsmith/api`. Never edit or rename a migration that has been applied anywhere. A migration that widens the audit kind list must read the current kinds from the constraint with the pattern `'([a-z_]+)'` as `20261122T0720_ep05_users_roles.sql` does; an audit kind must therefore contain only `a-z` and `_`. The migration does not use any PostgreSQL extension (`gen_random_uuid()` is built in).
Conventions every table follows are in [database.md](database.md): `id uuid`, `shop_id not null` everywhere except `shops` and `schema_migrations`, composite foreign keys `(shop_id, x_id)`, weights as `bigint` units of 0.0001 g (`48.65 g` is `486500`, converted only with `gramsToUnits` and `unitsToGrams` from `@goldsmith/shared`), money as `numeric(14,2)`, times as `timestamptz` with every connection in UTC, enums as `text` with a `check`, a `version` column raised by the `bump_version` trigger. The full list of files is in the [appendix](#appendix-migration-inventory).
### Connection pool, timeouts and health
| Connection | Size and settings | Source |
| --- | --- | --- |
| Api pool | Max 10 connections per api process; `TimeZone=UTC`; `connectionTimeoutMillis = DATABASE_CONNECT_TIMEOUT_MS`; `statement_timeout` and `query_timeout = DATABASE_QUERY_TIMEOUT_MS`. An idle connection that drops is logged and discarded. | `db/connection.ts`, `index.ts` |
| `/health` probe | One new short-lived connection per call (not a pool slot), 2000 ms for connect, query and statement | `health-check.ts`, `app.ts` |
| Database CLI | Pool of 1, no timeouts | `db/cli.ts` |
| Monitoring commands | Pool of 2, 5000 ms connect, 15000 ms query | `observability/cli.ts` |
| Backup | One pool connection holding the snapshot, plus the `pg_dump` connection | `ops/backup-db.ts` |
A database server therefore needs room for 10 pooled connections per api process, one more for each in-flight `/health` call, and the connections of any command running at the same time. The repository gives no sizing or `max_connections` guidance (see Open items, database capacity).
`GET /health` answers 200 with `{"status":"ok","service":"api","env":...,"api":"up","database":"up","shared":"ok"}` when the database answers `select 1` and the shared rules load, else 503. It needs no session, and the rate-limit hook never counts it. With no database URL set the api still starts, and `/health` reports `"database":"down"`.
Shutdown: on `SIGTERM` or `SIGINT` the api stops the live channel, the notification consumer and the scheduler, closes the HTTP server, writes the request metrics, closes the pool and exits 0.
### Audit-log protection
The `audit_entries` table is append-only, enforced three ways ([audit.md](audit.md)):
1. Triggers `audit_entries_no_change` (before update or delete, per row) and `audit_entries_no_truncate` (before truncate) raise `audit_entries is append-only` (migration `0009`).
2. The app role has only `SELECT` and `INSERT` on the table and owns nothing, so `UPDATE`, `DELETE`, `TRUNCATE` and `alter table ... disable trigger` fail with `42501`.
3. At start the api checks its own connection; staging and production exit 1 when it owns the table or can update, delete or truncate it.
A restored copy keeps the grants, and `npm run check:audit` verifies the triggers and the app role's missing privileges. A flow that holds a plain secret registers it with `holdSecrets`, and `appendAudit` then refuses any entry that contains it ([security.md](security.md)).
### Seed
`npm run db:seed` ([database.md](database.md)):
- Needs `APP_ENV` and `DATABASE_URL`; refuses `APP_ENV=production`; takes an exclusive lock on `shops` and refuses when any shop exists (`The database already has a shop`), changing nothing.
- Writes one shop, "Jai Gulab Dev Jewellers", and every row of the web prototype into 41 tables in one transaction with constraints deferred; weights become integer units; demo times are moved so the prototype's "now" is the moment of seeding. It bundles `packages/web/src/data/seed.ts` with esbuild at run time, so it needs the web source tree and `esbuild` installed.
- Users are created for each staff member and karigar as `pending_activation` with no password and an `@example.com` email.
- With `STORAGE_BUCKET` set it also stores the four bundled JPEGs with copies (12 objects under `seed/<sha256>`); without it prints `File storage is not configured: seed images skipped.`
### Object store
Photos, reference images, bench photos and PO attachments live in a private S3-compatible bucket; browsers get short-lived signed links from the api ([files.md](files.md)). Database tables: `stored_files`, `attachments`.
| Topic | Fact |
| --- | --- |
| Local store | SeaweedFS `chrislusf/seaweedfs:4.48`, started with `-volume.max=0 -master.volumeSizeLimitMB=64` so several lanes' buckets fit; after changing those flags run `docker compose up -d --force-recreate --wait objectstore` (objects are kept) |
| Bucket names | `STORAGE_BUCKET` plus the lane (`goldsmith-files-b`); tests use `<bucket>-test` and empty it first |
| Api start | With `STORAGE_BUCKET` set the api calls `ensureBucket` (head, then create when missing) and exits 1 if the store does not answer |
| Without `STORAGE_BUCKET` | File operations answer `not_found`, the `file-retention` job is not registered, the seed skips images |
| Keys | `files/<32 random hex>` plus `-thumb.jpg` and `-display.jpg`; seed files use `seed/<sha256>` |
| Limits | JPEG, PNG, WebP for every upload, PDF only for POs; `FILE_MAX_BYTES` 10 MB; thumbnail 320 px, display 1600 px |
| Retention | Daily `file-retention` job at 03:00 Asia/Kolkata, at most 500 files per run |
| Credentials | `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`; when both are unset the AWS SDK default chain is used |
### Background jobs
The scheduler runs inside every api process with `JOBS_ENABLED` not `false`; its queue (`pending_jobs`), history (`job_runs`), claimed keys (`job_keys`) and outbox (`outbox_events`) are PostgreSQL tables ([jobs.md](jobs.md)). Rows are claimed with `select ... for update skip locked` and a 2-minute lease, so two api processes never run the same row. Failures retry after `min(30 s x 2^(attempt-1), 15 min)`. Times are stored in UTC; days and wall-clock hours are Asia/Kolkata.
| Job | Schedule | Registered when (every job also needs a database and `JOBS_ENABLED` not `false`) |
| --- | --- | --- |
| `lead-sla-timers`, `edit-token-expiry` | every minute | always |
| `lead-sla-breach`, `lead-escalation`, `notify-deliver`, `wish-send`, `deletion-run` | one row per event | always (without WhatsApp mode `wish-send` marks a wish not sent) |
| `karigar-overdue` | daily 00:05 IST | always |
| `wishes-9am`, `access-review-reminder` | daily 09:00 IST | always |
| `ops-retention` | daily 03:30 IST | always |
| `rate-counter-cleanup` | every 60 minutes | always |
| `file-retention` | daily 03:00 IST | `STORAGE_BUCKET` set |
| `whatsapp-webhook` | one row per webhook body | `WHATSAPP_DELIVERY_MODE=whatsapp` |
| `email-intake` | one row per SES notification | `EMAIL_INTAKE_MODE=ses` |
| `gmail-lead-poll` | every `GMAIL_INTAKE_POLL_MINUTES` minutes (default 15) | `GMAIL_INTAKE_MODE=gmail` |
| `whatsapp-lead-backfill` | once per api start | always |
Not scheduled: cleanup of `idempotency_records` (the function `deleteExpiredIdempotencyRecords` exists and nothing calls it) and retention of `job_runs`, which receives about 2,880 rows a day from the two every-minute jobs (see Open items, table growth).
### Backup and restore
Built and tested locally; the cloud half is documented only ([backup.md](backup.md), [restore-drill.md](restore-drill.md)).
Setup:
1. Generate the key and put it in `.env` (and in a password manager): `BACKUP_ENCRYPTION_KEY=<output of openssl rand -hex 32>`.
2. Run `npm run backup:db`. It opens a `REPEATABLE READ READ ONLY` transaction, exports its snapshot, reads the manifest statistics in that snapshot, runs `pg_dump --format=custom --snapshot=...` inside the PostgreSQL container with `docker exec` (host `pg_dump` when no container is found), encrypts the stream with AES-256-GCM, and writes `<id>.dump.enc` and `<id>.manifest.json` (run ids look like `db-20261130T090000Z-ab12`) into `<BACKUP_DIR>/<lane or default>/` (folder mode 0700, files 0600) and appends the run to `runs.jsonl` there. It takes no write lock.
3. Run `npm run backup:list`, then `npm run backup:files` (needs `STORAGE_*`).
4. Schedule them ([Schedule on one machine](backup.md#schedule-on-one-machine)): cron at 02:30 `npm run backup:db -- --if-not-done-today` and at 06:00 `npm run backup:check`; on macOS use launchd. Run `backup:files` and `backup:prune` the same way.
Restore rules: a restore always goes into a new throwaway database named `goldsmith_restore...` (with a lane, carrying the lane as its own `_` segment, such as `goldsmith_restore_c`), never over the live one, and is checked against the manifest table by table (row count and an md5 over each table's rows). `restore:db -- --backup <id|latest> --target <name>`, then `check:audit`, `restore:files`, `check:files`, `restore:sends`, `restore:drop`. The whole procedure with its eight steps and the smoke test is [restore-drill.md](restore-drill.md); `npm run drill:run` runs the automatic half and `npm run drill:record` writes the result to [restore-drills.md](restore-drills.md). The drill target is 60 minutes, provisional.
Facts that matter when moving this off a laptop:
- The commands connect as the owner (`DATABASE_URL`), never as `goldsmith_app`.
- `pg_dump` and `pg_restore` run in the container that publishes the `DATABASE_URL` port. The lookup (`docker ps --filter publish=<port>`) compares only the port number, not the host. A machine that runs the local database container on 5432 would pick that container even when `DATABASE_URL` points to a remote server on 5432. Run deployed backups from a machine without that container, or accept that the host tools are used only when no container publishes the port.
- Without a container the host's `pg_dump` and `pg_restore` are used, so that machine needs the PostgreSQL 17 client tools. The host path passes no TLS settings.
- Only a local-folder backup store exists (`LocalFolderStore`). The S3 store the comments describe is not implemented.
- `pg_restore` runs with `--exit-on-error --no-owner` and keeps grants. A dump holds no roles, so a restore into a different server needs the role `goldsmith_app` to exist there first (PostgreSQL behaviour for `GRANT` to a missing role).
- There is no point-in-time recovery locally (it would need `wal_level` and `archive_command`, which are server-wide settings of the one shared container). The cloud answer is RDS automated backups and point-in-time restore to a new instance, not built.
### Monitoring and alerts
Built and tested locally ([observability.md](observability.md)). The commands read the database as the owner and run apart from the api.
| Command | What it does |
| --- | --- |
| `npm run uptime:check` | One health check of `UPTIME_TARGET_URL`; after `UPTIME_FAILURES_BEFORE_ALERT` failures in a row raises one `uptime_down` alert and sends a recovery notice later |
| `npm run ops:watch` | Every minute: uptime check, missed scheduled runs (`job_missed`), live-delivery median (`live_latency`), resend of unacknowledged high alerts, pruning `uptime.jsonl`. Schedule it every minute with cron or launchd ([observability.md](observability.md#schedule-on-one-machine)). |
| `npm run alerts:list [-- --all]` | Open (or all) alerts from `ops_alerts`, newest first |
| `npm run alerts:ack -- AL-2026-00001 --by <name>` | Acknowledges an open alert once |
| `npm run ops:dashboard [-- --window 24h\|7d\|30d] [--json]` | Requests, jobs, sends, live delivery and screen loads, times in Asia/Kolkata |
`alerts:list` and `ops:dashboard` fail with a message starting "The database has no shop yet" on an empty database. The api writes JSON log lines to stdout, one request id per request; `ALERT_EMAIL` unset means alerts are only stored and logged. The `ops-retention` job deletes rows older than `LOG_RETENTION_DAYS` and never touches open alerts or `audit_entries`.
### Secrets and rotation
No secret is ever committed. Generate each as follows:
| Secret | How to generate or obtain |
| --- | --- |
| `SESSION_SECRET` | `openssl rand -hex 32` |
| `BACKUP_ENCRYPTION_KEY` | `openssl rand -hex 32` (exactly 64 hex characters) |
| `goldsmith_app` password inside `APP_DATABASE_URL` | Generate one per environment, for example `openssl rand -hex 24`. Hex needs no URL escaping; the code percent-decodes the user and password of the URL. (The suggestion of hex is this guide's, not the repository's.) |
| Owner password inside `DATABASE_URL` | The password of the owner login you created or the managed service's admin password; set by whoever provisions the instance |
| `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` | The object-store provider's access key pair; local values are the placeholders in `docker/seaweedfs/s3.json` |
| `GMAIL_APP_PASSWORD` | Google account, Security, App passwords, for `GMAIL_USER` |
| `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_APP_SECRET` | Meta's console |
| `WHATSAPP_VERIFY_TOKEN` | You choose it, and enter the same value in Meta's webhook setup |
| `GMAIL_INTAKE_CLIENT_SECRET`, `GMAIL_INTAKE_REFRESH_TOKEN` | Google Cloud console (OAuth client) and the one-time authorisation of the mailbox ([leads.md](leads.md#gmail-lead-intake)) |
| `EMAIL_IMAP_PASSWORD`, `GEMINI_API_KEY` | The mailbox provider and Google AI Studio |
Rotation procedure for each secret, with a rolling restart and a check per secret, is [secrets-rotation.md](secrets-rotation.md). The api reads its configuration once at start, so every rotation ends with restarting the instances one at a time. Record a rotation without the value: `npm run secret:record -- --secret <NAME> --date <YYYY-MM-DD> [--environment staging] [--rotated-by <name>]` appends a row to [secret-rotations.md](secret-rotations.md). Recognised names: `WHATSAPP_ACCESS_TOKEN`, `GMAIL_APP_PASSWORD`, `GMAIL_INTAKE_CLIENT_SECRET`, `GMAIL_INTAKE_REFRESH_TOKEN`, `EMAIL_IMAP_PASSWORD`, `GEMINI_API_KEY`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `DATABASE_URL`, `APP_DATABASE_URL`, `SESSION_SECRET`, `BACKUP_ENCRYPTION_KEY`. For the database, prefer a second login role with the same grants (`create role goldsmith_app_2 login password '...' in role goldsmith_app`), switch the URL, then drop the old one; a plain `alter role ... password` also works because open connections stay up. Rotating `SESSION_SECRET` does not sign anyone out; it resets the rate-limit counts and invalidates open file links, which expire within `FILE_LINK_TTL_SECONDS` anyway. The CI secret scan (gitleaks, `.gitleaks.toml`) also flags any `postgres://user:password@` string whose password has entropy of 3.0 or more.
### Tests and CI
| Item | Fact |
| --- | --- |
| Test database | `TEST_DATABASE_URL`, name must end `_test`; wiped (schema `public` dropped and recreated) and migrated once per api test run, after `goldsmith_app` gets a login |
| CI Test job | PostgreSQL 17 service container with `POSTGRES_DB=goldsmith_test`; `APP_ENV=development`, `DATABASE_URL` and `TEST_DATABASE_URL` both `postgres://postgres:postgres@localhost:5432/goldsmith_test`; starts SeaweedFS with `docker run`, runs `npm run storage:create`, then `npm run db:migrate` twice (the second must apply nothing), `npm run db:status`, `npm run db:seed`, then the shared, web and api tests |
| Required checks on `main` | `Lint`, `Typecheck`, `Test`, `Build`, `Secret scan` ([branch-protection.md](branch-protection.md)) |
| Release artefact | A green push to `main` uploads `release-<commit sha>` (90 days): `packages/shared/dist`, `packages/web/dist`, `packages/api/dist`, `packages/api/migrations`, `packages/shared/package.json`, `packages/api/package.json`, `package.json`, `package-lock.json` |
| Lane tests | Each lane wipes only `goldsmith_<lane>_test` and `<bucket>-<lane>-test` |
### Every npm script
Root `package.json`:
| Script | Scope | Where covered |
| --- | --- | --- |
| `db:up`, `db:down` | in | A4 |
| `db:create`, `db:migrate`, `db:status`, `db:seed`, `db:reset`, `db:new`, `db:dev-session`, `db:dev-password` | in | A6 to A9, Migrations, Seed |
| `storage:up`, `storage:create` | in | A5, A6, Object store |
| `backup:db`, `backup:files`, `backup:list`, `backup:check`, `backup:prune` | in | Backup and restore |
| `restore:db`, `restore:drop`, `restore:files`, `restore:sends`, `check:audit`, `check:files` | in | Backup and restore |
| `drill:run`, `drill:record` | in | Backup and restore |
| `uptime:check`, `ops:watch`, `alerts:list`, `alerts:ack`, `ops:dashboard` | in | Monitoring and alerts |
| `secret:record` | in | Secrets and rotation |
| `test` | in (database tests) | A11, Tests and CI |
| `build`, `lint`, `typecheck`, `clean` | in (release and checks) | Tests and CI, C4 |
| `dev` | in (runs web and api) | A9 |
| `pentest:scope`, `pentest:finding`, `pentest:decide`, `pentest:check` | out of scope: they write a JSON record outside the repository and touch no database ([pen-test.md](pen-test.md)) | none |
| `check:bundle` | out of scope: checks the web bundle holds no prototype code | none |
| `docs:status` | out of scope: regenerates `docs/STORY-STATUS.md` | none |
`packages/api/package.json` repeats each root script above as the workspace script it forwards to, and adds `start` (`node dist/index.js`, in C8), `build` (`tsc -p tsconfig.build.json`), `typecheck`, `lint`, `test`, `clean`, `dev` (`node scripts/dev.mjs`: runs `src/index.ts` with `tsx`, restarts on change in `src` or `../shared/src`) and `live:demo` (out of scope: a two-client demo of the live channel against a running seeded api, [live.md](live.md)). `packages/shared` and `packages/web` scripts (`build`, `typecheck`, `lint`, `test`, `clean`, and for web `dev` and `preview`) are out of scope except as run by the root commands.
## Part C: deployment
Staging and production do not exist yet. What the repository fixes is the target (AWS Mumbai, RDS, S3, one account, private network), the rules every deploy must keep, the artefact CI produces, and exactly what the code needs from a database and its environment. Everything else is a gap, and each gap is listed with the step it blocks. Do not read a [code] step as an approved runbook: it is the sequence the code requires, to be confirmed when the deploy job (EP-01-S12) is built.
### C1. Rules every deployment must keep
| Rule | Source |
| --- | --- |
| Migrations are applied before the new build serves, and a failed migration stops the deploy. The CLI exits 1 on failure so a step can gate on it. | EP-02-S1 AC5 ([database.md](database.md)), `db/cli.ts` |
| Development, staging and production each read only their own configuration; database connection, storage credentials and `SESSION_SECRET` differ in every environment; production holds no development or staging credential; staging cannot connect to the production database with its own credentials. | EP-01-S6 AC3 and AC4 (`docs/stories/EP-01-stories.md`) |
| Only the CI service deploys to staging, and only artefacts built by CI from `main`. A failed run deploys nothing. | EP-01-S12 |
| Production gets the same artefact (same commit id) that ran on staging, with no rebuild; only named developers with deploy rights promote; a failed promotion keeps the previous build. | EP-01-S13 |
| The api connects as `goldsmith_app`; staging and production refuse to start otherwise. | `index.ts`, FU-008 |
| Secrets live only in the provider's secret store: never in a file, the repository, the logs or the audit log. | `.env.example`, [secrets-rotation.md](secrets-rotation.md) |
| Every environment runs in an India region (ap-south-1). | D10, D1a |
| A restore never overwrites a live database; production is never restored by the local commands. | `ops/ops-guards.ts`, [backup.md](backup.md) |
### C2. The sequence at a glance
| Step | Action | Tag |
| --- | --- | --- |
| C3 | Decide the open items (compute service, secret store, instance sizing, TLS, first shop) | gap |
| C4 | Build the release | repo |
| C5 | Provision PostgreSQL, create the database and both logins | code |
| C6 | Create the bucket and its credentials | code |
| C7 | Set configuration and secrets per process | repo, code |
| C8 | Run the migrations with the owner login | repo, code |
| C9 | Put the api behind HTTPS and a proxy | gap |
| C10 | Verify the grants, then start the api | code |
| C11 | Create the first shop and owner | gap |
| C12 | Verify the deployment | code |
| C13 | Schedule backups and monitoring | repo, gap |
| C14 | Release the next version | code |
| C15 | Roll back and recover | repo, code |
### C3. Decide the open items first [gap]
These cannot be taken from the repository. Until each has an owner and an answer, the matching steps below are not executable. The full list with sources is in [Open items and gaps](#open-items-and-gaps).
1. Which AWS compute service runs the api, and how a build gets there (OQ-EP01-02, EP-01-S12).
2. Which service stores the secrets.
3. The RDS instance: PostgreSQL minor version, class, storage, Multi-AZ, parameter group, backup window and retention.
4. TLS between the api and RDS, and the reverse proxy in front of the api.
5. How the first shop and owner are created in a database that the seed refuses to fill (EP-45).
### C4. Build the release [repo]
CI (`.github/workflows/ci.yml`) already does this on every push:
1. `npm ci`.
2. `npm run build -w @goldsmith/shared`, then `npm run build -w @goldsmith/web`, then `node scripts/check-production-bundle.mjs`, then `npm run build -w @goldsmith/api`. The order matters: the api compiles against the built shared package.
3. On a push to `main` it uploads `release-<commit sha>` (retention 90 days) with `packages/shared/dist`, `packages/web/dist`, `packages/api/dist`, `packages/api/migrations`, `packages/shared/package.json`, `packages/api/package.json`, `package.json` and `package-lock.json`.
The artefact is stored by the Build job of a push to `main` when that job succeeds. The other four checks gate the merge through branch protection ([branch-protection.md](branch-protection.md)), not the upload. The same build on any machine: `npm ci && npm run build`. The migration files used by the deploy are the ones in the artefact, not a separate copy.
What the artefact does not define: how it is installed on the runtime host, and which dependencies that host needs. See C8 for the one fact the code fixes (the database CLI imports `esbuild`).
### C5. Provision PostgreSQL and create the logins [code]
The repository names the product (Amazon RDS for PostgreSQL, ap-south-1) and nothing about the instance. What the code needs from it:
1. **Engine.** PostgreSQL major 17. Local and CI run 17 and the schema uses nothing newer; `gen_random_uuid()` is built in and no extension is installed by any migration. The repository does not state the RDS engine version: matching the major is this guide's recommendation. [backup.md](backup.md) relies on `pg_dump` having the server's version, so use the PostgreSQL 17 client tools for backups.
2. **Network.** Reachable from the api host and from the host that runs migrations, backups and monitoring, over the private network (D1). No other client needs it. Browsers and phones never connect to it.
3. **A database** whose name uses only `a-z`, `0-9` and `_` (the backup and create tools reject anything else). The name is not fixed by the repository; local uses `goldsmith_dev`. Do not use a name ending in `_test` for a deployed database (the test wipe guard treats such a name as wipeable), and set no `LANE`. `npm run db:create` with the owner's `DATABASE_URL` can create it (it connects to the server's `postgres` database and also creates `TEST_DATABASE_URL`'s database when that is set, so leave `TEST_DATABASE_URL` unset).
4. **The owner login** for `DATABASE_URL`. Make it the owner of the database: it must create and alter tables, triggers, indexes and functions in schema `public`, and grant on them (PostgreSQL 15 and later give only the database owner create rights in `public` by default). Every migration of every release must run as this one login, because the default privileges for `goldsmith_app` attach to tables the migrating login creates.
5. **The app login `goldsmith_app`.** Migration `20261122T1732` creates it `NOLOGIN` only when it is missing, and a migration login without `CREATEROLE` would fail on that statement. Avoid both problems by creating it first, as the managed service's admin, with its login and its secret password:
```sql
create role goldsmith_app login password '<APP_ROLE_PASSWORD>';
```
Generate `<APP_ROLE_PASSWORD>` per environment (for example `openssl rand -hex 24`) and keep it only in the secret store. The migration then sees the role, skips its `create role`, and applies the grants. Repeat nothing per database: roles are cluster-wide.
6. **Build the two URLs** (values stay in the secret store):
```
DATABASE_URL=postgres://<owner login>:<owner password>@<host>:5432/<database>
APP_DATABASE_URL=postgres://goldsmith_app:<APP_ROLE_PASSWORD>@<host>:5432/<database>
```
Both must name the same database. The code percent-decodes the user and password, so any special character must be percent-encoded; hex avoids it. TLS options go in the URL query (`pg` reads `sslmode` from it); whether RDS is set to require TLS is a gap ([gap: TLS](#open-items-and-gaps)).
7. **Capacity.** Plan 10 pooled connections per api process plus one per in-flight `/health` call, plus the owner connections of any migration, backup (2) or monitoring (2) command running at the time. The repository has no further sizing guidance.
### C6. Create the bucket and credentials [code]
Skip this step only if file features stay off (`STORAGE_BUCKET` unset): then uploads, attachments and file retention do not work and the `file-retention` job is not registered.
1. Create a **private** bucket in ap-south-1. The api calls `ensureBucket` at start and would try `CreateBucket` with no location constraint; AWS requires a constraint outside `us-east-1`, so create the bucket yourself first (this is AWS behaviour, not in the repository). The adapter's contract test expects an anonymous read to be refused ([files.md](files.md)), so keep the bucket private.
2. Give the api an identity that can head the bucket and put, get and delete its objects. Give the backup host additionally list access (`backup:files` lists the bucket). Either set `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY`, or leave both unset so the AWS SDK default credential chain (for example the compute service's role) applies.
3. Set `STORAGE_BUCKET`, `STORAGE_REGION=ap-south-1`, and leave `STORAGE_ENDPOINT` unset so the provider's default endpoint is used (setting it switches to path-style addressing for non-AWS stores).
4. Optional: `FILE_MAX_BYTES`, `FILE_LINK_TTL_SECONDS`, `FILE_RETENTION_PO_DAYS`, `FILE_RETENTION_STANDARD_DAYS` ([Environment variables](#object-storage-and-files)).
Versioning, lifecycle expiry of old versions and replication to another region or account are the documented backup design for this bucket and are not built ([C13](#c13-schedule-backups-and-monitoring-repo-gap)).
### C7. Set configuration and secrets [repo, code]
Put each environment's values in that environment's secret store. Give each process only what it reads:
| Process | Gets | Must not get |
| --- | --- | --- |
| The api server (`node dist/index.js`) | `APP_ENV` (`staging` or `production`), `APP_URL` (the public web URL), `SESSION_SECRET`, `APP_DATABASE_URL`, `STORAGE_*`, `RELEASE_VERSION` (the commit sha or release name), `ALERT_EMAIL`, `ACCOUNT_EMAIL_MODE=gmail` with `GMAIL_USER` and `GMAIL_APP_PASSWORD`, the `WHATSAPP_*` and `EMAIL_INTAKE_*` sets when those features are on, optional tuning variables, `API_PORT` if not 4000 | `DATABASE_URL` (the api uses it only when `APP_DATABASE_URL` is unset, which staging and production refuse), `TEST_DATABASE_URL`, `LANE`, `BACKUP_ENCRYPTION_KEY` |
| Migration step | `APP_ENV`, `DATABASE_URL` (the owner) | `TEST_DATABASE_URL` and `LANE` (leave them unset) |
| Backup and monitoring host | `APP_ENV`, `DATABASE_URL` (the owner), `BACKUP_ENCRYPTION_KEY`, `BACKUP_*`, `STORAGE_*` (file backups), `ALERT_EMAIL`, `ACCOUNT_EMAIL_MODE` with `GMAIL_*`, `UPTIME_TARGET_URL` (the real `/health` URL), `UPTIME_*`, `OBSERVABILITY_DIR` | `SESSION_SECRET` |
Rules the code enforces at start (`config.ts`): `APP_ENV`, `APP_URL` and `SESSION_SECRET` (32 or more characters) present and valid; `ACCOUNT_EMAIL_MODE=gmail` needs both Gmail variables; `ACCOUNT_EMAIL_MODE=stub` and `WHATSAPP_DELIVERY_MODE=stub` are refused when `APP_ENV=production`; every numeric variable a positive integer; with `WHATSAPP_DELIVERY_MODE=whatsapp` all six WhatsApp variables, `WHATSAPP_SENDERS` in the stated format and `WHATSAPP_PHONE_NUMBER_ID` one of its entries; with `EMAIL_INTAKE_MODE=ses` three more variables; with `GMAIL_INTAKE_MODE=gmail` the four `GMAIL_INTAKE_*` credentials, `GMAIL_INTAKE_POLL_MINUTES` 1 to 1440, `GMAIL_INTAKE_MAX_MESSAGES` 1 to 200 and at least one `GMAIL_INTAKE_KEYWORDS` entry if set. The api prints every problem at once and exits 1.
Production email and WhatsApp: with both modes unset in production, account emails (activation, reset) and WhatsApp sends are disabled and fail. Set the Gmail mode before anyone must activate an account (FU-052 asks the owner to confirm a Workspace account and from-address before go-live), and the WhatsApp mode before edit tokens must reach a phone (FU-EP25-04).
Generate the secrets as in [Secrets and rotation](#secrets-and-rotation). Use new values for every environment. Name `APP_ENV` exactly: the guards in [Environment rules](#environment-rules-by-app_env) depend on it.
### C8. Run the migrations [repo, code]
Run before the new api build starts, with the owner login, from a runner that can reach the database.
```sh
export APP_ENV=production                 # or staging
export DATABASE_URL='<owner URL from the secret store>'
node packages/api/dist/db/cli.js migrate  # from the built tree, repository root
node packages/api/dist/db/cli.js status
```
The same commands exist as `npm run db:migrate` and `npm run db:status`, which run the TypeScript source through `tsx` and also read a `.env` if present. The built form was run for `status` against the local database from the repository root, using a local build and the environment loaded with `node --env-file-if-exists=.env`. What to expect:
- `Applied <file>` per file on a new database (54 today), or `Database is up to date (54 migrations applied).` when nothing is pending. Exit code 0.
- On any failure one line `Error: ...` and exit code 1. The failing file and its history row roll back together; earlier files stay applied. Stop the deploy on a non-zero exit.
- A changed applied file, a missing applied file or two files with one timestamp stop the run before anything is applied.
- Two runs at the same moment are safe: `pg_advisory_lock(72020001)` serialises them.
- `db:status` must then list every file as `applied`, none `pending`, `changed` or `missing`.
Constraints on the runner host:
- The database CLI imports the seed module, which imports `esbuild` when it loads (`src/db/seed/prototype-loader.ts`). `esbuild` is a development dependency, so the host that runs migrations needs a full `npm ci`, not `--omit=dev`, or the CLI fails at start. Whether a separate migration image or step is used is open ([gap: installing the artefact](#open-items-and-gaps)).
- `db:reset`, `db:seed` (production only), `db:dev-session` and `db:dev-password` are refused by `APP_ENV`, so a wrong command cannot run there; but see the warning in [Environment rules](#environment-rules-by-app_env) that the guard trusts `APP_ENV`, not the host.
Because migrations run before the new build starts, a migration should keep the schema usable by the previous build until the roll-out ends (this guide's inference from "migrations before the new build"; the repository has no stated compatibility rule). Migrations are forward-only: there is no down step, so an unwanted change is fixed with a new migration or by restoring ([C15](#c15-roll-back-and-recover-repo-code)).
### C9. Put the api behind HTTPS and a proxy [gap]
The api listens with plain HTTP on `API_PORT`. In staging and production its session cookie carries `Secure`, so browsers only send it over HTTPS: terminate TLS in front of it. Browsers talk only to the api on the shop's own domain (D1).
Express has no `trust proxy` setting in this code. Behind any proxy every caller then shares the proxy's address in the per-address buckets of `rate_limit_counters`, so one client can exhaust `API_RATE_PER_ADDRESS` (1200 a minute) and `AUTH_SIGN_IN_PER_DEVICE` (30 per 15 minutes) for the whole shop. FU-006 and FU-108 record this as blocking production. The change belongs in code once the proxy is chosen; this guide does not make it.
### C10. Verify the grants, then start the api [code]
1. As the app login, check it connects and cannot touch the log:
```sh
psql "$APP_DATABASE_URL" -c 'select current_user'
psql "$APP_DATABASE_URL" -c 'delete from audit_entries'    # must fail: permission denied
```
2. As the owner, run the grants query from [Database roles and privileges](#database-roles-and-privileges); `problem` must be `false`. FU-008 asks CI to run this check against staging; that check is not built.
3. Start the api from `packages/api`, with the environment exported by the host (the `start` script loads no `.env`):
```sh
npm run start -w @goldsmith/api       # node dist/index.js
```
Start-up order and what stops it: configuration is validated (exit 1 listing the problems); the pool opens on `APP_DATABASE_URL`; the audit-grant check runs (exit 1 in staging and production when the connection could change audit entries; if the check query itself errors, the api only logs it and goes on); with `STORAGE_BUCKET` set the bucket is checked (exit 1 if the store is unreachable); the server listens and logs `[api] ready on http://localhost:<port> (APP_ENV=<env>)`; then it starts the live channel, the notification consumer and, with `JOBS_ENABLED` not `false`, the scheduler (`[jobs] scheduler started (poll 15000 ms)`).
4. Several api processes may run at once: the scheduler claims rows with `skip locked`, counters live in the database, and every process tails `outbox_events`. Two limits are recorded: live presence is kept in memory per process (FU-010) and a commit in another process reaches the live channel on the next 500 ms poll (FU-011). Request metrics are counted per process and written each minute.
5. Stop with `SIGTERM`; the api drains as described in [Connection pool, timeouts and health](#connection-pool-timeouts-and-health). Replace instances one at a time so one always serves ([secrets-rotation.md](secrets-rotation.md)).
6. Point the platform's health check at `GET /health`: 200 means database up and shared rules loaded, 503 otherwise. It is never rate-limited, but each call opens a fresh database connection, so use an interval of seconds, not milliseconds.
### C11. Create the first shop and owner [gap]
A new database has no shop. The sign-in calls (`signIn`, `createFirstOwner` and the others in `auth-router.ts`) answer `The shop has not been set up yet.`, and `createFirstOwner` needs the shop row. The only code that inserts into `shops` is the seed, which refuses `APP_ENV=production`. The planned way is the first-run setup wizard (EP-45, status Not started, all 9 stories), which creates the shop and calls `createFirstOwner`; the epic states there is no separate developer bootstrap command. So in production today there is no repository-defined way to create the first shop and owner, and this guide gives none.
For staging the seed is allowed on an empty database (`APP_ENV=staging npm run db:seed`), which loads the whole prototype dataset with `@example.com` users. Do not load real customer or staff data into staging while the stub mailbox runs: `/dev/mailbox` is served without authentication outside production and any account can be taken over through a password reset (FU-005).
### C12. Verify the deployment [code]
| Check | Command or place | Pass |
| --- | --- | --- |
| Api up, database reachable | `curl -s https://<api host>/health` | HTTP 200, `"database":"up"`, `"env"` equals the environment |
| Schema complete | `db:status` with the owner login | every file `applied` |
| Audit log protected | C10 steps 1 and 2 | `delete` denied, `problem` false |
| Jobs running | Log line `[jobs] scheduler started`; after a few minutes `npm run alerts:list` shows no `job_failed` or `job_missed` | needs a shop (C11) |
| Files | Upload through the api, open the signed link | 200 with an image type |
| Uptime watcher | `UPTIME_TARGET_URL=https://<api host>/health npm run uptime:check` | `Uptime ok: ...` |
| Backup | `npm run backup:db`, `npm run backup:list` | a `complete` `daily full` row |
| Restore | In staging only: `npm run restore:db -- --backup latest --target goldsmith_restore --allow-staging`, then `check:audit`, then `restore:drop` | tables and audit entries match the manifest. The owner login needs the right to create databases, and the machine needs the local-folder backup store and the PostgreSQL 17 client tools. |
| Rate limits | Two clients behind the proxy | each gets its own address bucket; fails until FU-006 is fixed |
Record the first drill with `npm run drill:record` ([restore-drill.md](restore-drill.md)); staging sign-off of the restore drill is a go-live item (EP-38-S8 AC4) that cannot be done until staging exists.
### C13. Schedule backups and monitoring [repo, gap]
What exists is local scheduling by cron or launchd on one machine ([backup.md](backup.md), [observability.md](observability.md)). The cloud design is written down and not built; every row is "to build at deployment (EP-01-S12)":
| Need | Local (built) | Cloud design (not built) |
| --- | --- | --- |
| Daily database backup | `backup:db -- --if-not-done-today` by cron at 02:30 | RDS automated backups with a daily window outside shop hours (for example 21:00 to 21:30 UTC, 02:30 IST) and a retention period (provisional 30 days, the number of `BACKUP_RETENTION_DAYS`) |
| Recovery to a time | none; restore to a named backup | RDS point-in-time restore to a new instance; the api is pointed at it after the checks; recovery point under 1 hour (RDS ships logs about every 5 minutes) |
| File backups | `backup:files` into the host folder | S3 versioning with a lifecycle rule expiring old versions, replication to another region or account |
| Encryption | AES-256-GCM with `BACKUP_ENCRYPTION_KEY` | KMS keys for RDS and snapshots and for the buckets, with key policies naming the operator and backup roles |
| Failed or missing backup alert | `backup:check` by cron at 06:00 | CloudWatch alarm and SNS or EventBridge rule |
| Roles | Folder modes 0700 and 0600 | An operator role that reads and restores backups, a backup role that writes them, no delete permission for the api's role |
| Uptime and missed runs | `ops:watch` every minute from cron or launchd | CloudWatch Synthetics canary or Route 53 health check on `/health` every minute, an alarm after 3 failures to SNS email, `ops:watch` scheduled by EventBridge on infrastructure apart from the api |
| Logs | JSON lines on stdout | CloudWatch Logs, one log group per environment, retention equal to `LOG_RETENTION_DAYS`; a metric filter and alarm on `kind = error_report` |
| Dashboards | `npm run ops:dashboard` | CloudWatch dashboards with operator-only IAM |
Constraints from the code on running the commands against a deployed database: they need the owner `DATABASE_URL`, `docker` or the PostgreSQL 17 client tools on the host ([Backup and restore](#backup-and-restore)), and, for file backups, `STORAGE_*`. They write to a local folder (`BACKUP_DIR`), which must live apart from the database and bucket and on storage that survives the host. The commands that restore refuse `APP_ENV=production` outright, so a production recovery is the RDS point-in-time restore plus the checks run with `DATABASE_URL` pointed at the restored instance ([backup.md](backup.md)).
### C14. Release the next version [code]
1. Merge to `main` through a pull request with Lint, Typecheck, Test, Build and Secret scan green ([branch-protection.md](branch-protection.md)).
2. Take the `release-<sha>` artefact of that commit (CI stores it only for a push to `main`). For production, promote the artefact already on staging; do not rebuild (EP-01-S13).
3. Run the migrations with the owner login (C8). Stop on a non-zero exit.
4. Set `RELEASE_VERSION` to the release, roll the api instances one at a time, and check `/health` after each.
5. Run the checks in C12 that apply. Watch `npm run alerts:list` and the log for `error_report` lines.
6. When a secret changed, follow [secrets-rotation.md](secrets-rotation.md) and record it with `npm run secret:record`.
Which tool performs steps 2 and 4 is the open deploy-pipeline gap.
### C15. Roll back and recover [repo, code]
| Situation | What the repository gives |
| --- | --- |
| A bad api build, schema unchanged | Redeploy the previous artefact. A failed deploy must leave the previous build running (EP-01-S12 AC3, AC4; EP-01-S13 AC5). Not built. |
| A bad migration | There are no down migrations. Fix forward with a new migration, or restore. A migration that fails to apply leaves the database exactly as before it. |
| Lost or damaged data | Restore to a new database or instance, check it, then point the api at it. Locally: [restore-drill.md](restore-drill.md). In the cloud: RDS point-in-time restore to a new instance (documented, not built), then `check:audit` and `check:files` with `DATABASE_URL` set to it. A restore loses everything written after the restore point; `npm run restore:sends` lists what went out and what must be entered again. |
| Lost `BACKUP_ENCRYPTION_KEY` | Backups made with it cannot be read. Keep it in a password manager apart from the backups; after a rotation keep the old key until every backup made with it is past `BACKUP_RETENTION_DAYS` and pruned. |
| Lost owner access (phone and email) | Open question OQ-EP04-03; no repository answer. |
## Open items and gaps
Nothing below is invented; each item says what the repository leaves open and where that is recorded.
| # | Gap | Blocks | Source |
| --- | --- | --- | --- |
| 1 | **Compute service and deploy targets.** The api runs on "an AWS compute service chosen when deployment is built". Staging and production targets are not chosen. | C7, C9, C10, C14 | PRODUCTION-SCOPE.md D1a; OQ-EP01-02 (Unanswered) |
| 2 | **Deploy pipeline.** No deploy job exists in `ci.yml`; EP-01-S12 (staging) and EP-01-S13 (production promotion) are Not started. There is no Dockerfile, infrastructure-as-code, process manager or container image for the api in the repository; `docker/` holds only the PostgreSQL init script and the SeaweedFS keys. | C4, C14, C15 | `ci.yml` header; `docs/STORY-STATUS.md`; `git ls-files` |
| 3 | **Installing the artefact.** The artefact has no `node_modules` and omits `packages/web/package.json` although the root `package.json` lists `packages/web` as a workspace. How the runtime host installs it (`npm ci`, which flags) is not defined and not tested. The database CLI needs `esbuild`, a development dependency, to load. | C8, C10 | `ci.yml` Build job; `src/db/seed/prototype-loader.ts` |
| 4 | **RDS instance definition.** Engine minor version, instance class, storage, Multi-AZ, parameter group, `max_connections`, maintenance window, backup window (the guide gives 21:00 to 21:30 UTC as an example) and retention (30 days is provisional), KMS key: none decided. | C5, C13 | [backup.md](backup.md) AWS mapping; OQ-EP38-01 |
| 5 | **Database and login names.** Only `goldsmith_app` is fixed. The deployed database name and the owner login name are not defined. | C5 | n/a |
| 6 | **TLS to RDS.** `connection.ts` passes only the connection string to `pg`; no `ssl` option is set anywhere, and the host `pg_dump` path passes no TLS settings. Whether RDS requires TLS and which CA is trusted is not stated. | C5, C13 | `src/db/connection.ts`, `src/ops/pg-tools.ts` |
| 7 | **Secret store and secret injection.** "The hosting provider's secret store" is named; the AWS service and how it reaches the process are not. Provider-console rotation steps are unwritten (FU-104). | C7 | `.env.example`; [secrets-rotation.md](secrets-rotation.md); FU-104 |
| 8 | **Reverse proxy and `trust proxy`.** No proxy is chosen and Express has no `trust proxy` setting, which blocks production. | C9, C12 | FU-006, FU-108, FU-100 |
| 9 | **First shop and owner in staging and production.** The seed refuses production; the EP-45 wizard (the only planned creator, no bootstrap command by design) is not built; no setup-key variable exists in `.env.example`. | C11, C12 | EP-45 epic; `docs/STORY-STATUS.md`; `seed-database.ts` |
| 10 | **Staging mailbox exposure.** `/dev/mailbox` is unauthenticated in staging while the stub mailer runs; no real data may be loaded there until it is protected. | C11 | FU-005 |
| 11 | **Cloud backup, point-in-time restore, KMS, alarms, replication.** Documented and not built; only a local-folder backup store (`LocalFolderStore`) exists, so there is no S3-backed store for backups. The restore commands refuse production by design. Reminder after the drill interval (EP-38-S8 AC5) and staging sign-off (S8 AC4) are open; so are the retention period, the drill's target time and the restore approver. | C13, C15 | [backup.md](backup.md); FU-018; OQ-EP38-01 |
| 12 | **Database capacity and table growth.** No sizing or `max_connections` guidance. `idempotency_records` is never purged (`deleteExpiredIdempotencyRecords` has no caller), and `job_runs` grows about 2,880 rows a day with no retention. | C5, C12 | [jobs.md](jobs.md) open items; `src/pipeline/idempotency.ts` |
| 13 | **Cloud monitoring and logs.** CloudWatch Logs, error-report alarm, Synthetics canary, dashboards and EventBridge scheduling of `ops:watch` are documented and not built; `RELEASE_VERSION` is meant to be set by a deploy that does not exist. | C13 | FU-EP37-01 to FU-EP37-04 |
| 14 | **Multi-process limits.** Live presence is per process; cross-process live events wait for a 500 ms poll. | C10 | FU-010, FU-011 |
| 15 | **Staging checks that wait for staging.** The audit-grants check in CI against staging, secret rotation on staging, tuning of the general API limit, the penetration test, end-to-end tests on staging. | C10, C12 | FU-008, FU-104, FU-108, FU-106, FU-021 |
| 16 | **Operating systems.** Only macOS with Colima is described for the local Docker runtime. Linux and Windows setup is not documented. | A1 | README |
| 17 | **Deployed email, WhatsApp, SES.** Gmail account type and from-address (FU-052), the Meta account and templates (FU-EP12-01) and the SES setup (FU-EP29-01, steps in [leads.md](leads.md)) are not done. | C7 | the named follow-ups |
| 18 | **Owner account recovery.** What happens when the owner loses both phone and email. | C15 | OQ-EP04-03 |
| 19 | **Go-live data load.** Import of karigars, customers, stock, scales, pool balance and accounts is planned in EP-41 and not built. | after C11 | `docs/stories/EP-41-stories.md` |
## Appendix: migration inventory
Applied in this order (file-name order; the 15 four-digit files first). Count at commit `17e7137`: 54. Run `npm run db:status` for the authority; the first ten tables are described in [database.md](database.md).
```text
0001_shops_users_sessions
0002_master_records
0003_pieces_and_edits
0004_parcels
0005_leads
0006_order_copies_and_jobs
0007_metal_pool
0008_problems_scrap_stock_outs
0009_audit_entries
0010_broadcasts_wishes_settings
0011_shop_matched_references
0012_opted_in_personal_data
0013_code_counters
0014_idempotency_records
0015_idempotency_input_hash
20261121T1841_auth_sign_in
20261121T1845_ep10_background_jobs
20261122T0720_ep05_users_roles
20261122T0731_ep09_file_storage
20261122T1710_ep07_live_channel
20261122T1732_ep06_audit_log
20261122T1825_ep06_file_audit_entities
20261128T1130_ep16_karigar_master
20261128T1132_ep17_customer_master
20261128T1200_ep18_metal_pool_ledger
20261201T0759_ep14_scale_registry
20261201T0941_ep15_reference_lists
20261201T0942_ep15_design_master
20261201T1226_ep11_notifications
20261201T1802_ep13_shop_settings
20261201T1812_ep19_order_copy_and_jobs
20261201T1814_ep13_settings_updated_by_shop
20261201T1851_ep12_whatsapp
20261201T1857_ep39_rate_limit_counters
20261201T1905_ep39_consent_ledger
20261201T1918_ep39_deletion_requests
20261201T1933_ep39_access_reviews
20261202T1137_ep20_karigar_portal
20261202T1148_ep28_leads
20261202T1153_ep37_request_ids
20261202T1741_ep37_ops_alerts
20261202T1742_ep21_parcel_intake
20261202T1759_ep37_client_timings
20261202T1812_ep37_request_metrics
20261202T1826_ep33_wishes
20261202T1836_ep29_po_intake
20261202T1911_ep22_piece_lifecycle
20261202T1918_ep33_wish_resent
20261202T1926_ep21_remove_tray
20261202T1936_ep23_match_gate
20261202T2103_ep24_stop_the_line
20261202T2151_ep25_edit_proposals
20261202T2215_ep26_stock_out
20261202T2224_ep26_billed_piece_freeze
```
