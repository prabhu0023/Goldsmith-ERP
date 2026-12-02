# Penetration test (EP-39-S15)

An outside tester tries to break the product on staging before launch. The owner approves the scope first, every finding is recorded, and launch waits until each finding is fixed or accepted in writing.

Who carries out the test, and when, is still open (epic open question; FU-106). Record both here once known.

- Tester: not chosen yet.
- Dates: not set yet.

## Scope (S15 AC1)

- The web app (every role's screens).
- The karigar portal.
- The API (`POST /api/ops/<operation>`, `/api/auth/*`, `/api/files/*`, `GET /api/contract-version`, `/health`).
- The public showcase link (EP-34; not built yet, FU-105).
- The WhatsApp webhook (EP-12; not built yet, FU-101).
- Password sign-in and the activation and reset email links (EP-04).
- Shop isolation: a user of one shop must never read or write another shop's records, with or without a forged shop id in the request (D7). Any hit is a finding of the highest severity.

## Rules

- Staging only. Never production, never production data.
- Testers use the seeded data (EP-02-S13), never real customer data.
- The tester gets ordinary accounts (owner, staff, karigar) on a staging shop, and a second staging shop with its own seeded records for the isolation checks.
- Findings can be sensitive, so the record lives outside the repository: a JSON file in the operator's documents (the "operations document store"), passed to every command with `--file`. The commands refuse a path inside the repository. The written report is kept next to it.

## Commands

```bash
# 1. The owner approves the scope, before testing starts.
npm run pentest:scope -- --file ~/ops/pentest-2026.json --approved-by "Sanjay Seth" --date 2026-12-10 \
  --scope "web app, karigar portal, API, public showcase link, WhatsApp webhook, password sign-in and email links, shop isolation"
# 2. One line per finding of the report; each starts open.
npm run pentest:finding -- --file ~/ops/pentest-2026.json --id PT-01 --severity high --summary "Short description"
# 3a. Fixed on staging and retested: the owner confirms it with the fix reference.
npm run pentest:decide -- --file ~/ops/pentest-2026.json --id PT-01 --fixed --fix-ref "PR #123" --decided-by "Sanjay Seth" --date 2026-12-14
# 3b. Not fixed before launch: the owner accepts it in writing.
npm run pentest:decide -- --file ~/ops/pentest-2026.json --id PT-02 --accepted --reason "Why the shop accepts it" --decided-by "Sanjay Seth" --date 2026-12-14
# 4. The go-live check.
npm run pentest:check -- --file ~/ops/pentest-2026.json
```

Severities: `critical`, `high`, `medium`, `low`, `info`. A finding is decided once; a later change is a new finding.

## The go-live rule (S15 AC5, epic acceptance criterion 6)

`pentest:check` exits 1, and launch is blocked, while any of these is true:

- the scope has no approval;
- any finding is `open`;
- an `accepted` finding has no written reason, or a `fixed` one no fix reference.

It exits 0 when the scope is approved and every finding is fixed or accepted in writing. Run it as the last item of the go-live checklist.

## Shop isolation in the test suite

`packages/api/test/permissions/shop-scoping.test.ts` calls the list and read operations in its `CALLS` table, the EP-39 writes included, as a user of shop A, with and without a forged `shopId`, and checks that no shop B record is shown or changed. The external test repeats this against staging.
