# EP-40: Automated testing · stories

Epic document: [EP-40 Automated testing](../epics/EP-40-automated-testing.md)

Role note: this is a layer E testing epic with no end user. Stories use "Developer" for the person writing and running the tests, and "System" for the CI service acting on its own. "Rules enforced on the server" here means rules enforced by the CI pipeline, the test environment configuration and the product API under test, because the epic's own operations (Create and Delete Test database, Create Test session) exist only in test environments. Fixtures follow the seed from EP-02-S13: scales Bench balance (readability 0.0001 g, capacity 600 g) and Platform scale (0.01 g, 30 kg); parcels BATCH-2026-041 to 046 as seeded; karigars KG-01 Lakshmi Devi, KG-02 Mahesh Soni and KG-04 Vijay Kumar; staff ST-01 Rajesh Verma and ST-02 Deepak Rao; owner Sanjay Seth. All fixture weights are integers in units of 0.0001 g, and all fixture customers are made up.

---

## EP-40-S1: Developer can run unit tests for the shared package in one command

- **Story ID:** EP-40-S1
- **Status:** Done: AC1: root `npm test` runs shared, web and api in turn and vitest prints the passed, failed and skipped counts; AC2, AC3: vitest's exit code (1 naming the file and test on a failure, 0 when all pass); AC4: `scripts/check-focused-tests.mjs` (in `npm run lint` and the CI Lint step), `scripts/check-focused-tests.test.ts` "fails with exit 1 naming file and line for each focused form"; AC5: `scripts/test-run-record.mjs` and the CI step `Test run record`, `scripts/test-run-record.test.ts` "prints one row per suite with commit, passed, failed, skipped and duration". PR #18.
- **Title:** Developer can run unit tests for the shared package in one command
- **As a:** Developer
- **I want:** the test runner from EP-01-S8 set up in the shared package and the server service layer, with one command that runs every unit test in one run and exits non-zero on any failure
- **So that:** every domain rule and service function has a single, fast check that CI and developers both use (FR-40-1, BR-40-1)
- **Acceptance criteria (Given / When / Then):**
  1. Given the repository root, when a developer runs the unit test command, then every test file under the shared package (the port of `src/domain/**`) and the `api` service layer runs in one process and the summary lists passed, failed and skipped counts.
  2. Given one unit test that fails, when the command finishes, then it exits with a non-zero code and names the failing file and test.
  3. Given all unit tests pass, when the command finishes, then it exits with code 0.
  4. Given a test file marked as focused (only this test) is committed, when the command runs in CI, then the run fails, so a focused test cannot silently skip the rest.
  5. Given a CI run, when the unit step finishes, then a test run record with commit, suite `unit`, passed, failed and duration is kept with the run.
- **Rules enforced on the server:** CI runs the command on its own machines; a local pass does not count (EP-01-S8). Focused and skipped-by-default tests are refused in CI. Unit tests touch no database and no network.
- **Live events emitted / consumed:** None
- **Audit entry written:** No. Test results are kept by the CI service as the test run record (epic section 9).
- **Data changes:** None in the product database. Adds the unit test configuration to the shared package and `api`, and the test run record to CI output.
- **UI reference:** No screen
- **Non-functional checks:** Performance: the unit suite finishes inside the time limit the team agrees, so it runs on every push (epic section 13). Open question: which test tooling is used for the web app and the karigar web app.
- **Depends on:** EP-01-S2, EP-01-S3, EP-01-S8, EP-03-S12
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S2: Developer can run weight and ceiling unit tests on integer units

- **Story ID:** EP-40-S2
- **Status:** Done: AC1: `shared/test/weights.test.ts` "S2 AC1: 41.5900 g is 415900 units and reads back as 41.5900" and "round-trips the S2 example values"; AC2: `shared/test/weights.test.ts` "AC2: gross 485.5000 g less stones 38.2000 g is 447.3000 g net"; AC3: `shared/test/scale-registry.test.ts` "AC1: 13 weighings on the bench balance give 0.00065 g", `shared/test/match.test.ts` "is half a step per weighing: 13 weighings on a 0.0001 g scale = 0.00065 g"; AC4: `shared/test/scale-registry.test.ts` "AC2: one platform weighing plus 300 bench weighings give 0.0200 g"; AC5: `shared/test/weights.test.ts` "refuses five decimals and a bare sign instead of rounding" and `shared/test/contract.test.ts` "refuses the negative weight %s" (the negative check lives in the contract field `weightG`, not in `gramsToUnits`); AC6: `domain/prototype-match.test.ts` "Seed weights (EP-40-S2 AC6)"; guard: `manifest/no-float-tolerance.test.ts`. PR #18 and EP-40 FEAT-001. Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run weight and ceiling unit tests on integer units
- **As a:** Developer
- **I want:** unit tests for the shared weight helpers (gram text to integer units and back, net, sum) and for the ceiling function, all asserting integer equality
- **So that:** a change to the unit or the rounding cannot alter a stored weight or the match ceiling without a test failing (FR-40-3, BR-40-4, BR-40-5)
- **Acceptance criteria (Given / When / Then):**
  1. Given the text "41.5900", when it is converted to units, then the result is exactly 415900, and converting 415900 back gives "41.5900" with 4 decimals.
  2. Given gross 485.5000 g and stones 38.2000 g, when net is computed, then it equals exactly 4473000 units (447.3000 g), checked with integer equality and never with a float tolerance.
  3. Given one parcel weighing and 12 tag weighings, all on the Bench balance, when the ceiling is computed, then it equals 13 half-steps of 0.0001 g, which is 0.00065 g (epic acceptance criterion 1).
  4. Given one weighing on the Platform scale and 300 on the Bench balance, when the ceiling is computed, then it equals 0.0200 g, which is 200 units (FR-40-3, mockup 14).
  5. Given text with 5 decimals such as "1.23456", or a negative weight where the field does not allow it, when it is converted, then the helper refuses it rather than rounding.
  6. Given every weight in the seed fixture, when each is converted to units and back, then each round trip returns the original text.
- **Rules enforced on the server:** The tests call the same shared functions the server uses for the gate (EP-02-S2, EP-14-S10, EP-23-S1). No float comparison helper is allowed in weight tests. Expected values are written as integers or exact gram text.
- **Live events emitted / consumed:** None
- **Audit entry written:** No. Pure unit tests with no state change.
- **Data changes:** None in the product database. Adds unit test files for the weight helpers and the ceiling function.
- **UI reference:** No screen. Expected figures come from `docs/ux/mockups/14-match-rule-any-parcel.svg`.
- **Non-functional checks:** Precision: integer equality only (epic section 13); the half-step case is the G10 check. Open decision G10: 0.00065 g is 6.5 units of 0.0001 g, so the expected value is written in the unit G10 settles (for example 13 half-units); the test is finalised after G10 is answered (epic section 16 risk).
- **Depends on:** EP-40-S1, EP-02-S2, EP-14-S10, EP-23-S1
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S3: Developer can run the rewritten match and gate tests (G11)

