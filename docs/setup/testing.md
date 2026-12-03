# Testing (EP-40)

One command per suite, from the repository root. Every command works in a lane: set `LANE` in `.env` (see `docs/setup/parallel-lanes.md`) and the tests use that lane's `goldsmith_<lane>_test` database and bucket.

| What | Command | Needs |
| --- | --- | --- |
| Everything CI runs | `npm run lint && npm run typecheck && npm test && npm run build` | Postgres and the object store (`npm run db:up`, `npm run storage:up`) |
| Shared domain (weights, match, edit tokens, permissions) | `npm test -w @goldsmith/shared` | Nothing |
| Web | `npm test -w @goldsmith/web` | Nothing |
| Api | `npm test -w @goldsmith/api` | Postgres and the object store |
| One api folder or file | `npm test -w @goldsmith/api -- test/pipeline` | Same |
| Lint, including the focused-test guard (`.only`, `fit`, `fdescribe` in unit specs and `*.e2e.ts`) | `npm run lint` | Nothing |
| Browser end-to-end suite, local (EP-40-S12) | `LANE=a npm run e2e:local` | Postgres, the object store, Google Chrome (see below) |
| Race tests repeated 50 times | `RACE_RUNS=50 npm test -w @goldsmith/api -- test/stock test/match-gate/concurrency.test.ts test/match-gate/accept-loss.test.ts test/parcels/tag-rules.test.ts test/leads/link-line-concurrency.test.ts test/problems/concurrency.test.ts` | Postgres and the object store |
| Live-event coverage manifest | `npm test -w @goldsmith/api -- test/live/event-coverage.test.ts` | Postgres and the object store |
| Currency sweep (no currency sign on any route) | `npm test -w @goldsmith/web -- currency-sweep` | Nothing |
| Skipped-suite rule | `npm test -w @goldsmith/api -- test/db/required-in-ci.test.ts` | Postgres and the object store (the api global setup runs first) |
| Secret scan | `gitleaks git --config .gitleaks.toml --redact --no-banner --log-opts=HEAD .` | gitleaks |

The api global setup wipes and migrates the `_test` database once per run, so two api test runs in the same lane must not overlap.

## Rules the suites keep

- Weights are asserted as integers (stored units of 0.0001 g, comparison units of 0.00001 g). `no-float-tolerance.test.ts` fails if a test uses a float closeness matcher.
- Tests never read the real clock for a rule; they pass a fixed `now` or a test clock.
- A focused test (`.only`, `fit`, `fdescribe`) fails `npm run lint` (`scripts/check-focused-tests.mjs`).
- A skipped database or object store suite is a hard error in CI: `test/db/global-setup.ts` stops the run when `CI` is set and `TEST_DATABASE_URL` or `STORAGE_ENDPOINT` is missing (`test/db/required-in-ci.test.ts`).

## The operation coverage manifest

`packages/api/test/manifest/operation-coverage.test.ts` lists every operation in the production and sign-in contracts with the test file that proves success, validation refusal, rule refusal and permission. It fails when an operation has no row, when a row names an operation that no longer exists, or when a cited file is missing, does not name the operation or shows no case for the column.

To add an operation:

1. Write its tests: a success, a refusal for each rule, a validation failure, and each role that must be refused.
2. Add one row to `MANIFEST` with the file for each column. A cell with nothing to test is `{ na: 'reason' }`.
3. The permission column is `permissions/role-matrix.test.ts`, which loops over the whole contract; the validation column can be `manifest/validation-matrix.test.ts`, which sends an empty body to every operation with a required field.
4. Run `npm test -w @goldsmith/api -- test/manifest`.

`permissions/shop-scoping.test.ts` checks that a user of one shop never sees another shop's records through any list or read operation. Add the new list or read operation to its `CALLS` list.

## Races

`packages/api/test/support/concurrency.ts` has `releaseTogether(calls)`, which starts the calls on one barrier so their HTTP requests overlap, and `expectExactlyOne(results)`, which returns the winner and the losers. Repeat a race test to look for flakes:

