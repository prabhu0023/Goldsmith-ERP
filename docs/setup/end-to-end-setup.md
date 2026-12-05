# End-to-end setup and deployment
One guide for the whole product, from a clean machine to a signed-in web app, a running api and database, every integration, CI, and deployment. The product is the JGD Enterprise Suite for Jai Gulab Dev Jewellers: a React web app (staff, owner and the karigar phone screen), a Node api, PostgreSQL and an S3-compatible object store.
This guide is the map. It gives every step in order and links the deeper pages instead of repeating them. The database in depth (roles, migrations, pool, audit log, backups, every variable) is [database-backend.md](database-backend.md).
Verified against commit `816963c` of `main`. Where this guide and a code file disagree, the code file is right: fix this guide.
## How to read this guide
Each deployment step carries one tag, because the repository defines local development completely and deployment only in part:
| Tag | Meaning |
| --- | --- |
| **[repo]** | A repository file states it as a procedure or a rule. |
| **[code]** | No file describes it as a procedure, but the code does exactly this. |
| **[gap]** | The repository does not say. It is in [Open items and gaps](#open-items-and-gaps); nothing is invented. |
Contents:
- [1. What runs where](#1-what-runs-where)
- [2. What you need](#2-what-you-need)
- [3. Local setup, step by step](#3-local-setup-step-by-step)
- [4. Day-to-day development](#4-day-to-day-development)
- [5. Integrations](#5-integrations)
- [6. Build, CI and repository rules](#6-build-ci-and-repository-rules)
- [7. Deployment, step by step](#7-deployment-step-by-step)
- [8. Operating the system](#8-operating-the-system)
- [Open items and gaps](#open-items-and-gaps)
## 1. What runs where
| Part | Package or service | Local address | What it does |
| --- | --- | --- | --- |
| Shared rules | `packages/shared` (`@goldsmith/shared`) | none (a library) | Weights, match gate, leads, edits, clock, permissions and the one contract (zod) used by web and api. No React, no I/O. |
| Web app | `packages/web` (`@goldsmith/web`) | `http://localhost:3000` | React 19, Vite 8, Tailwind 4. Staff and owner screens, and the karigar phone screen `k-jobs`. Talks only to the api, on the same origin. |
| Api | `packages/api` (`@goldsmith/api`) | `http://localhost:4000` | Express and TypeScript. Every business rule, sign-in, sessions, the live channel (Server-Sent Events), background jobs, notifications, WhatsApp and email intake. The only client of the database and the object store. |
| Database | PostgreSQL 17 in Docker | `127.0.0.1:5432` | The system of record. See [database-backend.md](database-backend.md). |
| Object store | SeaweedFS in Docker | `127.0.0.1:8333` | Photos and PO files, through the api's signed links. |
Rules of the design (D1, [D1-backend-approach.md](../decisions/D1-backend-approach.md)): browsers and phones talk only to the api, never to the database or the bucket; no Redis, no managed backend platform; jobs and the live channel run inside the api. Single shop per installation (D7). People sign in with phone number and password (D4).
Order things start in: Docker, then PostgreSQL and the object store, then migrations, then the api, then the web app.
## 2. What you need
| Need | For | Required |
| --- | --- | --- |
| A computer with Node 22.18 or newer (team uses Node 26, `.nvmrc`), npm 11, git, Docker with the compose plugin, openssl; on macOS Colima | Everything local | Yes |
| The repository `prabhu0023/Goldsmith-ERP` ([repository.md](repository.md)) | Source | Yes |
| A Gmail account with 2-Step Verification and an app password | Real activation, reset and notice emails | Only to send real email |
| A Meta WhatsApp Business Account, a system user, sender numbers, approved templates | Real WhatsApp messages and inbound orders | Only for real WhatsApp |
| An AWS account in ap-south-1 (Mumbai) | Deployed RDS, S3, SES (decision D1a) | Only to deploy |
| A domain and TLS for the shop | Deployed web and api | Only to deploy |
`ACCOUNT_EMAIL_MODE`, `WHATSAPP_DELIVERY_MODE` and `EMAIL_INTAKE_MODE` all have local stand-ins (stub mailbox, stub WhatsApp, off), so a full local setup needs no outside account.
## 3. Local setup, step by step
Result: web on port 3000 and api on port 4000 signed in with seeded users, backed by Docker PostgreSQL and the object store.
### Shortcut: one script
After installing the tools in 3.1 and cloning the repository (3.2 without `npm ci`), `bash scripts/setup-local.sh` does 3.2 to 3.7 for you: it runs `npm ci` when `node_modules` is missing, creates `.env` and fills only the empty variables (a generated `SESSION_SECRET` and the local database and storage values), starts Colima when Docker is not running, starts PostgreSQL and the object store, creates databases, the app login and buckets, migrates, seeds, sets the demo password `counter-2026` for the six seeded users right after a fresh seed, then runs `npm run dev` and waits for `/health`. It is safe to run again: it never overwrites a value already in `.env`, skips the seed when the database has data, and leaves existing passwords alone. It refuses to run when `APP_ENV` is not `development` or `DATABASE_URL` does not point at this machine. Options: `--no-dev` (set up, then stop), `--reinstall` (run `npm ci` even when `node_modules` exists). Read the numbered steps below to understand what it does or to fix a failed run.
### Two terminals: frontend and backend logs apart
`npm run dev` mixes web and api logs in one terminal. To watch them separately, set up once without starting anything, then use one terminal each:
```sh
bash scripts/setup-local.sh --no-dev     # once: .env, Docker services, databases, migrate, seed
bash scripts/run-backend.sh              # terminal 1: Docker services, migrations, then the api (port 4000) in the foreground
bash scripts/run-frontend.sh             # terminal 2: the web dev server (port 3000) in the foreground
```
Open `http://localhost:3000`. Each script keeps running and shows its own logs; press Ctrl+C in a terminal to stop that one. Start the backend first: the web server proxies `/api` to it, and `run-frontend.sh` warns when the api does not answer. Both scripts stop with an error when their port is already in use (for example when `npm run dev` is still running), and `run-backend.sh` stops when `.env` is missing or Docker is not running. The Docker services keep running after Ctrl+C; `npm run db:down` stops the database. Set `API_PORT` or `WEB_PORT` in `.env` to use other ports.
### 3.1 Install the tools
Install Node, npm, git, Docker with Compose, and openssl. On macOS also Colima, then start it: `colima start`. The repository does not say how to install them; Homebrew (`brew install colima docker docker-compose node`) is a suggestion, not repository content. Check:
```sh
node -v     # 22.18 or newer
npm -v      # 11
docker compose version
```
Only macOS with Colima is described by the repository; Linux and Windows setup is not documented.
### 3.2 Get the code and install
```sh
git clone https://github.com/prabhu0023/Goldsmith-ERP.git
cd Goldsmith-ERP        # the clone folder is the repository root
npm ci
```
`npm ci` installs the three workspaces together. Use `npm install` only when you change dependencies.
### 3.3 Configure
```sh
cp .env.example .env
```
`.env` is git-ignored; never commit it and never put a real value in `.env.example`. Set these:
```sh
APP_ENV=development
APP_URL=http://localhost:3000
SESSION_SECRET=<64 hex characters from: openssl rand -hex 32>
DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_dev
APP_DATABASE_URL=postgres://goldsmith_app:localapp@localhost:5432/goldsmith_dev
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_test
STORAGE_ENDPOINT=http://localhost:8333
STORAGE_BUCKET=goldsmith-files
STORAGE_ACCESS_KEY_ID=goldsmith-local
STORAGE_SECRET_ACCESS_KEY=goldsmith-local-only
```
- The api refuses to start without `APP_ENV`, `APP_URL` and `SESSION_SECRET`, and `SESSION_SECRET` needs at least 32 characters. What it is used for: it keys the HMAC of phones and addresses in the rate-limit tables, signs file links and edit tokens. It does not hold sessions.
- `postgres` / `postgres`, `goldsmith_app` / `localapp` and the `goldsmith-local` store keys are local-only values published in the repository. They never go to staging or production.
- Leave every other variable empty; an empty value counts as unset. All 82 variables are explained in [database-backend.md](database-backend.md#environment-variables).
### 3.4 Start PostgreSQL and the object store
```sh
colima start          # macOS only
npm run db:up         # PostgreSQL 17, waits until healthy
npm run storage:up    # SeaweedFS with an S3 gateway on 127.0.0.1:8333
```
`db:up` creates `goldsmith_dev` and `goldsmith_test` on first start. Without `storage:up` the api starts with file features off.
### 3.5 Create databases and the app login, then migrate and seed
```sh
npm run db:create         # databases, and the goldsmith_app login (development only)
npm run storage:create    # buckets goldsmith-files and goldsmith-files-test
npm run db:migrate        # applies all 54 migrations; a second run says "up to date"
npm run db:seed           # demo data for "Jai Gulab Dev Jewellers"
```
`db:create` must print `App role goldsmith_app: login ready`, or the api cannot connect as the app role. To start over: `npm run db:reset && npm run db:seed`.
### 3.6 Run the product
```sh
npm run dev
```
This starts web (`http://localhost:3000`) and api (`http://localhost:4000`) together, each prefixed `web` or `api` in the output. If either stops, the other is stopped too and the output names the failed one. Ctrl+C stops both. One package only: `npm run dev -w @goldsmith/web` (needs no `.env`) or `npm run dev -w @goldsmith/api`.
Expected in the api log: `[api] ready on http://localhost:4000 (APP_ENV=development)`, `[files] object storage bucket goldsmith-files ready`, `[jobs] scheduler started (poll 15000 ms)`, `[whatsapp] delivery mode stub`, `[email] intake mode off`.
Check:
```sh
curl -s localhost:4000/health
```
Expect HTTP 200, `"status":"ok"`, `"database":"up"`. The web dev server proxies only `/api` to the api, so check `/health` on port 4000, not 3000. Vite is started with `--host=0.0.0.0`, which makes the dev web server reachable from other machines on your network; the api and the database are not.
### 3.7 Sign in
Seeded users have no password. Give one a password (development only), then sign in on the web:
```sh
npm run db:dev-password -- "Sanjay Seth" "counter-2026"
```
| Name | Role | Phone to sign in with | Lands on |
| --- | --- | --- | --- |
| Sanjay Seth | owner | `98410 33333` | `decisions` |
| Rajesh Verma | staff | `98410 11111` | `today` |
| Deepak Rao | staff | `98410 22222` | `today` |
| Vijay Kumar | karigar (KG-04) | `98400 40404` | `k-jobs` (phone screen) |
| Mahesh Soni | karigar (KG-02) | `98400 20202` | `k-jobs` |
| Lakshmi Devi | karigar (KG-01) | `98400 10101` | `k-jobs` |
Open `http://localhost:3000`, enter the phone and the password. The password must be at least 8 characters. Five wrong passwords lock an account for 15 minutes. Try the karigar screen on a narrow window: it is one phone page with Jobs, Gold and Me tabs ([karigar-portal.md](karigar-portal.md)).
Sign-in with curl, to test the api alone:
```sh
curl -s -c /tmp/jar -X POST localhost:4000/api/auth/signIn \
  -H 'content-type: application/json' -d '{"phone":"98410 33333","password":"counter-2026"}'
```
Activation and password-reset emails go to the stub mailbox in development: open `http://localhost:4000/dev/mailbox` for the link. `npm run db:dev-session -- "Sanjay Seth"` opens a 12-hour session and prints a token for `curl -b 'gs_session=<token>'`.
### 3.8 Run the checks
```sh
npm run lint
npm run typecheck
npm test
npm run build
```
`npm test` runs shared, web and api tests; the api tests wipe and migrate `TEST_DATABASE_URL`'s database (its name must end in `_test`). `npm run build` builds shared, then web into `packages/web/dist`, then api into `packages/api/dist`. Details: [testing.md](testing.md).
### 3.9 When something fails
| Symptom | Fix |
| --- | --- |
| `[api] Invalid api configuration:` and a list | Fix each named variable in `.env`. The message names the variable, never its value. |
| `[files] object storage is not reachable` | `npm run storage:up`, or unset `STORAGE_BUCKET`. |
| `/health` returns 503 with `"database":"down"` | `npm run db:up`; check `DATABASE_URL` and `APP_DATABASE_URL`; run `npm run db:create`. |
| Web shows "Cannot reach the server" | The api is not running on `API_PORT` (default 4000), or `API_PORT` in `.env` differs from where the api listens. |
| Web signs you out or sign-in does nothing | Open the web through `http://localhost:3000` only; the session cookie works because web and api share one origin through the dev proxy. |
| The same port is busy | Set `API_PORT` / `WEB_PORT` in `.env`, or use a lane ([parallel-lanes.md](parallel-lanes.md)). |
More database messages: [database-backend.md](database-backend.md#a13-when-something-fails).
## 4. Day-to-day development
| Task | How |
| --- | --- |
| Start / stop services | `npm run db:up`, `npm run storage:up`, `npm run db:down` (data stays in the Docker volumes; `docker compose down -v` deletes it) |
| Two branches at once | A lane: `LANE=a` gives separate databases, buckets and ports (api 4001, web 3001). [parallel-lanes.md](parallel-lanes.md) |
| New database change | `npm run db:new -- <name>`, write the SQL, `npm run db:migrate`. Never edit an applied migration. |
| New api operation | Declare it in the shared contract and add a handler. [api.md](api.md) |
| New screen or data read | Use `useQuery` and `useAction`, never `fetch` or the prototype store. [web-data.md](web-data.md) |
| Shared rules | Put them in `packages/shared`. Never copy a shared module into web or api: `npm run lint` fails and names the copy. |
| Before a pull request | `npm run lint`, `npm run typecheck`, tests of the folders you touched; the full `npm test` once per epic ([parallel-lanes.md](parallel-lanes.md#test-policy)). |
The web app still has screens that read the in-memory prototype store while their epics are unwired; `npm run lint` prints the count. In a production build the prototype store is swapped out, and `node scripts/check-production-bundle.mjs` fails if prototype or demo code is in `packages/web/dist`.
## 5. Integrations
Each integration has a local stand-in. Set the real one only when you need it.
| Integration | Local default | Variables | Real setup |
| --- | --- | --- | --- |
| Account and notice email | `stub`: emails kept in api memory at `/dev/mailbox` | `ACCOUNT_EMAIL_MODE`, `GMAIL_USER`, `GMAIL_APP_PASSWORD` | Section 5.1 |
| WhatsApp | `stub`: messages shown in the dev bubble | `WHATSAPP_*` | Section 5.2 |
| Email order intake | Off | `EMAIL_INTAKE_*` | Section 5.3 |
| Alerts to the developer | Stored in `ops_alerts` and logged | `ALERT_EMAIL` | Section 5.4 |
| Email inbox (IMAP), LLM parser (`GEMINI_API_KEY`) | Not used | `EMAIL_IMAP_*`, `GEMINI_API_KEY` | Read into the config; no code uses them yet. Nothing to set up. |
### 5.1 Gmail ([notifications.md](notifications.md#email-gmail))
1. Turn on 2-Step Verification on the sending Gmail account.
2. Create an app password (Google account, Security, App passwords). It is not the account password.
3. Set `ACCOUNT_EMAIL_MODE=gmail`, `GMAIL_USER=<the account>` and `GMAIL_APP_PASSWORD=<the app password>`. The account is also the from address. Missing either value stops the api at start and names it.
4. Check: request a password reset for a test user; the email arrives instead of showing in `/dev/mailbox`.
A personal account sends about 500 messages a day and Workspace about 2,000; the owner is to confirm the account before go-live (FU-052).
### 5.2 WhatsApp, Meta Cloud API ([whatsapp.md](whatsapp.md#meta-setup))
1. In Meta Business Manager create a WhatsApp Business Account, add the sender numbers, and note each phone number id.
2. Create a system user with `whatsapp_business_messaging` and `whatsapp_business_management` and generate its token (`WHATSAPP_ACCESS_TOKEN`).
3. Copy the app secret (`WHATSAPP_APP_SECRET`).
4. Under WhatsApp, Configuration, set the callback URL `https://<api host>/api/whatsapp/webhook`, enter a verify token you choose (`WHATSAPP_VERIFY_TOKEN`, for example from `openssl rand -hex 16`), and subscribe to `messages` and `message_template_status_update`. Meta must reach this URL over the internet, so it needs a deployed api.
5. Set `WHATSAPP_DELIVERY_MODE=whatsapp`, `WHATSAPP_BUSINESS_ACCOUNT_ID`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_SENDERS` (`Name|+919800000000|<phone number id>`, entries separated by `;`) and the three secrets. The default sender must be one entry of the list. Start the api; each sender becomes a database row.
6. As the owner, register the message templates and wait for Meta's approval (FU-EP12-01).
No Meta account or credentials exist yet in this project.
### 5.3 Email order intake with Amazon SES ([leads.md](leads.md#ses-set-up-fu-ep29-01))
Needs a deployed api reachable over HTTPS.
1. Verify the shop's domain in SES in ap-south-1.
2. Add an MX record for the inbox domain pointing to `inbound-smtp.ap-south-1.amazonaws.com`.
3. Create a receipt rule for `EMAIL_INBOX_ADDRESS` with an S3 action (bucket `EMAIL_INTAKE_BUCKET`) and an SNS topic (`EMAIL_INTAKE_SNS_TOPIC_ARN`).
4. Subscribe the topic over HTTPS to `https://<api host>/api/email/inbound`; the api confirms the subscription itself.
5. Add an S3 lifecycle rule deleting raw emails after 365 days.
6. Give the api's IAM role `s3:GetObject` on the bucket (no access-key variable exists for this).
7. Set `EMAIL_INTAKE_MODE=ses`, `EMAIL_INBOX_ADDRESS`, `EMAIL_INTAKE_SNS_TOPIC_ARN`, `EMAIL_INTAKE_BUCKET` and, if not Mumbai, `EMAIL_INTAKE_REGION`.
Not configured yet (FU-EP29-01).
### 5.4 Alerts
Set `ALERT_EMAIL` to the address that should receive every operational alert (failed sends, failed or missed jobs, uptime, backups). It sends through the same email mode as 5.1. Unset means alerts are only stored and logged. Commands and thresholds: [observability.md](observability.md).
## 6. Build, CI and repository rules
### 6.1 Build
`npm run build` runs `build` in each workspace in order: shared (`tsc`), web (`vite build` into `packages/web/dist`), api (`tsc -p tsconfig.build.json` into `packages/api/dist`). The api compiles against the built shared package, so shared goes first. After the web build run `node scripts/check-production-bundle.mjs`. Start the built api with `npm run start -w @goldsmith/api` (`node dist/index.js`); it loads no `.env`, so the environment must already be set.
### 6.2 What CI does ([ci.yml](../../.github/workflows/ci.yml))
It runs on every push and pull request, as five jobs that are the required checks on `main`:
| Check | What it runs |
| --- | --- |
| `Lint` | Biome, the shared-duplicate, bundled-image, store-usage and focused-test checks, and the story-status table check |
| `Typecheck` | `tsc --noEmit` for shared, web, api |
| `Test` | A PostgreSQL 17 service and a SeaweedFS container, `storage:create`, `db:migrate` twice, `db:status`, `db:seed`, then shared, web and api tests and a run record |
| `Build` | shared, web, bundle check, api. On a push to `main` it uploads the artefact `release-<commit sha>` (90 days) |
| `Secret scan` | gitleaks over the history of the commit under test |
Use Node from `.nvmrc`. The local-only credentials in the repository are chosen so gitleaks does not flag them; a real password in a `postgres://user:password@` string fails the scan.
### 6.3 Repository rules ([branch-protection.md](branch-protection.md), [repository.md](repository.md))
- `main` accepts changes only through pull requests with all five checks green and the branch up to date; no force pushes, no deletions, nobody bypasses.
- Admin: `prabhu0023`. Everyone else gets the Write role.
- New migrations are named by UTC timestamp so parallel branches never collide ([parallel-lanes.md](parallel-lanes.md#migration-names)). `docs/STORY-STATUS.md` is generated: run `npm run docs:status`.
## 7. Deployment, step by step
Staging and production do not exist. The deploy job (EP-01-S12) and promotion (EP-01-S13) are not started. What the repository fixes is the target: AWS Mumbai (ap-south-1), RDS for PostgreSQL, S3 for files, the api on an AWS compute service chosen when deployment is built, all in one account and region with the api reaching RDS and S3 over the private network (D1a, D10). Everything else below is what the code requires, with gaps marked.
### 7.1 Rules every deployment keeps
- Migrations run before the new api serves; a failed migration stops the deploy (the CLI exits 1).
- Each environment reads only its own configuration; the database, storage credentials and `SESSION_SECRET` differ per environment; staging cannot reach the production database.
- CI deploys to staging from green `main` builds only; production gets the same artefact that ran on staging, with no rebuild.
- The api connects as `goldsmith_app`; staging and production refuse to start otherwise.
- Secrets live only in the provider's secret store.
### 7.2 The sequence
| Step | Action | Tag | Detail |
| --- | --- | --- | --- |
| 1 | Decide the open items: compute service, secret store, RDS sizing, TLS and proxy, first shop | gap | [Open items](#open-items-and-gaps) |
| 2 | Build the release; take the `release-<sha>` artefact | repo | [6.1](#61-build), [database-backend.md C4](database-backend.md#c4-build-the-release-repo) |
| 3 | Provision PostgreSQL 17, the database, the owner login and the `goldsmith_app` login | code | [database-backend.md C5](database-backend.md#c5-provision-postgresql-and-create-the-logins-code) |
| 4 | Create the private S3 bucket and access | code | [database-backend.md C6](database-backend.md#c6-create-the-bucket-and-credentials-code) |
| 5 | Put each process's variables in the secret store | repo, code | [database-backend.md C7](database-backend.md#c7-set-configuration-and-secrets-repo-code) |
| 6 | Run the migrations with the owner login | repo, code | [database-backend.md C8](database-backend.md#c8-run-the-migrations-repo-code) |
| 7 | Start the api, check the grants, point the platform health check at `GET /health` | code | [database-backend.md C10](database-backend.md#c10-verify-the-grants-then-start-the-api-code) |
| 8 | Publish the web build and route traffic (section 7.3) | gap | below |
| 9 | Create the first shop and owner | gap | [database-backend.md C11](database-backend.md#c11-create-the-first-shop-and-owner-gap) |
| 10 | Connect Gmail, WhatsApp and SES (section 5) | repo | [5](#5-integrations) |
| 11 | Verify everything (section 7.4) | code | below |
| 12 | Schedule backups and monitoring | repo, gap | [database-backend.md C13](database-backend.md#c13-schedule-backups-and-monitoring-repo-gap) |
### 7.3 Web and api behind one origin [gap]
What the code requires, from the web and api sources:
- The web app calls `/api/...` with relative URLs and relies on the session cookie, so the web and the api must be served from one origin. In development the Vite proxy does this. There is no configurable api base URL in the web app.
- The api does not serve the web build. `packages/web/dist` is static files (an `index.html` plus assets) that something else must host.
- So the proxy in front must serve `packages/web/dist` for ordinary paths, with `index.html` as the fallback for app routes (the app has routes such as `/activate` and `/reset-password`), and forward `/api/*` to the api. `/health` is an api path outside `/api`; forward it too if the health check or the uptime watcher uses the public host (`UPTIME_TARGET_URL`).
- The live stream `GET /api/live` is a long-lived Server-Sent Events response. The proxy must not buffer or time it out early.
- `APP_URL` must be the public web origin exactly: the live stream refuses a foreign `Origin`, and activation and reset links are built from it.
- The session cookie is `Secure` outside development, so serve everything over HTTPS.
- Express has no `trust proxy` setting, so behind a proxy every caller shares one address bucket in the rate limits. FU-006 and FU-108 record this as blocking production.
Which AWS service hosts the static files, which one is the proxy, and which one runs the api is not decided ([gap 1 and 2](#open-items-and-gaps)).
### 7.4 Verify
| Check | Pass |
| --- | --- |
| `GET https://<host>/health` | 200, `"database":"up"`, `"env"` the environment |
| `db:status` as the owner | every migration `applied` |
| Open `https://<host>` | The sign-in page loads, with no console errors about `/api` |
| Sign in with the first owner | Lands on `decisions` |
| `delete from audit_entries` as `goldsmith_app` | permission denied |
| Upload a photo to a piece, open it | 200 with an image type |
| Live updates: two browsers on one piece | A change in one shows in the other within about a second |
| `npm run uptime:check` with `UPTIME_TARGET_URL` set | `Uptime ok` |
| `npm run backup:db`, `npm run backup:list` | a `complete` `daily full` row |
| Activation email | arrives from the Gmail account, not at `/dev/mailbox` (in production the stub is refused) |
## 8. Operating the system
| Area | What to do | Reference |
| --- | --- | --- |
| Backups | Daily `backup:db`, `backup:files`, `backup:prune`; `backup:check` each morning; keep `BACKUP_ENCRYPTION_KEY` apart from the backups | [backup.md](backup.md) |
| Restore drill | `drill:run`, the eight manual steps, `drill:record`; before go-live and on the interval the owner sets | [restore-drill.md](restore-drill.md) |
| Monitoring | `ops:watch` every minute from outside the api; `alerts:list`, `alerts:ack`, `ops:dashboard` | [observability.md](observability.md) |
| Background jobs | Run inside the api; the owner can list and retry runs | [jobs.md](jobs.md) |
| Secrets | Rotate by [secrets-rotation.md](secrets-rotation.md), record with `npm run secret:record` | [secrets-rotation.md](secrets-rotation.md) |
| Security | Rate limits, consent, deletion requests, access review every 90 days, pen test | [security.md](security.md), [pen-test.md](pen-test.md) |
| Migrations | Forward-only; fix a bad one with a new migration or a restore | [database-backend.md](database-backend.md#migrations) |
| Who can change `main` | Pull requests with five green checks | [branch-protection.md](branch-protection.md) |
## Open items and gaps
Nothing here is invented; each item names what the repository leaves open and where it is recorded. The database-specific gaps (RDS definition, TLS to RDS, installing the artefact, table growth, cloud backups) are numbered in [database-backend.md](database-backend.md#open-items-and-gaps) and not repeated.
| # | Gap | Blocks | Source |
| --- | --- | --- | --- |
| 1 | Which AWS compute service runs the api; staging and production targets | 7.2 steps 7 and 8 | PRODUCTION-SCOPE.md D1a; OQ-EP01-02 (Unanswered) |
| 2 | Where the web build is hosted and which proxy serves web and api on one origin, including the SSE route. No Dockerfile, infrastructure code or process manager exists for web or api. | 7.2 step 8, 7.3 | `git ls-files`; `ci.yml` |
| 3 | Deploy pipeline: EP-01-S12 and EP-01-S13 are not started; `ci.yml` has no deploy job | 7.2 | `docs/STORY-STATUS.md`; [branch-protection.md](branch-protection.md) |
| 4 | `trust proxy` for the real proxy | production | FU-006, FU-108 |
| 5 | Domain name and TLS certificates for the shop | 7.3 | not in the repository |
| 6 | First shop and owner in staging and production; the setup wizard (EP-45) is not built | 7.2 step 9 | EP-45; [database-backend.md gap 9](database-backend.md#open-items-and-gaps) |
| 7 | Gmail account type and from address; Meta account, credentials and templates; SES setup | 5.1 to 5.3 | FU-052, FU-EP12-01, FU-EP29-01 |
| 8 | Secret store service and how secrets reach each process | 7.2 step 5 | `.env.example`; FU-104 |
| 9 | Several api processes: live presence is per process, cross-process live events wait up to 500 ms | scaling | FU-010, FU-011 |
| 10 | Staging mailbox `/dev/mailbox` is unauthenticated outside production while the stub runs | staging with real data | FU-005 |
| 11 | Operating systems other than macOS with Colima are not documented | 3.1 | README |
| 12 | Go-live data import (karigars, customers, stock, scales, pool balance, accounts) and the go-live checklist | launch | EP-41 stories |
| 13 | Penetration test: who and when | launch | FU-106, [pen-test.md](pen-test.md) |
| 14 | Owner account recovery when phone and email are both lost | operations | OQ-EP04-03 |