- **Story ID:** EP-40-S3
- **Status:** Partial: AC1 to AC5 are tested, AC6 (the rewritten list reviewed with the owner) waits for the owner decision G11, 88 or 72 prototype assertions (OQ-X-40, FU-023). AC1: `domain/prototype-match.test.ts` "BATCH-2026-044 mismatch: it is 0.1380 g short, over the 0.00065 g ceiling of 13 weighings", `shared/test/match-gate.test.ts` "S2 AC4: BATCH-2026-044 is −1380/0/−1380, mismatch"; AC2: `domain/prototype-match.test.ts` "BATCH-2026-046 exact", "... last_digit: one tag 0.0001 g heavy", "... 0.0002 g heavy", "... mismatch: one tag 0.0003 g heavy" and `shared/test/match-gate.test.ts` "S3 AC2: BATCH-2026-046 (5 Bench weighings, 5 half-steps = 0.00025 g): bumps of 1 and 2 units are last_digit, 3 is mismatch"; AC3: `match-gate/stop.test.ts` "S7 AC1: the 12th tag of BATCH-2026-044 stops it ...", `match-gate/release.test.ts` "S6 AC1 ..." and `problems/stopped-guard.test.ts` "S2 AC1-AC3: saveTag on a stopped parcel ..."; AC4: `permissions/role-matrix.test.ts` "%s as %s: refused exactly when the list says so", `permissions/server-refusal.test.ts` "AC1: a staff session clearing a mismatch is refused ...", `match-gate/accept-loss.test.ts` "S11 AC4", `match-gate/send-back.test.ts` "S9 AC3", `match-gate/recheck.test.ts` "S10 AC5"; AC5: `match-gate/release.test.ts` "EP-40-S3 AC5: the owner is refused too when the parcel is stopped on a raised problem; all 12 pieces stay draft" (and the staff case "a stopped parcel that weighs up ..."); AC6: Partial. Recorded cases for the owner to review (epic section 6), each with its test: (1) BATCH-2026-044 mismatch, −0.1380 g against 0.00065 g: AC1 tests; (2) BATCH-2026-046 exact, last_digit at 0.0001 and 0.0002 g, mismatch at 0.0003 g, ceiling 0.00025 g: AC2 tests; (3) Platform scale plus 300 Bench weighings, 0.0200 g: `shared/test/scale-registry.test.ts` "AC2: one platform weighing plus 300 bench weighings give 0.0200 g"; (4) a tag save that opens a gap stops the parcel and staff cannot release or re-tag it: AC3 tests; (5) non-owners refused on clear, send-back, re-check, accept-loss, agree, apply and refuse edit, scrap, decline scrap, onboarding and scale changes: AC4 tests and S4 AC5; (6) stopped piece cannot be stocked out, stopped job cannot advance, open problem blocks release even for the owner: S4 AC1 and AC5 above; (7) edit token six digits, wrong, expired and replayed refused, a sale voids open proposals, a billed piece cannot be edited: S4 AC2, AC3; (8) scrap parks the piece with the owner, TAG-7701 moves the pool 8125800 to 8909800 units: S4 AC4; (9) the prototype's 2,430 rendered route and parameter combinations with no currency sign while pricing is off: EP-40-S10 (`components/currency-sweep.test.tsx`, 99 combinations of the 33 routes now on main). Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run the rewritten match and gate tests (G11)
- **As a:** Developer
- **I want:** the deleted prototype match assertions rewritten as unit tests on the shared `evaluateParcel` and as service tests on the release and clear rules, using the cases recorded in `.agents/tasks/jgd-redesign/review.md`
- **So that:** the exact-match gate keeps refusing gold that does not add up, as it did in the prototype (FR-40-2, FR-40-3, FR-40-4, BR-40-6)
- **Acceptance criteria (Given / When / Then):**
  1. Given the BATCH-2026-044 fixture, when it is evaluated, then the verdict is `mismatch` with a net gap of −0.1380 g (−1380 units) and a ceiling of 0.00065 g (epic acceptance criterion 1).
  2. Given the BATCH-2026-046 fixture, when it is evaluated as seeded, then the verdict is `exact`; with a 0.0001 g or 0.0002 g bump on one tag it is `last_digit` against a 5-weighing ceiling of 0.00025 g; with a 0.0003 g bump it is `mismatch` (epic acceptance criterion 2).
  3. Given a parcel where saving a tag opens a gap above the ceiling, when the save runs, then the parcel is stopped, and a staff session can neither release it nor re-tag the item.
  4. Given a mismatched parcel, when Rajesh Verma (Staff) or Lakshmi Devi (Karigar) calls clear, send-back, re-check or accept-loss, then each is refused with its `DomainError` sentence, and the same call by Sanjay Seth succeeds.
  5. Given a parcel with an open problem, when Sanjay Seth tries to release it, then it is refused even for the owner.
  6. Given the rewritten list, when it is compared with the cases in section 6 of the epic, then each case has a named test, and the list is reviewed with the owner.
- **Rules enforced on the server:** Tests run against the same shared functions and service layer the API uses; no copy of the rule lives in the test. Each `requireOwner` guard in `src/store/transitions.ts` on match and clear has a refusal test for Staff and for Karigar (FR-40-4).
- **Live events emitted / consumed:** None in unit tests. Event publication is tested in EP-40-S9.
- **Audit entry written:** No. The tests assert that the `parcel_last_digit` entry and the clearance entries are written by the services under test (EP-23-S5, EP-23-S11), but write nothing of their own.
- **Data changes:** None in the product database. Adds unit and service test files and the BATCH-2026-044 and 046 fixtures in integer units.
- **UI reference:** No screen. Reference figures from `docs/ux/mockups/04-parcel-match.svg`, `14-match-rule-any-parcel.svg` and `22-owner-clear-mismatch.svg` ("485.5000 · 485.3620 · 138").
- **Non-functional checks:** Precision: verdicts compared on integer units. Open decision G11: whether 88 or 72 prototype assertions is the authoritative list; this story covers the recorded match cases either way. Open decision Q5d: the expected outcome for the last-digit middle case; criterion 2 follows the prototype (released and logged). Open decision G10: the ceiling unit.
- **Depends on:** EP-40-S1, EP-40-S2, EP-23-S2, EP-23-S4, EP-23-S5, EP-23-S6, EP-23-S7, EP-23-S9, EP-23-S10, EP-23-S11, EP-21-S13, EP-24-S2
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S4: Developer can run the rewritten edit, scrap, stop and stock-out rule tests (G11)