```
for i in $(seq 20); do npm test -w @goldsmith/api -- test/pipeline/concurrent-stock-out.test.ts || break; done
```
`raceRuns()` in the same file reads `RACE_RUNS` (default 1). The core races loop on it, each run on fresh fixtures: `stock/double-sell.test.ts`, `leads/link-line-concurrency.test.ts`, the accept-loss race in `match-gate/accept-loss.test.ts` and the tag race in `parcels/tag-rules.test.ts`. The other files named in the command above run once per start (some loop inside one run, for example `problems/concurrency.test.ts` runs 50 pairs). Per-push CI keeps one run. The workflow `.github/workflows/races.yml` (name `Races`) runs the command above with `RACE_RUNS=50` every night at 21:17 UTC and when started by hand (Actions, Races, Run workflow); its timeout is 30 minutes. It is not a required check.
## The live-event coverage manifest
`packages/api/test/live/event-coverage.test.ts` has one row for each key of `LIVE_CATALOGUE` (`packages/shared/src/live/live-catalogue.ts`) with the test that triggers the event and the audience it reaches. It fails when a catalogue event has no row, when a row names an event that is not in the catalogue, or when a cited file is missing or does not name the event. To add an event, add its delivery test and its row in the same change. Events proposed in gap G26 that are not in the catalogue yet have no test (FU-025).
## The currency sweep
`packages/web/src/components/currency-sweep.test.tsx` renders every route in `CLIENT_ROUTE_IDS` as the owner, staff and a karigar (33 routes by 3 identities = 99 combinations, listed with `console.info`) with pricing off and fails if any output holds a currency sign. A source guard fails when any non-test file under `packages/web/src` other than `components/ui/ValueSlot.tsx` holds the rupee sign or `style: 'currency'`. A new route joins the sweep without edits; give it parameters in `SAMPLE_PARAMS` if it needs them.
## The end-to-end suite (EP-40-S12)
`LANE=a npm run e2e:local` (`scripts/e2e-local.mjs`) refuses without `LANE` and unless `APP_ENV=development`, resets the lane's development database (`goldsmith_dev_a`), seeds it, gives the four fixture users a password, starts the lane's api (4001) and web dev server (3001), runs the Playwright specs in `packages/web/e2e` headless in the installed Google Chrome, and stops both servers and checks the ports are closed. Extra arguments go to Playwright: `LANE=a npm run e2e:local -- 04 05`. It takes about 31 s: 13 tests, 11 run, 2 are `test.fixme` (FU-EP40-02, FU-EP40-03). The specs run in file order and some use what an earlier spec left, so run the whole suite after a reset. On a failure Playwright keeps a screenshot and `error-context.md` in `test-results/e2e` and the server logs are in `test-results/e2e-runner` (both git-ignored). The specs read `E2E_WEB_URL` and `E2E_API_URL`, so they can run against staging later (FU-EP40-01).
The workflow `.github/workflows/e2e.yml` (name `E2E`) runs the same command in a job with its own Postgres and object store, after `npx playwright install --with-deps chrome`. It starts only by hand (Actions, E2E, Run workflow), has no schedule, uploads `test-results/e2e` and `test-results/e2e-runner` when it fails, and is not a required check. Staging runs and the deploy gate (S13 AC3, AC4) are not built (FU-EP40-01, FU-022).
## Required checks and the other workflows
The five required checks are the jobs of `ci.yml`: `Lint`, `Typecheck`, `Test`, `Build`, `Secret scan` (`docs/setup/branch-protection.md`). `Races` and `E2E` are separate workflows and block nothing.
## Timing
| Run | Time | Source |
| --- | --- | --- |
| CI per push, before EP-40 FEAT-001 to FEAT-004 (baseline) | 3 min 39 s for the Test job, of which Test api 2 min 37 s | recorded in the EP-40 plan |
| CI per push, final run on `ep40-testing` | not measured yet: nothing was pushed when this was written. After the push, read it with `PATH=$PATH:/opt/homebrew/bin gh run view <id> --json jobs` and write the Test job and Test api times here. | |
| `LANE=a npm run e2e:local` | about 31 s (13 tests) | measured locally, lane a |
| Races command with `RACE_RUNS=30` on four files | 3.4 s | measured locally, lane a |
| `RACE_RUNS=50`, the whole command above (23 files, 171 tests) | 6.9 s locally; the first Races run on GitHub will show the runner time (timeout 30 min) | measured locally, lane a |
New per-push tests are meant to add at most about 20 s; the 50-run races and the browser suite stay out of the push run.

## Run record in CI

Each test step writes a JSON report to `test-results/<suite>.json` (git-ignored). The step `Test run record` runs `node scripts/test-run-record.mjs`, which adds a table of commit, suite, passed, failed, skipped and duration to the job summary. Run it locally after a JSON run:

```
npm test -w @goldsmith/shared -- --reporter=default --reporter=json --outputFile.json=$PWD/test-results/shared.json
node scripts/test-run-record.mjs
```

## Not built yet
End-to-end runs on staging and the deploy gate (FU-EP40-01, FU-022); the two browser steps that wait for an edit-code reader and for the `decisions` screen (FU-EP40-02, FU-EP40-03); delivery tests for the G26 events that are not in the catalogue (FU-025); the ruleset's up-to-date setting (FU-EP40-04). The list is in `docs/followups.md`.
