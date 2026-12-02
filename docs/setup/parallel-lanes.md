# Parallel lanes (two branches on one Mac)

A lane is a second (or third) checkout of the repository, a git worktree on its own branch, that builds, tests and runs next to the others without touching their databases or ports. One variable selects it: `LANE`, a single lower-case letter. With `LANE` unset everything works as before.

| | Default (no `LANE`) | `LANE=a` | `LANE=b` |
| --- | --- | --- | --- |
| Development database | `goldsmith_dev` | `goldsmith_dev_a` | `goldsmith_dev_b` |
| Test database (wiped by `npm test`) | `goldsmith_test` | `goldsmith_a_test` | `goldsmith_b_test` |
| api port (`API_PORT`) | 4000 | 4001 | 4002 |
| web dev port (`WEB_PORT`) | 3000 | 3001 | 3002 |

Lane `n` gets ports 4000 + n and 3000 + n (a = 1, b = 2, … z = 26). The lane is added to the database names in `DATABASE_URL` and `TEST_DATABASE_URL`, so a lane's `.env` keeps the same URLs as the main checkout. The test database is `goldsmith_<lane>_test` rather than `goldsmith_test_<lane>` so that it still ends in `_test`: the test wipe guard (`packages/api/test/db/test-db-guard.ts`) refuses every other name. A URL that already names the lane's database is kept as it is. An `API_PORT` or `WEB_PORT` that is set wins over the lane default. The code is in `packages/api/src/lane.ts` (api, database commands, tests) and `packages/web/vite.config.ts` (web port).

## Create a lane

From the main checkout (`.worktrees/` is git-ignored):

```sh
git fetch origin
git worktree add .worktrees/lane-a -b <branch> origin/main
cp .env .worktrees/lane-a/.env
cd .worktrees/lane-a
npm ci
```

Then add these lines to the lane's `.env` (it is git-ignored like every `.env`; never commit it):

```sh
LANE=a
APP_URL=http://localhost:3001
```

Leave `DATABASE_URL`, `TEST_DATABASE_URL`, `API_PORT` and `WEB_PORT` as they are in the main checkout's `.env` (local docker-compose values: `DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_dev`, `TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/goldsmith_test`, ports empty). Lane b is the same with `.worktrees/lane-b`, `LANE=b` and port 3002.