- **Story ID:** EP-40-S4
- **Status:** Done: AC1 to AC6 are tested; the open point is G11 (which prototype assertion list is authoritative, OQ-X-40, FU-023), which stays with S3 AC6, and every recorded case has a named test. AC1: `stock/freeze.test.ts` "S8 AC1: TAG-8802 stopped from in stock cannot be sold, and nothing changes", `problems/stopped-guard.test.ts` "S2 AC1-AC3: acceptJob on a stopped job is refused with the stopped sentence and the row version stays" (also startJob, markJobReady and handOver on a stopped job), `match-gate/send-back.test.ts` "S9 rule (EP-19-S6): a stopped or cancelled job is refused and nothing changes"; AC2: `shared/test/edits.test.ts` "is always six digits for counters 0 to 5000", "is ok 9 minutes 59 seconds after issue", "is ok at exactly ten minutes and expired at 10 minutes 1 second"; `edits/token-checks.test.ts` "S8 AC1, S6 AC4: a token 11 minutes old is refused as expired ...", "S8 AC2: a wrong code is refused as not right ...", "S8: a used token cannot apply again"; AC3: `stock/double-sell.test.ts` "A4 (BR-22-6, EP-25-S11): a piece with an open edit proposal stays sellable and the sale voids the proposal", `edits/void-open-edits.test.ts` "S11 AC1", `stock/freeze.test.ts` "S8 AC2: TAG-7914 billed refuses a change of state or weights, for the owner too", `stock/billed-freeze.test.ts` "S10 AC4", `edits/propose-edit.test.ts` "S2 AC4: a piece in draft, with_owner, billed or scrapped is not in stock ..."; AC4: `scrap/request-scrap.test.ts` "S2 AC2, S4 AC1: Rajesh asks to scrap TAG-7701; SR-102 is pending and the piece is with the owner ...", `scrap/owner-scrap.test.ts` "S6 AC1: the owner marks SR-101 scrapped; the piece, the request and the pool agree ..." (pool 8125800 to 8909800 units, one ledger entry), `domain/prototype-match.test.ts` "Scrap arithmetic reference"; AC5: `shared/test/permissions.test.ts` "lets only the owner call each owner-only prototype operation, and every role raise a problem (EP-40-S4 AC5, AC6)", `permissions/role-matrix.test.ts`, `permissions/server-refusal.test.ts` "AC2: apply-edit and mark-scrap are refused with their sentences and change no row", `problems/clear.test.ts` "S9 AC1", `edits/apply-edit.test.ts` "S7 AC5", `edits/refuse-edit.test.ts` and `edits/owner-agree-edit.test.ts`, `scrap/owner-scrap.test.ts` "S6 AC2", `scrap/decline-scrap.test.ts` "S7 AC4"; AC6: the same `shared/test/permissions.test.ts` test, `problems/raise-parcel.test.ts` "S3 AC1, S1 AC1", `problems/raise-piece.test.ts` "S4 AC1, AC2", `problems/raise-job.test.ts` "S1 AC1, S5 AC1". Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run the rewritten edit, scrap, stop and stock-out rule tests (G11)
- **As a:** Developer
- **I want:** the remaining recorded prototype assertions rewritten as unit and service tests: problems and stops, edit tokens, scrap, stock-out, owner-only onboarding and scale changes
- **So that:** every owner signature and every stop rule from the prototype is checked again by machine (FR-40-2, FR-40-4, BR-40-6, BR-40-7)
- **Acceptance criteria (Given / When / Then):**
  1. Given a stopped piece, when a stock-out is tried, then it is refused; given a stopped job, when it is advanced, then it is refused (EP-24-S2).
  2. Given an edit token, when it is generated, then it has six digits; given a wrong, an expired (older than 10 minutes) or an already used token, when apply edit is called, then each is refused and the piece is unchanged.
  3. Given TAG-8841 with an open edit proposal, when it is sold, then the proposal is voided; given a billed piece, when an edit is proposed or applied, then it is refused.
  4. Given a scrap request on TAG-7701 Temple Haram (78.4000 g), when it is created, then the piece is at `with_owner`; when Sanjay Seth marks it scrapped, then the pool moves from 812.5800 g to 890.9800 g, compared as 8125800 to 8909800 units.
  5. Given Rajesh Verma (Staff) and Lakshmi Devi (Karigar), when each calls clear problem, agree edit, apply edit, refuse edit, scrap, decline scrap, onboard staff, onboard karigar or change a scale, then each call is refused, and Rajesh's call to send-back, accept-loss, apply edit or scrap gives the server's refusal (epic acceptance criterion 4).
  6. Given Rajesh Verma or Lakshmi Devi, when either raises a problem on a parcel they may see, then it is accepted and the target is stopped.
- **Rules enforced on the server:** Tests exercise the service layer that the API calls, so the refusals tested are the server's. Every `requireOwner` transition in `src/store/transitions.ts` has a Staff and a Karigar refusal test (FR-40-4). Token tests use the hashed store from EP-25-S6 and a fixed test clock (EP-03-S3).
- **Live events emitted / consumed:** None in these tests. Event publication is tested in EP-40-S9.
- **Audit entry written:** No. The tests assert that the services write their own entries; they write none.
- **Data changes:** None in the product database. Adds unit and service test files and fixtures for TAG-8841, TAG-7701 and the pool opening balance 812.5800 g.
- **UI reference:** No screen. Reference figures from `docs/ux/mockups/05-edit-propose-apply.svg` and `06-stock-out.svg`.
- **Non-functional checks:** Precision: pool and piece weights compared as integers. Time: token expiry tested with a fixed clock at 9 minutes 59 seconds (accepted) and 10 minutes 1 second (refused). Security: token values in test output are not printed. Open decision G11: the authoritative assertion list.
- **Depends on:** EP-40-S1, EP-40-S2, EP-24-S2, EP-24-S3, EP-24-S9, EP-25-S6, EP-25-S7, EP-25-S8, EP-25-S10, EP-25-S11, EP-26-S2, EP-26-S10, EP-27-S2, EP-27-S4, EP-27-S6, EP-27-S7, EP-14-S4, EP-05-S2, EP-03-S3
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S5: Developer can run API tests against a fresh seeded database

- **Story ID:** EP-40-S5
- **Status:** Done: AC1: `test/db/global-setup.ts` wipes and migrates the `_test` database (`db/test-db-guard.test.ts` refuses any other name, `db/migrator.test.ts`, `db/seed.test.ts` "loads the parcels, karigars, staff and scales of the prototype"); AC2: `stock/stock-out.test.ts` (success "S2 AC1", validation "S7 AC2, AC3", rule "S2 AC3", permission "refuses a karigar with forbidden") through the row `stockOut` of `manifest/operation-coverage.test.ts`; AC3: `manifest/operation-coverage.test.ts` "lists every operation of the production and sign-in contracts, and nothing else" and `manifest/validation-matrix.test.ts`; AC4: `security/dev-routes-production.test.ts` (GET /dev/mailbox, /dev/mailbox.json and POST /api/dev/live/emit, /api/dev/stock/transition answer not found in production; the mailbox answers 200 in development), `db/dev-session.test.ts` "is refused when APP_ENV=%s", `live/dev-emit.test.ts` "answers not_found: the stub does not exist in production", `config.test.ts` "S4 AC2: refuses ACCOUNT_EMAIL_MODE=stub in production"; AC5: `pipeline/api-errors.test.ts` "turns a DomainError into rule_refused with its sentence, exactly {code, message}", `pipeline/errors.test.ts` "S4 AC2: every rule refusal has the same status, exactly {code, message}, nothing internal"; AC6: `auth/lockout.test.ts` "AC1, AC2, AC3: the 5th wrong password locks for 15 minutes ..." and "AC5: unlockAccount clears the lock at once ..."; AC7: `auth/activation.test.ts` "AC1", "AC2", "AC3" and `auth/password-reset.test.ts` "AC3: a 50 min old link ...", "AC4: a 61 min old link, or a used one ..."; AC8: `permissions/shop-scoping.test.ts` "%s shows nothing of shop B, with and without a forged shopId", `db/cross-shop.test.ts`, `db/schema.test.ts` "gives every business table a not-null shop_id with a foreign key to shops". Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run API tests against a fresh seeded database
- **As a:** Developer
- **I want:** an API test suite that creates a fresh test database, runs every migration, loads the fixture seed, signs fixture users in through a test-only session operation, calls each API operation and drops the database afterwards
- **So that:** each operation is checked for success, a validation failure, each rule refusal and the refused roles, through the real API and database (FR-40-5, BR-40-1, BR-40-9)
- **Acceptance criteria (Given / When / Then):**
  1. Given a CI run, when the API suite starts, then Create Test database makes a new database, applies all migrations from EP-02-S1 and loads the fixture seed, and Delete Test database drops it when the suite ends, pass or fail.
  2. Given the stock-out operation, when the suite runs, then it has a success test, a validation test (missing invoice number refused with the standard validation error), a rule test ("TAG-8841 is already taken." on a sold piece) and a permission test (Lakshmi Devi refused).
  3. Given each operation in the shared contract (EP-03-S1), when the suite's coverage report runs, then any operation without a success, validation, rule and permission test is listed and the run fails (epic acceptance criterion 6).
  4. Given a production configuration, when the API starts, then Create Test session is not registered and a call to it returns not found; a configuration test fails the deploy if it is enabled (epic section 16 risk).
  5. Given a rule refusal, when the response is read, then it has the code and the `DomainError` sentence in the format of EP-03-S4.
  6. Given a fixed test clock, when the suite signs in Deepak Rao with 5 wrong passwords, then the 6th try with the right password is refused, it is accepted 15 minutes 1 second later, and an owner unlock lets him in at once (EP-04-S8, EP-05-S11).
  7. Given a fixed test clock, when an activation link is used at 23 hours 59 minutes it is accepted, a second use is refused, and a fresh link opened at 24 hours 1 minute is refused; a reset link is accepted at 59 minutes and refused at 61 minutes (EP-04-S7, EP-04-S10).
  8. Given the fixture seed holds a second shop with its own user, piece TAG-8841 and customer, when every list and read operation is called by a user of the first shop, with and without a forged shop ID in the request, then no record of the second shop is returned or changed, and a schema check confirms every business table has a not-null shop ID (D7, EP-02-S3).
- **Rules enforced on the server:** Create and Delete Test database are CI only and refuse any connection string that names the production database. Create Test session exists only when the environment is `test`, and is refused in staging and production. Sign-in tests use the real password, lockout and link operations, not the test session. The suite uses the real API, contract validation and transactions (EP-03-S2, EP-03-S6).
- **Live events emitted / consumed:** None asserted here. Live-event tests are EP-40-S9.
- **Audit entry written:** No by the suite. Audit writes by the operations under test go to the throwaway database and are asserted for each state change.
- **Data changes:** None in the product database. Creates and drops a throwaway test database per run. Adds the Create Test database, Delete Test database and Create Test session operations to test configuration only.
- **UI reference:** No screen
- **Non-functional checks:** Security: the test sign-in path exists only in test environments and is checked to be absent in production (epic section 13). Personal data: fixtures hold made-up customers only; no production data is copied. Performance: the API suite stays within the agreed per-push time. D1 is decided (Option C): the server-side rules live in the Node API, so the suite runs them by calling the API against the throwaway PostgreSQL database; no platform emulator is needed.
- **Depends on:** EP-40-S1, EP-02-S1, EP-02-S13, EP-03-S1, EP-03-S2, EP-03-S4, EP-03-S5, EP-03-S6, EP-04-S5, EP-01-S6, EP-02-S3, EP-04-S7, EP-04-S8, EP-04-S10, EP-05-S11
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S6: Developer can run permission tests generated from the permission matrix

- **Story ID:** EP-40-S6
- **Status:** Done: AC1: `permissions/role-matrix.test.ts` "%s as %s: refused exactly when the list says so" (every operation by owner, staff and karigar); AC2: `permissions/server-refusal.test.ts` "AC4: an operation with no list entry is refused for %s" (owner included) and `shared/test/permissions.test.ts` "refuses an operation without a rule for every role (deny by default)"; AC3: `permissions/server-refusal.test.ts` "AC2: apply-edit and mark-scrap are refused with their sentences and change no row" and `shared/test/permissions.test.ts` "lets only the owner call each owner-only prototype operation ..."; AC4: `permissions/karigar-scope.test.ts` "AC1: another karigar's job answers not_found and shows none of its fields", "AC2: the job list holds only her own jobs, by code, page by page"; AC5: `permissions/deactivated-session.test.ts` "%s with the deactivated user's session answers unauthenticated" (every contract operation) and `auth/revoke-sessions.test.ts` "AC1, AC2"; AC6: `shared/test/permissions.test.ts` "AC5: every contract operation has a rule", `manifest/operation-coverage.test.ts` and `npm run typecheck`. Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run permission tests generated from the permission matrix
- **As a:** Developer
- **I want:** a permission test suite generated from the permission list in the shared package (EP-05-S1), which calls every operation as Owner, Staff and Karigar and checks the result against the matrix, plus a test that an operation missing from the matrix is denied
- **So that:** a new operation or a changed role cannot open a gap that nobody noticed (FR-40-4, FR-40-6, BR-40-9)
- **Acceptance criteria (Given / When / Then):**
  1. Given the permission list, when the suite runs, then for every operation and each of the three roles there is one test, and it passes only if an allowed role is not refused for permission and a disallowed role gets the permission refusal.
  2. Given a test-only operation registered in the API but absent from the matrix, when Sanjay Seth (Owner) calls it, then it is denied by default (FR-40-6).
  3. Given Rajesh Verma (Staff), when he calls send-back, accept-loss, apply edit or mark scrapped, then each is refused (epic acceptance criterion 4).
  4. Given Lakshmi Devi (Karigar), when she reads a job of KG-02 Mahesh Soni, then it is refused or returns nothing, and her own KG-01 job is returned (EP-05-S3).
  5. Given a deactivated user's session, when it calls any operation, then it is refused.
  6. Given an operation added to the contract without a matrix row, when the suite runs, then it fails and names the operation.
- **Rules enforced on the server:** The matrix in the shared package is the single source for both the server check (EP-05-S2) and the generated tests. Deny by default for any operation not listed. Karigar reads are scoped to their own jobs (EP-05-S3, EP-20-S1).
- **Live events emitted / consumed:** None
- **Audit entry written:** No by the suite. Refused calls change no state.
- **Data changes:** None in the product database. Adds the generated permission test file, run against the throwaway database from EP-40-S5.
- **UI reference:** No screen. Reference: `docs/ux/mockups/11-roles-and-permissions.svg` ("Release a parcel whose weights disagree" and "Apply their own edit, or scrap a piece" under Staff CANNOT).
- **Non-functional checks:** Security: every permission is checked on the server (BR-40-9); the suite also covers owner-only settings (EP-39-S11). Performance: the generated tests share one database and one session per role to stay within the per-push time.
- **Depends on:** EP-40-S5, EP-05-S1, EP-05-S2, EP-05-S3, EP-05-S7, EP-20-S1, EP-39-S11
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S7: Developer can run concurrency tests for double-sell and double-routing