`APP_DATABASE_URL` (the api's `goldsmith_app` connection, docs/setup/database.md) takes the lane like `DATABASE_URL`: keep the main checkout's value, `postgres://goldsmith_app:localapp@localhost:5432/goldsmith_dev`.

Create the lane's databases, then load them:

```sh
npm run db:create                      # creates goldsmith_dev_a and goldsmith_a_test if missing; safe to repeat
npm run db:reset && npm run db:seed    # the lane's development database only
npm test                               # wipes and migrates goldsmith_a_test only
```

`db:create` creates the databases that `DATABASE_URL` and `TEST_DATABASE_URL` name, after the lane is applied, and prints `Created` or `Exists` for each. It never drops anything, so it is safe on a Docker volume that already holds data. The database commands print `Lane a: database goldsmith_dev_a` first, so you can see which database they act on.

## Run lanes at the same time

One PostgreSQL container serves every lane. Start and stop it from the main checkout only (`npm run db:up`, `npm run db:down`); `db:up` from a worktree can recreate the container (its mount path differs), though the data volume stays.

One object store (`objectstore`, EP-09) serves every lane too, with a bucket per lane: `goldsmith-files-a` / `goldsmith-files-a-test`, `goldsmith-files-b` / `goldsmith-files-b-test` (same `STORAGE_BUCKET=goldsmith-files` in every `.env`; the lane is added). Start it from any checkout with `docker compose up -d --wait objectstore` (`npm run storage:up`), which starts only that service, then `npm run storage:create` in each lane. See [files.md](files.md).

Then, in each checkout's own terminal:

```sh
npm run dev       # main: web 3000, api 4000; lane a: 3001 / 4001; lane b: 3002 / 4002
npm test          # each lane wipes only its own test database
```

Check each api with `curl http://localhost:4001/health` (lane a) or `curl http://localhost:4002/health` (lane b).

## Migration names

New migrations are named with the UTC minute they were created, in the format `YYYYMMDDTHHMM_<name>.sql`, for example `20261121T1030_metal_pool_ledger.sql`. `<name>` uses only `a-z`, `0-9` and `_`. Create one with:

```sh
npm run db:new -- metal_pool_ledger    # writes packages/api/migrations/<UTC timestamp>_metal_pool_ledger.sql
```

Then write the SQL into that file. The existing `0001_…` to `0015_…` keep their names and always run first: the runner applies files in file-name order, and a four-digit name sorts before every timestamp. Never add another four-digit file, and never rename or edit a migration after it is applied anywhere.

Two branches merge in either order, so a migration from the branch merged second can have an earlier timestamp than one already applied. The runner applies every file that has no history row, even one that sorts before an applied file, and `npm run db:status` lists it as `pending` until then. `db:status` also shows `applied`, `changed` (file edited after it was applied) and `missing` (applied, but the file is gone); `db:migrate` stops on `changed` or `missing` before applying anything. Two files with the same timestamp stop the run with an error naming both: run `db:new` again on the branch not yet merged and move its SQL into the new file.

A migration that adds audit kinds widens `audit_entries_kind_check` order-safely: `20261122T0720_ep05_users_roles.sql` reads the kinds already in the constraint with the pattern `'([a-z_]+)'`, adds its own and rebuilds the constraint, so kinds another lane added first are kept. That pattern matches only `a-z` and `_`, so an audit kind must not contain a digit or any other character (`image_v2_added` would be dropped without an error). A later block that widens the check can reuse the same pattern.

The history table `schema_migrations` stores the version as a number: `7` for `0007`, `202611211030` for `20261121T1030`. On a database migrated before timestamp names existed, the next `db:migrate` widens that column from `integer` to `bigint` and keeps its rows.

## Merge order

Each lane has its own pull request. When both are ready:

1. Merge the first PR whose five checks (Lint, Typecheck, Test, Build, Secret scan) are green.
2. Rebase the other branch onto the new main: `git fetch origin && git rebase origin/main`, then `git push --force-with-lease`.
3. Let CI run again on the rebased branch. CI tests one database, `goldsmith_test`, with every migration of both branches, in name order.
4. Merge it once all five checks are green again.

After the rebase, run `npm run db:migrate` in the lane to apply the other branch's migrations to its development database.

## Shared files: story status and follow-up IDs

Parallel branches used to conflict on two shared files. These rules avoid that:

- **`docs/STORY-STATUS.md` is generated.** Do not edit it by hand on a branch. Change the `- **Status:**` line of the story in `docs/stories/EP-xx-stories.md` (`Partial: <gap>` for a partial story; the text after `Partial:` becomes its line in the Partial stories list), then run `npm run docs:status`, which rewrites the table and the list from every story file. `npm run docs:status -- --check` fails when the file is out of date; `npm run lint` and the CI Lint job run it. After a merge, run `npm run docs:status` on the rebased branch (or on `main`) and commit the result; a conflict in `STORY-STATUS.md` is resolved the same way, by taking either side and regenerating.
- **New follow-up IDs are per epic: `FU-EPxx-NN`**, for example `FU-EP19-01` for the first follow-up EP-19 records, then `FU-EP19-02`. `xx` is the epic that records the follow-up (the branch's epic), with two digits; `NN` counts from 01 within that epic. Two branches never pick the same ID, so rows in `docs/followups.md` do not collide. Existing `FU-NNN` IDs (FU-001 to FU-081) keep their numbers; never renumber an ID that is already referenced.

## Test policy

The full suite takes minutes and wipes the lane's test database, so it is not run at every step:

- **Each coding step** runs `npm run lint`, `npm run typecheck` and the test folders it touched, e.g. `npx vitest run test/live` in `packages/api`, and records the commands and results in its commit message.
- **The full suite** (`npm test`) runs once per epic, before review.
- **Reviewers** read the recorded results instead of rerunning them.
- **Docs-only syncs** (story status lines, `STORY-STATUS.md`, follow-ups) run `npm run lint` and `npm run typecheck`; `npm run lint` includes the `STORY-STATUS.md` check.
- **CI** is the final full run on every push and pull request.

Two causes of false failures in the full suite have been fixed. Keep them in mind when writing tests:

- A request a test starts without awaiting it (e.g. a heartbeat on `setInterval`) must finish before the harness closes the server. Otherwise its fetch fails with `SocketError: other side closed` after the tests have passed, and Vitest fails the run on the unhandled rejection (`packages/api/test/live/presence.test.ts` waits for its heartbeats in `afterAll`).
- Every `DROP DATABASE` forces a checkpoint that flushes the whole shared PostgreSQL server's dirty buffers, from every test file and every lane. Under a full run one drop can take several seconds, so an after hook that drops several temp databases ran past Vitest's default 10 s hook timeout. The api's `hookTimeout` is 60 s (`packages/api/vitest.config.ts`); keep slow database work in hooks or in tests with an explicit timeout.

## Remove a lane

```sh
git worktree remove .worktrees/lane-a
```

Its databases stay until you drop them, for example with `docker compose exec postgres dropdb -U postgres goldsmith_dev_a`.