- **Story ID:** EP-40-S7
- **Status:** Done: AC1, AC2: `stock/double-sell.test.ts` "S6 AC1, AC2: Rajesh and Deepak sell TAG-8841 at once ..." and `stock/stock-out-concurrency.test.ts` "S3 AC1", "S3 AC4: of 20 parallel sales of one piece, 1 succeeds and 19 get \"already taken\""; AC3: `leads/link-line-concurrency.test.ts` "S4: two staff link different pieces to one line at once: one wins, the other is \"That line has already been routed.\"" and `karigar-jobs/create-order-copy-lead.test.ts` "S5 AC4: a link and a send racing for one line: one wins, the loser leaves no order copy, job or pool entry" (EP-30 is merged); AC4: `match-gate/accept-loss.test.ts` "EP-40-S7 AC4 concurrency: the owner on two sessions accepts the loss of a stopped parcel at one version ..." (one success, the loser a conflict or the not-stopped refusal, one loss_accepted entry; a shop has one live owner, so the two callers are two sessions of that owner) and `match-gate/recheck.test.ts` "S10 concurrency"; AC5: `raceRuns()` in `support/concurrency.ts` reads RACE_RUNS (default 1, so per-push CI is unchanged) and loops the core races on fresh fixtures; the 50-run job is the Races workflow (FEAT-004), checked here with RACE_RUNS=5 and 30. Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run concurrency tests for double-sell and double-routing
- **As a:** Developer
- **I want:** concurrency tests against the real database engine that send two or more stock-outs of one piece, two lead-line routings of one line, and two owner clearances of one parcel at the same moment from different sessions
- **So that:** two staff can never sell the same piece or route the same line, and a parcel is cleared once (FR-40-7, FR-40-8, BR-40-3)
- **Acceptance criteria (Given / When / Then):**
  1. Given Rajesh Verma and Deepak Rao each signed in, when both stock out TAG-8841 at the same moment, then exactly one succeeds and the other gets "TAG-8841 is already taken." (epic acceptance criterion 3).
  2. Given 20 parallel stock-outs of TAG-8841 from different sessions, when they finish, then 1 succeeded, 19 got the "already taken" refusal, and one stock-out record exists.
  3. Given one lead line, when two staff route it at the same moment (one to stock, one to make), then exactly one succeeds and the other gets "That line has already been routed.", and no order copy is created for the refused one.
  4. Given BATCH-2026-044 stopped on a mismatch, when two owner sessions send accept-loss at the same moment, then one commits and the other is refused as a conflict, and one audit entry exists.
  5. Given the test is run 50 times in a row in CI, when the results are read, then every run gives the same outcome, so the test is not flaky.
- **Rules enforced on the server:** Tests run against the real database engine with real transactions, never a mock (epic section 13). Calls are released together from a barrier so they overlap. The locking under test is the server's (EP-26-S2, EP-22-S6, EP-30-S4, EP-30-S5, EP-02-S14).
- **Live events emitted / consumed:** None asserted here. "Piece billed by one staff member" delivery is asserted in EP-40-S9.
- **Audit entry written:** No by the suite. The test asserts exactly one stock-out audit entry and one clearance entry.
- **Data changes:** None in the product database. Uses the throwaway database from EP-40-S5.
- **UI reference:** No screen. Reference: `docs/ux/mockups/06-stock-out.svg`, route `stock-out`.
- **Non-functional checks:** Concurrency: real engine, real transactions, repeated runs (epic section 13, section 16 risk). Precision: the pure gold leaving, 41.5900 g, is counted once in the day's total.
- **Depends on:** EP-40-S5, EP-22-S6, EP-26-S2, EP-26-S3, EP-30-S4, EP-30-S5, EP-23-S11, EP-02-S14
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S8: Developer can run a concurrency test for two staff tagging one parcel

- **Story ID:** EP-40-S8
- **Status:** Done: AC1: `parcels/tag-rules.test.ts` "S5 concurrency: same tag number, saved twice at once on one parcel or on two, gives one success and the tag sentence" and "S5 AC4: with 3 of 4 Kundan Choker tagged, two saves at once give one success and one count refusal"; AC2: `parcels/tag-rules.test.ts` "EP-40-S8 AC2: Rajesh and Deepak save two different tags on one parcel at once; both answer 200, the count rises by 2, two tag_saved entries" (tags from reserveTagNumber, TAG-MMYY-NNNN); AC3: `match-gate/concurrency.test.ts` "S12 AC1, AC2: a release and a save of TAG-9105 that opens a mismatch at once ..."; AC4: `match-gate/concurrency.test.ts` "S12 AC5: 50 tag saves and one release fired at random ..." and the AC2 test above on the `raceRuns()` loop; the 50-run job is the Races workflow (FEAT-004). Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run a concurrency test for two staff tagging one parcel
- **As a:** Developer
- **I want:** a concurrency test where two staff sessions save the same tag on a shared parcel at the same moment, and another where a tag save races a release
- **So that:** a shared parcel never gets a duplicate piece and a late tag save cannot slip past the match gate (FR-40-9, BR-40-6)
- **Acceptance criteria (Given / When / Then):**
  1. Given a parcel shared by Rajesh Verma and Deepak Rao, when both save item 7 at the same moment, then one piece exists for item 7, and the second save is refused as a conflict or treated as the same save, never a second piece.
  2. Given both staff save different items at the same moment, when the saves finish, then both pieces exist and the tagged count goes up by 2.
  3. Given a parcel at an exact match, when a release and a tag save that opens a gap arrive at the same moment, then either the release commits first and the save is refused because the parcel is released, or the save commits first and the release is refused on the new `mismatch` verdict (EP-23-S12).
  4. Given the same test run 50 times in CI, when the results are read, then no run creates a duplicate piece.
- **Rules enforced on the server:** Tagging rules and the parcel lock are the server's (EP-21-S5, EP-23-S12). Tests run on the real engine with real transactions.
- **Live events emitted / consumed:** None asserted here. "Tag saved on a shared parcel" is asserted in EP-40-S9.
- **Audit entry written:** No by the suite. The test asserts one tag audit entry per created piece.
- **Data changes:** None in the product database. Uses the throwaway database from EP-40-S5 with a shared parcel fixture.
- **UI reference:** No screen. Flow under test: route `parcel-tag`, `docs/ux/mockups/04-parcel-match.svg`.
- **Non-functional checks:** Concurrency: real engine and real transactions (epic section 13). Precision: the tagged total equals the sum of saved pieces in integer units.
- **Depends on:** EP-40-S5, EP-40-S7, EP-21-S5, EP-21-S6, EP-23-S12, EP-03-S8
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S9: Developer can run live-event delivery and audience tests

- **Story ID:** EP-40-S9
- **Status:** Partial: AC1 to AC5 are tested; AC6 and the Proposed G26 events stay open. AC1: `live/event-coverage.test.ts` "lists every event of the catalogue, and nothing else" and "cites, for each event, a file that exists and names the event by its topic or its envelope name" (one row per `LIVE_CATALOGUE` key, 18 today, each naming the test that triggers the event through its operation and the test of its audience; it fails when an event has no row), with the operation tests `stock/stock-out-live.test.ts`, `match-gate/stop.test.ts`, `edits/live-edits.test.ts`, `leads/lead-live.test.ts`, `karigar-jobs/job-live.test.ts`, `karigar-portal/karigar-live.test.ts` "S6 AC2: the hand-over reaches the staff stream ...", `parcels/live-tagging.test.ts`, `pool/pool-live.test.ts`, `live/user-list-changed.test.ts`, `notifications/notification-list.test.ts` "a new notice and a read reach both of Rajesh's streams ...", `live/settings-changed.test.ts`, `match-gate/release.test.ts`, `scrap/scrap-live.test.ts` and `problems/clear-live.test.ts` "EP-40-S9 AC1: a raise on TAG-8805 reaches staff and the owner ... and never the karigar", and `live/catalogue-delivery.test.ts` S11 AC2 for all audiences; AC2: `live/outbox-publish.test.ts` "S1 AC1: one event after the commit, none before", "S1 AC2: forced failure after the insert leaves no row and no event", "S1 AC3: rule refusal, forbidden and version conflict publish nothing" and `live/publish-boundary.test.ts` "S1 AC5: no service function publishes directly"; AC3: `live/karigar-events.test.ts` "S6 AC1: Lakshmi receives nothing when Mahesh Soni's job changes status", "S6 AC2: her own job changing status reaches her phone within about 1 second" and `karigar-jobs/job-live.test.ts` "AC2: Vijay Kumar receives no event for Lakshmi's job" (the real operation); AC4: `edits/live-edits.test.ts` "EP-40-S9 AC4: no connection, staff, owner or karigar, received a token value in any event" and `edits/edit-audit.test.ts` "S14 AC1, AC2, AC5: propose, agree, wrong try, apply and refuse leave no token anywhere" (the outbox rows hold none); AC5: `live/reconnect-replay.test.ts` "S7 AC1: after a drop while 4 events are published to his channels he receives all 4 in order and no others" and "S7 AC3". AC6 is Partial: the staging half (about 1 second between two browsers on staging) needs the staging deploy (FU-EP40-01, FU-021). The Proposed G26 events (OQ-X-57, FU-025) have no delivery test until they join the catalogue; the coverage test then fails until each has a row. Paths: every folder is packages/api/test.
- **Title:** Developer can run live-event delivery and audience tests
- **As a:** Developer
- **I want:** tests that open live connections as Owner, Staff and Karigar, trigger each catalogue event's operation, and check the event arrives only after the commit and only to the allowed audience
- **So that:** every screen that relies on a live update gets it, and nobody sees an event they may not see (FR-40-10, BR-40-9)
- **Acceptance criteria (Given / When / Then):**
  1. Given the 10 catalogue events ("Piece billed by one staff member", "Parcel stopped (mismatch or raised problem)", "Edit proposed / token sent", "Edit applied", "Lead arrived / passed its SLA", "Karigar job status changed", "Parcel handed over by karigar", "Tag saved on a shared parcel", "Metal pool changed", "User deactivated or role changed"), when the suite runs, then each has a test that triggers it and checks its receivers.
  2. Given an operation that fails and rolls back, when the test listens, then no event is received for it (EP-07-S1).
  3. Given Lakshmi Devi (KG-01) and Mahesh Soni (KG-02) connected, when Mahesh's job status changes, then Mahesh receives "Karigar job status changed" and Lakshmi receives nothing.
  4. Given a staff connection, when an edit token is sent to the owner, then the staff connection receives no token value and the owner's event holds none either.
  5. Given a connection that drops and reconnects with its last sequence number, when events were published in between, then it receives them in order with no gap (EP-07-S7).
  6. Given an event on staging, when the end-to-end run measures it, then it reaches the other browser within about 1 second.
- **Rules enforced on the server:** Events are published only after commit (EP-07-S1) and filtered by the receiver's permissions (EP-07-S5, EP-07-S6). Proposed events in gap G26 get tests only once accepted into the catalogue.
- **Live events emitted / consumed:** consumed: all 10 catalogue events, in tests only. emitted: none in production.
- **Audit entry written:** No by the suite.
- **Data changes:** None in the product database. Uses the throwaway database from EP-40-S5 and a test live connection client.
- **UI reference:** No screen
- **Non-functional checks:** Performance: live events within about 1 second (PRODUCTION-SCOPE §5), measured on staging (EP-37-S7). Security: karigar receives only events for their own jobs. Open question G26: which proposed events get tests.
- **Depends on:** EP-40-S5, EP-07-S1, EP-07-S2, EP-07-S5, EP-07-S6, EP-07-S7, EP-07-S11, EP-07-S12, EP-37-S7
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S10: Developer can run a test that no currency shows while pricing is off

- **Story ID:** EP-40-S10
- **Status:** Done: AC1: `components/currency-sweep.test.tsx` "AC1, AC4: every route in CLIENT_ROUTE_IDS renders for the owner, staff and a karigar without a currency" (33 routes x 3 identities = 99 combinations, listed with `console.info`, settings cache seeded with `pricingEnabled: false` as Read Settings answers) and the source guard "no other file holds the rupee sign or a currency formatter" (only `components/ui/ValueSlot.tsx` may); AC2: the same file's "AC2 control: a raw rupee figure on stock-out fails with the route and the identity named" and "control: findCurrency catches the rupee sign, Rs, INR and a lakh-grouped figure ..." (checker in `test-support/currency.ts`), and "control: ValueSlot prints a rupee figure with pricing on, and nothing with it off"; AC3: `components/stock/stock-out-screen.test.tsx` "S4 AC1, S5 AC1, AC2, AC3: two pieces show their rows, 54.1900 g pure gold, the footer and no amount" (no rupee sign, INR or Value) and the sale-opened test "opening a sale shows its time, seller, who recorded it, reference, invoice and each piece, with no amount"; AC4: the sweep reads `CLIENT_ROUTE_IDS` from `@goldsmith/shared`, so a new route joins without editing it. The 2,430 combinations of the prototype are 99 here: there are no per-route sample variants beyond one parameter set. Paths: every folder is packages/web/src.
- **Title:** Developer can run a test that no currency shows while pricing is off
- **As a:** Developer
- **I want:** a rendering test that opens every route with each fixture identity and sample parameters, with the pricing flag off, and fails if any rendered screen contains a currency sign or rupee figure
- **So that:** no rupee figure reaches a screen before pricing exists, as the prototype checked across 2,430 combinations (FR-40-12, BR-40-8)
- **Acceptance criteria (Given / When / Then):**
  1. Given the pricing flag off, when every route is rendered for Owner, Staff and Karigar with the sample parameters, then no rendered text contains "₹", "Rs", "INR" or a figure formatted as rupees, and the test lists the combinations checked.
  2. Given a developer adds a raw rupee figure outside `ValueSlot` on route `stock-out`, when the test runs, then it fails and names the route and the identity.
  3. Given `docs/ux/mockups/06-stock-out.svg` shows "total value fills here later", when `stock-out` renders with pricing off, then the value slot is empty or shows that placeholder text.
  4. Given a new route is added, when the test runs, then it is included without editing the test, because routes are read from the route list.
- **Rules enforced on the server:** The pricing flag is owner-only on the server (EP-13-S9). The rendering test uses the flag as the server returns it, not a client toggle.
- **Live events emitted / consumed:** None
- **Audit entry written:** No. Rendering tests change no state.
- **Data changes:** None in the product database. Adds the rendering test and the sample-parameter list per route.
- **UI reference:** All routes. Reference: `docs/ux/mockups/06-stock-out.svg`, route `stock-out` ("No prices here").
- **Non-functional checks:** Performance: run on deploy if too slow for every push. Pricing on is not tested here; price logic tests wait for EP-42 (epic section 5). Open question: which test tooling is used for the web app and the karigar web app.
- **Depends on:** EP-40-S1, EP-08-S13, EP-08-S19, EP-13-S9
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S11: Developer can run a test that passwords, links and edit tokens never reach logs or audit

- **Story ID:** EP-40-S11
- **Status:** Done: AC1: `security/no-secrets-in-logs.test.ts` "S11 AC1: nothing the server logged or wrote to the console holds a password, link token or code" (sign-in wrong then right, activation, reset); AC2: `edits/edit-audit.test.ts` "S14 AC1, AC2, AC5: propose, agree, wrong try, apply and refuse leave no token anywhere" and `security/token-references.test.ts` "AC1, AC4: the owner reads the edit entry with its token reference, never the code"; AC3: `security/no-secrets-in-logs.test.ts` flow "applyEdit refused for its shape with the six digits in the body" (a wrong-typed version, then a seven-digit token, both 400) read by "S11 AC3: no structured log line holds a password, link token or code" and "S11 AC2: no HTTP answer echoes a password or a link token", plus `shared/test/log-redaction.test.ts`; AC4: `security/no-secrets-in-logs.test.ts` "S11 AC4, AC5: the outbox, pending jobs, job run errors, notifications and WhatsApp messages hold no password, link token or code"; AC5: `security/no-secrets-in-logs.test.ts` "control: the console spy and the scan would catch a leaked password" and the failure message names the flow. Paths: `shared/test/` is packages/shared/test; every other folder is packages/api/test.
- **Title:** Developer can run a test that passwords, links and edit tokens never reach logs or audit
- **As a:** Developer
- **I want:** a security test that runs an activation, a password sign-in with one wrong password first, a password reset, an edit token request and an edit apply, captures the passwords used, the links from the account-email stub and the issued codes, and searches audit entries, application logs, error reports and stored messages for them
- **So that:** no log line or audit entry ever holds a usable password, link or code (FR-40-13, BR-40-7)
- **Acceptance criteria (Given / When / Then):**
  1. Given Rajesh Verma activates his account, signs in with one wrong password first and then the right one, and later resets his password, when the audit log and captured log lines are searched for both passwords and both links, then none is found.
  2. Given Sanjay Seth agrees to proposal ED-102 and applies it with the token, when the audit entries for the flow are read, then they hold a token reference and not the six digits.
  3. Given an apply edit call that fails validation with the token in the request body, when the error report and log line are read, then the token is redacted (EP-37-S2).
  4. Given the stored WhatsApp message for the token, when it is read from the message store, then it holds no code (EP-12-S11).
  5. Given a developer adds a log line that prints a password, a link or the edit token, when the test runs, then it fails and names the flow.
- **Rules enforced on the server:** Passwords are stored as salted hashes, links and tokens hashed (EP-04-S2, EP-04-S7, EP-25-S6). Audit entries carry a token reference only (EP-06-S4). Log redaction is on in every environment (EP-37-S2). The test reads links only from the account-email stub (EP-04-S4) and codes only from the test WhatsApp stub.
- **Live events emitted / consumed:** None asserted here.
- **Audit entry written:** No by the suite. The test asserts that the flow's entries hold actor, time, entity, action and token reference only.
- **Data changes:** None in the product database. Uses the throwaway database from EP-40-S5 and captures log output for the run.
- **UI reference:** No screen. Flow under test: route `edit-apply`, `docs/ux/mockups/05-edit-propose-apply.svg`.
- **Non-functional checks:** Security: passwords, links and edit tokens never logged in plain text (BR-40-7, PRODUCTION-SCOPE §5). Cross-reference: EP-39-S10 adds the audit write check; this story is the full-flow test across logs, errors and messages. D4 is decided: phone and password sign-in with email links; there is no sign-in OTP to test.
- **Depends on:** EP-40-S5, EP-04-S2, EP-04-S4, EP-04-S7, EP-04-S10, EP-04-S14, EP-06-S4, EP-25-S6, EP-25-S14, EP-37-S2, EP-37-S3, EP-12-S11, EP-39-S10
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S12: Developer can run end-to-end tests of the main flows on staging

- **Story ID:** EP-40-S12
- **Status:** Partial: the local half is built and passes; the staging half waits for staging (D1a, EP-01-S12, FU-EP40-01). `LANE=a npm run e2e:local` (`scripts/e2e-local.mjs`, refuses without LANE or unless APP_ENV is development) resets the lane's development database, seeds it, starts the lane's api and web dev servers, runs the Playwright suite in `packages/web/e2e` headless in the installed Google Chrome, and stops both servers and confirms the lane ports are closed (about 31 s in all, 13 tests, 11 run). AC1 runs locally for: activate from the emailed link and sign in (`01-activate-and-sign-in`), `order-copy` with gold issued (`02-order-copy`), `k-jobs` accept and hand over (`03-karigar-job`), `parcel-arrival`, `parcel-tag` by two staff, `parcel-qc` and `parcel-match` exact (`04-parcel-tag-and-match`), `parcel-clear` on BATCH-2026-044 (`05-mismatch-clear`), stop the line and the owner's clear on the parcel screen (`06-stop-the-line`), `edit-propose` and the owner's "Send the code" (`07-edit-with-token`), `stock-out` and "already taken" (`08-stock-out`), `scrap-decision` (`09-scrap-to-pool`), `lead-create` and `lead-convert` (`10-lead-to-conversion`). Two flows cannot finish and are `test.fixme`: clear on `decisions` (FU-EP40-03, `decisions` is a prototype screen until EP-32) and apply an edit with the token (FU-EP40-02, the code goes to WhatsApp only). AC2: Deepak Rao's `parcel-tag` showed Rajesh Verma's saved tag after 823 to 839 ms (the spec asserts under 1.5 s and prints the time). AC3: `09-scrap-to-pool` TAG-7701 raises the pool shown by exactly 784000 units (78.4000 g), read from the metal pool screen before and after. AC4: `11-load-times` today, decisions (prototype screen), stock, parcels and leads each showed their content 107 to 160 ms after the page request (Navigation Timing load event 61 to 93 ms) on a warmed Vite dev server, limit 2 s. AC5: Playwright names the spec and step and keeps a screenshot in `test-results/e2e`; the runner resets the lane database before each run. The run found a real bug, fixed in its own commit: the match screen kept a stale verdict after the pieces were checked, so release stayed disabled (`parcel-queries.ts` `PARCEL_READS`). `scripts/check-focused-tests.mjs` now also scans `*.e2e.ts`; `test.fixme` is not flagged. The suite can also be started by hand in CI (`.github/workflows/e2e.yml`, not a required check, no schedule). Open follow-ups: FU-EP40-01 (staging half of AC2 and AC4 and the staging run), FU-EP40-02 and FU-EP40-03 (the two `test.fixme` flows), all in `docs/followups.md`.
- **Title:** Developer can run end-to-end tests of the main flows on staging
- **As a:** Developer
- **I want:** end-to-end tests that drive the web app and the karigar portal in real browsers on staging through each main flow in FR-40-11
- **So that:** the whole chain from lead to stock-out works together after every deploy, not only each part alone (FR-40-11, BR-40-1)
- **Acceptance criteria (Given / When / Then):**
  1. Given staging, when the suite runs, then it covers: activate an account from the emailed link and sign in with phone and password; issue gold and create a job on `order-copy`; karigar accepts and hands over on `k-jobs`; parcel arrives on `parcel-arrival`, is tagged by two staff on `parcel-tag`, passes `parcel-qc` and matches exactly on `parcel-match`; a mismatched parcel is cleared by the owner on `parcel-clear`; stop the line and clear on `decisions`; edit with token on `edit-propose` and `edit-apply`; stock-out on `stock-out`; scrap to pool on `scrap-decision`; lead to conversion on `lead-create` and `lead-convert` (epic acceptance criterion 6).
  2. Given the tagging flow, when Rajesh Verma saves a tag in one browser, then Deepak Rao's open `parcel-tag` in a second browser shows it within about 1 second.
  3. Given the scrap flow on TAG-7701 (78.4000 g), when Sanjay Seth marks it scrapped, then the pool shown goes up by 78.4000 g.
  4. Given each key screen (`today`, `decisions`, `stock`, `parcels`, `leads`), when it is opened, then it loads in under 2 seconds.
  5. Given a flow fails, when the run ends, then the result names the flow and step and keeps a screenshot, and staging data is reset for the next run.
- **Rules enforced on the server:** End-to-end tests use real sign-in on staging with phone and password, and read the activation link from the account-email stub mailbox (EP-04-S4); the test session path is not used on staging. Staging data is a fixture seed with made-up customers, never production data.
- **Live events emitted / consumed:** consumed: "Tag saved on a shared parcel", "Karigar job status changed", "Parcel handed over by karigar", "Parcel stopped (mismatch or raised problem)", "Edit applied", "Piece billed by one staff member" and "Metal pool changed", observed in the browsers under test.
- **Audit entry written:** No by the suite. Flows write their normal entries in staging.
- **Data changes:** None in the product database. Resets the staging database to the fixture seed before each run (EP-02-S13).
- **UI reference:** Routes `today`, `decisions`, `leads`, `lead-create`, `lead-convert`, `order-copy`, `k-jobs`, `parcels`, `parcel-arrival`, `parcel-tag`, `parcel-qc`, `parcel-match`, `parcel-clear`, `stock`, `edit-propose`, `edit-apply`, `stock-out`, `scrap-decision`. Acceptance references: `04-parcel-match.svg`, `05-edit-propose-apply.svg`, `06-stock-out.svg`, `22-owner-clear-mismatch.svg`.
- **Non-functional checks:** Performance: screen load under 2 seconds and live events within about 1 second (epic section 13). Personal data: made-up customers only. Availability: tests limited to the main flows to stay stable (epic section 16 risk). Open question: which flows are required before launch and which can follow. Open question: which tooling drives the web app and the karigar web app. D4 is decided: the first flow uses phone and password after activation.
- **Depends on:** EP-40-S5, EP-01-S12, EP-02-S13, EP-04-S4, EP-04-S5, EP-08-S9, EP-19-S2, EP-20-S4, EP-20-S6, EP-21-S2, EP-21-S6, EP-21-S8, EP-23-S4, EP-23-S11, EP-24-S3, EP-24-S9, EP-25-S2, EP-25-S7, EP-26-S7, EP-27-S6, EP-28-S2, EP-30-S6, EP-37-S8
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## EP-40-S13: System can block a merge or deploy when any test fails

- **Story ID:** EP-40-S13
- **Status:** Partial: AC1, AC2 and AC5 are built; AC3 and AC4 need the deploy job (EP-01-S12, D1a, FU-022). AC1, AC2: `.github/workflows/ci.yml` has the five jobs `Lint`, `Typecheck`, `Test`, `Build` and `Secret scan`, which are the required checks of the ruleset "Protect main" (`docs/setup/branch-protection.md`); the ruleset's up-to-date setting differs from the document (FU-EP40-04, for the repository administrator). AC5: the CI step `Test run record` (`scripts/test-run-record.mjs`, `scripts/check-focused-tests.mjs` in `Lint`) shows commit, suite, passed, failed, skipped and duration for each suite. The rule that a skipped required suite counts as failed: `test/db/global-setup.ts` stops the run when `CI` is set and `TEST_DATABASE_URL` or `STORAGE_ENDPOINT` is missing (`db/required-in-ci.test.ts`). Two workflows were added and are not required checks: `.github/workflows/races.yml` (`Races`: nightly and by hand, `RACE_RUNS=50` on the race tests of S7 and S8) and `.github/workflows/e2e.yml` (`E2E`: by hand, runs `npm run e2e:local`). AC3 (block promotion to production when the end-to-end run fails) is not built: `E2E` is a manual run, not a gate. AC4 (a release only from a green commit, with the Create Test session configuration test as a deploy check): the tests exist (`db/dev-session.test.ts`, `config.test.ts`, `security/dev-routes-production.test.ts`) but there is no deploy configuration to run them against (FU-022). Timings are in `docs/setup/testing.md`; the per-push CI time of this branch is not measured yet.
- **Title:** System can block a merge or deploy when any test fails
- **As a:** System
- **I want:** CI to run the unit, API, permission, concurrency, live-event, rendering and security suites on every push, the end-to-end suite before every staging promotion to production, and to block the merge or deploy on any failure
- **So that:** a change that breaks a gold rule cannot reach main or the shop (FR-40-14, BR-40-2)
- **Acceptance criteria (Given / When / Then):**
  1. Given a pull request with one failing unit or API test, when CI runs, then the run is red and the merge into main is blocked, naming the failing suite (epic acceptance criterion 5).
  2. Given every per-push suite passes, when the run ends, then the merge is allowed by the branch protection of EP-01-S11.
  3. Given a green main build deployed to staging, when the end-to-end suite fails, then promotion to production is blocked and production keeps its current build.
  4. Given a deploy configuration with Create Test session enabled for staging or production, when the deploy runs, then the configuration test fails it.
  5. Given a CI run, when its result is read, then each suite's test run record (commit, suite, passed, failed, duration) is shown.
- **Rules enforced on the server:** The git host and CI enforce the block; it cannot be skipped by the developer (EP-01-S11). Each suite is a required status check by name. A skipped required suite counts as failed.
- **Live events emitted / consumed:** None
- **Audit entry written:** No. Merge and deploy history is kept by the git host and CI service.
- **Data changes:** None in the product database. Adds the suites as required checks in the CI pipeline and branch protection.
- **UI reference:** No screen
- **Non-functional checks:** Performance: per-push suites within the agreed CI time; end-to-end on deploy only (epic section 16 risk). Security: the test sign-in path is checked absent from production configuration. Open question G24: whether "EP-03 onwards" includes EP-41 to EP-43; the required suites cover EP-03 to EP-39 until it is answered.
- **Depends on:** EP-40-S1, EP-40-S5, EP-40-S6, EP-40-S7, EP-40-S8, EP-40-S9, EP-40-S10, EP-40-S11, EP-40-S12, EP-01-S8, EP-01-S11, EP-01-S12, EP-01-S13
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed

---

## Open questions affecting these stories

Copied from the epic's section 17. Not answered here.

- G11: which list of assertions is authoritative now that `scripts/verify-domain.ts` is gone (PRODUCTION-SCOPE says 88, review.md says 72)? (EP-40-S3, S4)
- G10: is the integer unit 0.0001 g, or a finer unit so the ceiling half-steps are whole numbers? (EP-40-S2, S3)
- G24: does "EP-03 onwards" include EP-41 to EP-43? (EP-40-S13)
- Which end-to-end flows are required before launch, and which can follow? (EP-40-S12)
- Q5d: what is the expected outcome for the last-digit middle case, so it can be tested? (EP-40-S3)
- What test tooling is used for the web app and the karigar web app? (EP-40-S1, S10, S12)
