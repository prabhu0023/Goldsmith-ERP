# API (EP-03)

The api (`packages/api`) serves every operation of the shared contract (`packages/shared/src/contract/contract.ts`) through one route. The contract is declared once with zod: the same declaration gives the TypeScript types for web and api and the runtime validator.

## Endpoints

| Method and path | Session | Answer |
| --- | --- | --- |
| `GET /health` | not needed | `{ status, service, env, api, database, shared }`; 200 when the database is up and the shared rules load, else 503. The database check runs on its own probe connection (not a pool slot) and times out after 2 s. With a WhatsApp provider configured (EP-12) the body also has `whatsapp: 'up' \| 'down'`, which does not change the status. |
| `GET /api/contract-version` | needed | `{ ok: true, version }` (`CONTRACT_VERSION`). The rate-limit hook counts it as `readContractVersion`, before the session check. |
| `POST /api/ops/<operation>` | needed | The operation's result, e.g. `{ ok: true }`. JSON body = the operation's input. |
| `POST /api/auth/<operation>` | depends on the operation | Sign-in operations (EP-04), see [Sign-in](#sign-in-ep-04). |
| `GET /dev/mailbox`, `GET /dev/mailbox.json` | not needed | The account-email stub's mailbox; development and staging only. |
| `POST /api/files?…`, `GET /api/files/<FILE-code>/<size>?exp=…&sig=…` | upload needed, download not (signed link) | File upload and download (EP-09), see [files.md](files.md). |
| `GET /api/whatsapp/webhook`, `POST /api/whatsapp/webhook` | not needed (Meta's verify token, `X-Hub-Signature-256`) | Meta's subscription check and webhook (EP-12); mounted only with `WHATSAPP_DELIVERY_MODE=whatsapp`. See [whatsapp.md](whatsapp.md#webhook-webhook-routerts). |
| `GET /api/live` | needed (cookie) | The live channel's Server-Sent Events stream (EP-07); 401 `unauthenticated` without a live session, 403 for a foreign `Origin`. See [live.md](live.md). |
| `POST /api/dev/live/emit` | needed | The live channel's test-event stub `{ event, entityId }` (EP-07-S12); development and staging only, karigar refused. |

Production registers one operation today: `markLeadLost` (`{ leadId, reason }`; an empty reason is refused, EP-28).

With file storage configured (EP-09) the api also registers `readFileLinks`, `createAttachment`, `deleteAttachment` and `listAttachments`; without it they answer `not_found`. Inputs, answers and refusal codes: [files.md](files.md).

## What happens to a request

`POST /api/ops/<operation>` runs these steps in order (`packages/api/src/pipeline/operation-router.ts`):

1. Body parsing: JSON only, at most `API_MAX_BODY_BYTES` (default 102400). Too large: 413; not JSON: 400.
2. Look up the operation in the contract and the registered handlers.
3. Resolve the session from the `gs_session` cookie (EP-04). A session counts only when it has not ended or expired, its user is active and the user's role is still the role it was issued for.
4. Rate-limit hook `{ operation, userId, clientAddress }`. Refused: `rate_limited` (429) with a `Retry-After` header and "Too many requests. Try again in N seconds.". The api (`src/index.ts`) passes `createGeneralRateLimiter` (`src/security/general-rate-limiter.ts`, EP-39-S3); `createApp`'s default, used by most tests, allows everything. An unknown operation is counted as `unknownOperation` and then answers `not_found` (FU-003 closed).
5. No session: `unauthenticated`. Then the permission hook with the session's actor (see Permissions below). Refused: `forbidden`, before the body is validated or a transaction opens.
6. Validate the body against the operation's input schema. Unknown fields are dropped, so a client-sent `by`, `actor`, `at` or `time` never reaches the handler.
7. Check the `Idempotency-Key` header (create operations only).
8. One database transaction: load the shop, build `ctx = { by, at, shop }` from the session and the server clock, run the handler. Any error rolls everything back; after-commit hooks run only after a commit.
9. Send the result.

## Errors

Every error body is `{ code, message }`, plus `field` for `validation`. The message is a sentence for the user. Bodies never contain stack traces, file paths or database text; unexpected errors are logged on the server only.

| Code | HTTP | When |
| --- | --- | --- |
| `validation` | 400 (413 for a too-large body, 415 for a body not in UTF-8 or in an unsupported content encoding) | Input does not match the contract; `field` names the input path (`body` for the whole body, `cursor`, `Idempotency-Key`). Every body-parser error with a 4xx status answers `validation` on `body` with that status and is not logged as unexpected. |
| `unauthenticated` | 401 | No live session. |
| `forbidden` | 403 | The permission hook refused. |
| `not_found` | 404 | The record does not exist in the caller's shop, or the operation does not exist. |
| `conflict` | 409 | Someone else changed the record first (version mismatch), or an `Idempotency-Key` is reused with a different input (see below). |
| `rule_refused` | 422 | A shared domain rule refused (`DomainError`). |
| `pool_insufficient` | 422 | A metal pool posting would take the balance below zero (EP-18): "The metal pool does not have that much gold to issue." Nothing changes. |
| `opening_exists` | 422 | The opening balance was recorded again after the metal pool already had entries (EP-18): "The metal pool already has entries. Record an adjustment instead." |
| `rate_limited` | 429 | The rate-limit hook refused. With the general limiter the answer carries `Retry-After: <seconds>`. |
| `internal` | 500 | Anything unexpected: "Something went wrong on the server. Please try again." |

The codes are the shared `ERROR_CODES` union, used by web and api.

## Success and page shapes

- Commands: `{ ok: true }`.
- Creates: `{ ok: true, id }`, where `id` is the record's human code.
- Lists: `{ ok: true, items, nextCursor, pageSize }`. Input `{ cursor?, pageSize? }`; default 50, at most 200 (larger values are clamped). `nextCursor` is `null` on the last page.

Weights travel as decimal strings in grams (`"12.3456"`, at most four decimals; more is refused, never rounded). Times are ISO 8601 UTC strings.

## Ids

Database primary keys are uuids and never leave the server. The api's ids are the per-shop human codes (`LD-2026-214`, `BATCH-2026-045`, `TAG-8841`). New codes come from `nextCode()` (`packages/api/src/db/codes.ts`, table `code_counters`), so parallel creates never collide. The year in a code is the UTC year of the server clock.

Cursors are opaque base64url text holding the sort time and row id of the last row returned (keyset paging), so pages stay stable when rows are inserted between calls.

## Idempotent creates

Send `Idempotency-Key: <1 to 200 printable characters>` with a create. A repeat with the same key, operation and user returns the first result (`{ ok: true, id }`) without creating another record, also when both requests arrive at once. A refused first try leaves no record, so the retry runs again. The record stores a SHA-256 hash of the validated input (canonical JSON, keys sorted; unknown fields are stripped before hashing). A repeat with the same key, operation and user but a different input is refused with `409 { code: 'conflict', message: 'This Idempotency-Key was already used for a different request. Send it again with a new key.' }` and creates nothing; the code is the existing `conflict`, so the contract's error list is unchanged. Keys are kept `IDEMPOTENCY_RETENTION_HOURS` (default 24); `deleteExpiredIdempotencyRecords(pool, now)` removes expired keys (scheduling it is EP-10). Other operation kinds ignore the header.

## Adding an operation

Copy the reference service `packages/api/src/services/mark-lead-lost.ts`:

1. Declare the operation in `packages/shared/src/contract/contract.ts` with `defineOperation({ name, kind, input, result, errors })`. Inputs never contain `by`, `actor`, `at` or `time`; weight fields end in `G` and use `weightG` (non-negative; "-1.0000" is refused as `validation`). Only a signed difference, a field ending in `DeltaG` or `GapG` such as a ledger delta or the gap between two weighings, uses `signedWeightG`.
2. Write `packages/api/src/services/<operation-name>.ts` exporting a `Handler<typeof contract.<name>>`. Take the actor, time and shop from `ctx`, query with `tx.client` scoped to `ctx.shop.shopId`, take rules from `@goldsmith/shared`, write with `insertScoped` / `updateVersioned`, throw `NotFoundError(entity, code)` for a missing record.
3. Register it in `packages/api/src/services/index.ts`. A handler the contract does not declare stops the app at startup.
4. Test it over HTTP like `packages/api/test/services/mark-lead-lost.test.ts`.

Never name an api file after a shared module (`contract.ts`, `leads.ts`, `clock.ts`, ...): `npm run lint` refuses it.

## Permissions (EP-05)

- **The list.** `packages/shared/src/permissions/permissions.ts` holds the fixed permission list for the three roles: `OPERATION_RULES` gives each operation the roles allowed to call it and the sentence a refusal shows. `roleMay(role, op)`, `refusalFor(op)` and `permissionsFor(role)` read it; `signIn` and `readCurrentSession` return `permissionsFor(role)` as `permissions`, which the web uses only to hide buttons.
- **Adding a rule.** A new contract operation needs one `OPERATION_RULES` entry, e.g. `myOp: ownerOnly('Only the owner can …')`. `npm run typecheck` fails with "Property 'myOp' is missing" until it has one. An operation the prototype has but the contract does not yet declare is listed in `PLANNED_OPERATIONS`; delete it there when it is ported.
- **Deny by default.** An operation with no entry is refused for every role with "You are not allowed to do this.".
- **Where it runs.** `matrixPermissionCheck` (`packages/api/src/auth/permission-check.ts`) is the app's default permission hook. The operation router calls it right after the session check (step 5 above), with `{ id, name, role }` from the session, never from the body, so a refused call reads and writes nothing. Sign-in operations are not role-gated (`AUTH_OPERATION_ACCESS`).
- **Karigar scope.** A karigar reads only their own jobs (`listMyJobs`, `readMyJob`). Filter in SQL by `callerKarigarId(tx, ctx)` (`packages/api/src/auth/karigar-scope.ts`), the karigar record on the caller's user row; another karigar's record answers `not_found`, not `forbidden`.
- **User operations** (owner only, `packages/api/src/users/`): `createUser` (a create; mails the activation link), `resendActivation`, `updateUserProfile`, `updateUserRole`, `deactivateUser`, `reactivateUser`, `unlockUser`, `linkKarigar` and `listUsers`. `userId` is the user's uuid and `karigarId` the karigar code ("KG-04"); writes other than resend and unlock take the user's `version`. Each write locks the shop row first, so a shop may have several owners, all with the same rights, and the last active owner cannot be deactivated or demoted ("The shop needs its owner."; an owner who has not activated yet does not count). Only an owner may create, promote, demote or deactivate an owner, and writes its lifecycle audit entry (masked phones and emails) in the same transaction.
- **Karigar operations (EP-16)** (`packages/api/src/karigars/`, details in `docs/setup/karigars.md`): `onboardKarigar` (a create, returns the `KG-NN` code), `updateKarigarDetails`, `updateKarigarWastage`, `updateKarigarStatus`, `linkKarigarAccount`, `listKarigars` and `readKarigarScorecard` are owner only. `listKarigarPicker` is for staff and owner, and `readMyKarigarProfile` for the karigar (their own record, found through `callerKarigarId`). `karigarId` is the code. Writes take the karigar's `version`; each writes one audit entry in the same transaction. Handlers that touch a linked user lock the shop row first, then the karigar row. `assertKarigarActive` (shared by the later order-copy and parcel-arrival work) takes the karigar row `for share`.
- **Teams.** A staff member can be in several teams: `order_tagging`, `sales`, `finance` (`TEAM_IDS` in `packages/shared/src/domain/teams.ts`, stored in `users.teams`, migration `20261225T1650_user_teams.sql`). A team is a setting, not a role: the person stays staff and keeps every other staff right. Only staff can be in a team (a database check), and the owner counts as being in every team. `setUserTeams` (`{ userId, version, teams }`, owner only, versioned, audited as `user_edited`; a user who is not staff is refused with "Only a staff member can be in a team.") sets them; `createUser` takes optional `teams`; `listUsers` and the session result (`user.teams`) show them; `updateUserRole` clears them when the new role is not staff. `mayActAs(db, shopId, userId, team)` (`packages/api/src/users/team-access.ts`) reads the table each time, so a change applies to the next action with no new sign-in. Today only `finance` gates anything: `stockOut` (and so `sellSet`, lead sales and memo sales) is for the owner and finance staff. `order_tagging` gates nothing.
- **`user.list_changed`.** Each of the seven user writes (`createUser`, `updateUserProfile`, `updateUserRole`, `deactivateUser`, `reactivateUser`, `unlockUser`, `linkKarigar`) also adds one `user.list_changed` row in the same transaction (`emitUserListChanged`, `packages/api/src/users/user-live.ts`): the user's id and version, no phone, name or email. It goes to `role:owner`, so an owner's other browser refreshes its staff list within about a second (EP-08). A rolled-back write adds nothing. `resendActivation` changes nothing a list shows and emits nothing.
- **`user.access_changed`.** A role change or deactivation ends every open session of the user and adds one `user.access_changed` row to `outbox_events` in the same transaction: `{ userId, reason: 'deactivated' | 'role_changed', role?, at }`, ids only. The live channel (EP-07) delivers it as "User deactivated or role changed" to that user's open streams, then closes them (`closed access_changed`). The user's next request is refused as `unauthenticated` either way.

## Leads (EP-28)
Six operations, all `shopFloor` (staff and owner; a karigar is refused): `createLead`, `listLeads`, `readLead`, `startWorkingLead`, `readLateLeads` in `packages/shared/src/contract/leads-contract.ts` (handlers in `packages/api/src/leads/`) and `markLeadLost` (reason required: `rule_refused` "Say why the lead was lost."). Lead ids are codes (`LD-2026-214`, Asia/Kolkata year). The SLA counts clock hours from `leadSlaHours` and stops at `being_worked`; there is no automatic expiry. Each change writes its audit entry and emits `lead.alert`. Automatic intake calls `insertLead` from `packages/api/src/leads/index.ts`. Details and the acceptance map: [leads.md](leads.md).

## Lead conversion (EP-30)
Four operations in `packages/shared/src/contract/lead-routing-contract.ts`, all `shopFloor` (a karigar is refused `forbidden`): `readLeadRouting` and `listLeadLineMatches` (reads; the second is paged), and `linkLeadLineToStock` and `unlinkLeadLine` (commands). A lead line is addressed by the lead code and `lineNo`, the zero-based position of the line. Link and unlink take no client version and no `Idempotency-Key`: the server locks the lead and refuses a routed line with `rule_refused` "That line has already been routed." Each writes one audit entry (`line_linked_stock`, `line_unlinked`) and emits `lead.alert` only when the lead state changes. Operations, sentences, rules and the acceptance map: [leads.md](leads.md#ep-30-lead-conversion).

`createOrderCopyAndJob` (EP-19) takes two optional fields, `leadId` (the lead code) and `lineNo` (an integer, 0 or more). Both or neither: one of them alone is a `validation` error on `lineNo` ("Say which line of the lead this is."). With both, the create transaction locks the lead, then the pool, then the karigar, stores `lead_id` and `lead_item_id` on the order copy, routes the line to make with the new job, settles the lead state and writes `line_routed_make` beside `order_copy_job_created`. A `needs_glance`, `lost` or already routed lead line refuses the whole create. The job the karigar reads carries no lead data.
## Customers (EP-17)
Ten operations in `packages/shared/src/contract/customers-contract.ts`, handlers in `packages/api/src/customers/`. Staff and owner may call `createCustomer`, `updateCustomer`, `listCustomers`, `readCustomer`, `readCustomerTerms`, `findCustomerByPhone` and `recordConsent`; `eraseCustomer` is owner only; `setCustomerTerms` is for the owner and the finance team (a staff member outside it gets "Only the finance team or the owner can change a customer's touch figures and stone rates."); a karigar is refused all of them. `createCustomer`, `updateCustomer` and `readCustomer` carry `businessName` and `gstin` (trimmed; the GSTIN upper-cased, at most 15 characters). Customer ids are codes (`CU-001`). A duplicate phone is `validation` on field `phone`, a stale `version` is `conflict`, and an unknown, erased or other-shop customer is `not_found`. `createCustomer` and `updateCustomer` refuse any field they do not name. `readCustomerTerms` and `setCustomerTerms` hold a touch add-on per customer and category and a rate per customer and stone type; the rules (integer, half-up) are in `packages/shared/src/domain/touch-rules.ts`. Other epics import `recordConsentEvent` and `findCustomerByPhone` from `packages/api/src/customers/index.ts`. Details, consent and erase rules and the acceptance map: [customers.md](customers.md).
## Scale registry (EP-14)
Eight operations in `packages/shared/src/contract/scales-contract.ts`, handlers in `packages/api/src/scales/`. Four are for staff and owner (a karigar is refused): `listScales` (active scales in name order, `includeRetired` adds the retired ones), `readMyLastScale` and `setMyLastScale` (the scale the caller picked last, while the session that picked it is live) and `computeCeiling` (the match ceiling as a whole count of 0.00005 g half-steps, G10). Four are the owner's, refused for everyone else with "Only the owner can change the scales." before validation: `createScale` (a name and two grams texts; answers the new code), `updateScale`, `updateScaleStatus` (retire or reactivate) and `updateScaleAssignment` (the counter a scale sits at, or null), all with the `version` read. An edit of the smallest step, and a retire, are refused with `rule_refused` while an open parcel has a weighing on the scale. Each change writes `scale_added`, `scale_edited`, `scale_retired`, `scale_reactivated` or `scale_assigned`. Scale ids are codes (`SC-BENCH`). An unknown or retired scale is `validation` with "Pick the scale this was weighed on.". Handlers receive the caller's session id as `ctx.sessionId`. EP-21 and EP-23 import `checkWeighingScale` and `computeCeilingFor` from `packages/api/src/scales/index.ts`. Details and the acceptance map: [scales.md](scales.md).
## Background refresh (EP-08)
A request with the header `X-Background-Refresh: 1` (`BACKGROUND_REFRESH_HEADER` in `packages/shared/src/contract/define-operation.ts`) marks a re-read the browser makes on its own, such as a refetch after a live event. For a `read` or `list` operation and for `readCurrentSession`, the server checks and row-locks the session but does not extend its idle expiry, so an unattended tab still times out (EP-04-S12; closes FU-017). An ended or expired session still answers 401 and is not revived. A `create` or `command` ignores the header and extends the session as usual.
## Piece read (EP-08)
`readPiece` (read, shop floor: staff and owner, a karigar is refused `forbidden`, `packages/shared/src/contract/pieces-contract.ts`): `{ tagNo }` → `{ ok, piece: { tagNo, name, kind, collection, style, purity, huid, grossG, stoneG, stoneCount, size, status, version, inStockAt, soldAt, note } }`. Weights are four-decimal gram strings; there is no price field. An unknown tag, or one of another shop, answers `not_found`. It is the live entity cache's read for `piece` events (closes FU-013) and writes no audit entry.
## Stock (EP-22)
Three reads, staff and owner only (a karigar is refused `forbidden`), none audited. `readPiece` (above) also returns the piece drawer's facts (EP-22-S5): `pureGoldG` (gross minus stones), `daysInStock` (Asia/Kolkata days from `inStockAt` to today, or to the sale for a billed piece; null if never in stock), `madeBy` `{ id: karigar code, name }`, `parcelId` and `designId` (codes), `reorderCount` (order copies of its design; null without a design), `soldBy` (who billed it), `photoFileIds`, `edits` (applied edits `{ field, before, after, askedBy, at }`) and `history` (state moves `{ from, to, by, at, reason }`). `listPieces` (`packages/shared/src/contract/pieces-contract.ts`): `{ filter?: 'can_sell' | 'with_qc' | 'billed', q?, category?, purity?, collection?, weight?, within?, huid?, cursor?, pageSize? }` → a page of piece cards (no value field) plus `counts: { canSell, withQc, billed }` for the whole shop and `facets: { categories, purities, collections }` (the chip's distinct values), whatever the search and the filters (which combine with `filter` and `q` by AND; see `stock.md`). `can_sell` is `in_stock` newest first by `inStockAt`, `with_qc` is `WITH_QC_STATES` (draft, with the owner, stopped; FU-EP22-01) by tag time, `billed` by sale time. `q` (trimmed, at most 60 characters) matches the tag or HUID by its end ignoring case ("8841" finds TAG-8841), or part of the name or collection; it is a bound parameter with `%` and `_` taken literally. `readStockTotals`: `{}` → `{ ok, inStockCount, pureGoldG }`, summed over integer units of `in_stock` pieces. State changes go through the internal `updatePieceState` in `packages/api/src/stock/` only.
## Edit proposals (EP-25)
Eight operations in `packages/shared/src/contract/edits-contract.ts`, handlers in `packages/api/src/edits/`. Staff and owner: `proposeEdit` (create, `{ tagNo, field, to, reason }`, audited `edit_proposed`), `readEditProposal` (the owner or the proposer; anyone else `not_found`) and `listPieceEditHistory` (`{ tagNo, cursor?, pageSize? }`, decided proposals newest first plus the open one). Owner only: `listEditProposals` (open proposals oldest first), `ownerAgreeEdit` (`{ editId, version? }` → `{ ok, sent, message, expiresAt }`, audited `edit_token_sent`), `applyEdit` (`{ editId, version?, token? }`, audited `edit_applied`) and `refuseEdit` (`{ editId, version?, reason? }`, audited `edit_refused`). Values go out as display strings; weights are four-decimal grams worked out on integer units. No answer, entry or log holds the token digits. The handlers get the pool, `SESSION_SECRET`, the `EDIT_TOKEN_*` limits and the token sender through `createEditHandlers(deps)`. Rules, sentences and the acceptance map: [edits.md](edits.md).
## Stock-out (EP-26)
Five operations in `packages/shared/src/contract/stock-out-contract.ts`, handlers in `packages/api/src/stock/`, all staff and owner (`shopFloor`; a karigar is refused `forbidden`). `stockOut` (a create, returns the `SO-NNN` id): `{ tagNos, sellerId?, reference, invoiceNo }`, strict, so an amount field is `validation`. In one transaction it checks the text and the seller, locks the pieces in tag order, writes the stock-out, moves the pieces to `billed` through `updatePieceState`, adds to the seller's `seller_sales_counts` and writes the `stock_out` audit entry. Refusals are `rule_refused` sentences ("Add the pieces that are leaving.", "Enter the reference number.", "Enter the tax invoice number from your billing book.", "Pick an active staff member as the seller.", "<tag> is not in stock." and EP-22's already-taken, stopped and scrapped sentences); an unknown tag is `not_found`. `listSellers` (active staff and owner, `{ userId, name, role }`), `listStockOuts` (newest first, with piece count and pure gold), `readStockOut` (one record with its pieces) and `readStockOutToday` (`{ piecesOut, pureGoldG }` for the Asia/Kolkata day) are reads and lists, not audited. Weights are four-decimal gram strings from integer units; there is no amount field anywhere. Details, the owner questions left open and the acceptance map: [stock-out.md](stock-out.md).
## Estimates
Four operations in `packages/shared/src/contract/estimates-contract.ts`, handlers in `packages/api/src/estimates/`, all staff and owner (`shopFloor`; a karigar is refused `forbidden`). `createEstimate` (a create, returns the `EST-YYYY-NNN` id): `{ customerId, tagNos, note? }`, strict, so a price or amount field is `validation`; the owner or a sales-team staff member only (others get "Only the sales team or the owner can make an estimate." as `rule_refused`). It stores every figure of every line as a snapshot (touch, add-on, charged touch, fine gold, stone rows, hallmark charge) and writes `estimate_created`. `approveEstimate` (`{ estimateId }`, returns the `EA-YYYY-NNN` id) is for any active owner or staff member except the maker, once, and writes `estimate_approved`. `listEstimates` (newest first, optional `status` and `customerId`) and `readEstimate` (the stored sheet and its totals) are reads, not audited. The sale of an approved estimate is `stockOut` with `estimateId`: the tags must be exactly the estimate's pieces, the customer is the estimate's, it cannot be combined with `leadId` or `approvalId`, and the estimate becomes `sold` with the stock-out and `estimate_sold` is written; `readStockOut` returns `estimateId`. Money is a two-decimal text, touch is points, weights are four-decimal gram texts. Rules, tables, sentences and the acceptance map: [estimates.md](estimates.md).
## Scrap (EP-27)
Six operations in `packages/shared/src/contract/scrap-contract.ts`, handlers in `packages/api/src/scrap/`. `requestScrap` (a create, staff and owner, returns the `SR-NNN` code): `{ tagNo, reason }`; it moves an in-stock piece to `with_owner` and stores a pending request, refusing with "<tag> is not in stock." or "Say why it should be scrapped.". `readScrapRequest` (`{ requestId }`; the owner or the person who asked, anyone else `forbidden`), `listPendingScrapRequests` and `listAgedPieces` (owner only, oldest first, cursor paged). `ownerScrap` and `ownerDeclineScrap` (commands, owner only, `{ requestId }`): the first scraps the piece and posts its net gold to the pool through `postRecovery` in the same transaction, the second puts the piece back in stock; a decided request answers "This request is already decided.". Weights are four-decimal gram strings from integer units; there is no amount field. Operations, sentences, the transactions, the decisions, the live events and the acceptance map: [scrap.md](scrap.md).
## Metal pool (EP-18)
Eight operations, all in `packages/shared/src/contract/pool-contract.ts`: `readPoolBalance` (staff and owner), `listPoolEntries`, `createOpeningEntry`, `createReturnEntry`, `createAdjustmentEntry`, `readCustodySummary` (owner only) and `readGoldWithKarigar` (owner, or a karigar for their own gold). Creates answer `{ ok, id }` with the `PL-001` style entry code and write `pool_opening_recorded`, `pool_return_recorded` or `pool_adjusted`; weights are four-decimal gram strings, signed for an entry's `deltaG`. The two new error codes are `pool_insufficient` and `opening_exists` (table above). Operations, rules, how EP-19 and EP-27 post inside their own transaction, and the open decisions: [metal-pool.md](metal-pool.md).
## Reference data and designs (EP-15)
Eleven operations in `packages/shared/src/contract/reference-contract.ts` and `designs-contract.ts`: `listReference` (everyone; a karigar gets only the entries on own jobs), `createReferenceEntry` and `updateReferenceEntry` (owner only: add, rename, move, retire and reactivate a list entry), `reserveTagNumber` and `checkHuid` (staff and owner), and the design master `createDesign`, `setPieceDesign`, `readDesign`, `listDesigns`, `countSoldOutDesigns` (staff and owner) and `updateDesign` (owner only). List entries and designs go by per-shop codes (`CAT-001`, `STY-001`, `PUR-001`, `INC-001`, `SPC-001`, `DS-001`); words in place of a code are `validation`. Tag numbers are `TAG-MMYY-NNNN` from one shop counter. Operations, sentences, the checks EP-19 and EP-21 call inside their own transaction, the seed and the acceptance map: [reference-data.md](reference-data.md).
## Order copy and karigar jobs (EP-19)
Eleven operations in `packages/shared/src/contract/jobs-contract.ts`: `createOrderCopyAndJob` (a create, returns the `MO-2026-NNN` job code; it issues the gold through `postIssue` in the same transaction), `readJob`, `readSuggestedGold`, `readJobTracker`, `readOverdueJobs`, `readReorderDraft` and `cancelJob` (staff and owner), `acceptJob`, `startJob` and `markJobReady` (everyone; a karigar only on their own job, another karigar's is `not_found`), and `readJobSettlement` (owner only). Moves take the job's `version`. `handOverJob` and `settleJob` are internal functions for EP-20, EP-21 and EP-23. Operations, sentences, the decisions 1a, 2a, 3b and 4a and the acceptance map: [order-copy.md](order-copy.md).
## Parcel intake and tagging (EP-21)

Ten operations in `packages/shared/src/contract/parcels-contract.ts`, all staff and owner (`shopFloor`): `listParcels` and `readParcel` (reads), `recordParcelArrival` (a create: with `parcelId` and `version` it weighs a handed-over parcel, without them it receives a parcel with no job from `karigarId` and `poRef`; `id` is the parcel code), `addParcelWeighings` (more trays before any tag), `removeParcelWeighing` (one tray off before any tag), `recordParcelTagWeight` (the weight of the cut-off tags in mg, g, ct or kg, allowed while the parcel is open, counted in the match), `saveTag` (a create, `id` is the tag number), `updateTag` (a re-tag keyed by `tagNo` and `version`), `qcTick` (the three checks; a sent-back piece is refused until its re-tag; a repeat answers ok and writes nothing) and `sendTagBack`. Weights cross as four-decimal gram strings; a tray crosses as its 1-based `trayNo`. `assertEveryPieceChecked` (`packages/api/src/parcels/parcel-store.ts`) is exported for EP-23's release. Operations, sentences, decisions, the two-browser run and the acceptance map: [parcels.md](parcels.md).

## Exact-match gate (EP-23)

Six operations in `packages/shared/src/contract/match-gate-contract.ts`, handlers in `packages/api/src/parcels/`: `readParcelVerdict` (staff and owner; the stored verdict snapshot), `releaseParcel` (a create taking `{ parcelId, version }`, staff and owner; settles the job), `ownerSendBack`, `ownerRecheckTag` and `ownerAcceptLoss` (owner only, each at the parcel's `version`) and `readKarigarRecentGaps` (owner only). The verdict is worked out on the server on every tag save (`syncParcelVerdict`); no input carries a verdict, gap or ceiling. Piece moves go through `moveParcelPieces`, the seam EP-22's `updatePieceState` replaces. The check order, the sentences, the decisions and the acceptance map are in [match-gate.md](match-gate.md).

## Karigar portal (EP-20)
Three operations in `packages/shared/src/contract/karigar-portal-contract.ts`: `readMyBench` and `updateJobNote` (karigar only, own jobs) and `handOver` (a create, returns the `BATCH-YYYY-NNN` parcel code; the karigar on an own job, or staff and owner for the karigar). The phone's `raiseProblem` is EP-24's (below). Operations, sentences, the user's answers and the acceptance map: [karigar-portal.md](karigar-portal.md).

## Stop the line (EP-24)
Four operations in `packages/shared/src/contract/problems-contract.ts`, handlers in `packages/api/src/problems/`: `raiseProblem` (a create, everyone, returns the `PR-NNN` code; `{ targetKind: 'parcel' | 'job' | 'piece', targetId, text }`; a karigar only on an own job), `clearProblem` (owner only, `{ problemId }`), and the reads `listOpenProblems` (oldest first, cursor paged) and `readProblemsOn` (`{ targetKind, targetId }`), both scoped by role in the handler. The freeze and restore rules, lock order, events, audit and the acceptance map: [problems.md](problems.md).

## Decisions (EP-32)
Five reads in `packages/shared/src/contract/decisions-contract.ts`, handlers in `packages/api/src/decisions/`, all owner only and all with input `{}`: `readOwnerQueue` (`{ ok, cards, blockingCount, lateCount, total }`, one card per mismatched parcel and raised problem, one each for edits, scrap, late leads and overdue jobs), `readWentThroughToday`, `readGoldLocations`, `listKarigarsWorstFirst` and `readAgeingAlert`. Staff and karigar get `forbidden`; weights are four-decimal gram strings and no result carries money or a rating. Card kinds and order, readings, the scrap seam, live events and the acceptance map: [decisions.md](decisions.md).

## Today (EP-31)
Four reads in `packages/shared/src/contract/today-contract.ts`, handlers in `packages/api/src/today/`, all `shopFloor` (staff and owner; a karigar gets `forbidden`) and none writes or audits: `readTodayCards` (`{}` → `{ ok, cards: [{ key, kind, tone, title, detail, action: { label, route, params } | null }] }`, ranked on the server, leads first), `readShowcaseFigures` (`{}` → `{ ok, pureGoldOnFloorG, sellableCount, heldBackCount, piecesOutTodayCount, goldOutTodayG }`, gold as four-decimal gram strings), `listWishesDueToday` (`{}` → `{ ok, count, items: [{ customerId, name, group, occasion, line }] }`, no phone) and `findPieceByTerm` (`{ term }` → `{ ok, piece: { tagNo, name, status, grossG, stoneG, pureGoldG } | null }`; exact tag, then exact HUID, then name contains). Cards, ranking, readings, seams, live events and the acceptance map: [today.md](today.md).
## Live channel (EP-07)

The browser's side of the live channel is ordinary operations, all with the rule `shopFloor` (staff and owner; a karigar is refused `forbidden`): `subscribeLiveChannel` / `unsubscribeLiveChannel` `{ connectionId, channel }`, `joinParcelPresence` (also the presence heartbeat) / `leaveParcelPresence` `{ connectionId, parcelId }`, and `readRailBadges` `{}` → `{ ok, badges: { decisions?, leads?, parcels?, stock? } }` for the caller's role. The browser makes these calls on its own, so they are declared `extendsSession: false` (an optional field of the operation definition): the router checks and row-locks the session but does not extend its idle expiry (EP-04-S12). A service records a live event with `emitLiveEvent(tx, shop, topic, …)` in its own transaction. Protocol, catalogue and timings: [live.md](live.md).

## Audit log and settings (EP-06, EP-13)
- **`readSettings`** (read, staff and owner; a karigar gets `forbidden` "Only the owner and staff can read the shop rules."): `{}` → `{ ok, settings: { pricingEnabled, leadSlaHours, requireEditToken, notifyChannels: { whatsapp, app, email }, lateLeadAudience, autoSendWishes, staffNotifyChannels, karigarNotifyChannels, ageingThresholdDays }, leadSlaCounting: 'clock_hours', version, updatedAt, updatedBy, location: { name } }`. `updatedBy` is the person's name; `location.name` is the shop's one location ("Main shop", D7), with no id. When the shop's settings row cannot be read the answer is `SETTING_DEFAULTS` with `version: 0` and the api logs `[api] settings row missing for shop <id>; using defaults`; the lead SLA and wishes jobs use the same fallback.
- **`setSetting`** (command, owner only, "Only the owner can change the shop rules."): `{ key, value, version }` with `key` one of `SETTING_KEYS` (`pricingEnabled`, `leadSlaHours`, `requireEditToken`, `notifyChannels`, `lateLeadAudience`, `autoSendWishes`, and (EP-11) `staffNotifyChannels`, `karigarNotifyChannels` (`{ whatsapp, app, email }`, the channels staff and karigar notices use; app only by default), then `ageingThresholdDays`) and `version` the one Read Settings returned. `value` is parsed with the key's schema (`SETTING_VALUE_SCHEMAS`; a wrong shape or text is `validation` on field `value`, an unknown key `validation` on field `key`). `leadSlaHours` below 1 (0.5, 0, -1) answers `rule_refused` "The lead timer must be at least 1 hour."; a fraction of 1 or more (1.5) is `validation` "The lead timer is a whole number of hours.". `notifyChannels` (the owner's own channels) with all three off answers `rule_refused` "Keep at least one way to reach you switched on.". `staffNotifyChannels` or `karigarNotifyChannels` with all three off answers `rule_refused` "Keep at least one way to reach them switched on.". `ageingThresholdDays` is a whole number above 0, or null to clear it. A version that is not the stored one answers 409 `conflict` "This rule was changed a moment ago. Check and save again." and changes nothing. An accepted change bumps the version, sets `updated_at` and `updated_by` from the clock and the session, writes one `setting_changed` entry (summary "<key> <before> → <after>", e.g. "leadSlaHours 8 → 6", null shown as "(empty)") and records one `settings.changed` live event (entity `setting`, id = the key, version = the new version), all in one transaction. The value already stored answers `{ ok: true }`, writes nothing and keeps the version.
- **`listSettingChanges`** (list, owner only, "Only the owner can see the history of the shop rules."): `{ cursor?, pageSize? }` → items `{ id, at, atLocal, key, before, after, actorName, summary }`, newest first on `(at desc, id desc)`, read from the `setting_changed` audit entries. Decisions and the acceptance map: [settings.md](settings.md).
- **`listAuditEntries`** (list, owner only, "Only the owner can read the security log."): `{ cursor?, pageSize?, group?, entity?, actorId?, actorRole?, from?, to? }`. `group` is one of `AUDIT_GROUP_IDS` (`all` filters nothing); `entity` matches the entry's entity id or its reference; `actorRole: 'system'` lists job and integration entries; `from` and `to` are shop dates (`YYYY-MM-DD`, Asia/Kolkata, both inclusive), and `to` before `from` is `validation` on field `to`. Newest first on `(at desc, id desc)` with the shared cursor; every filter applies to every page. Items: `id`, `at` (UTC ISO), `atLocal` (`+05:30`), `kind`, `entityType`, `entityId`, `ref`, `actorId`, `actorName`, `actorRole`, `summary`, `tokenUsed`.
- **`readAuditEntry`** (read, owner only): `{ id }` → `{ ok, entry }` with the item fields plus `before`, `after` (weights in units of 0.0001 g), `reason`, `detail`, `tokenReference` (the token's record id, never the token) and `corrects` (`{ id, kind, at }` of the earlier entry when this one is a correction, else null). An id that is not a uuid or not an entry of the shop answers `not_found` "Audit entry <id> was not found.".
- No operation changes or removes an audit entry. How entries are written: [audit.md](audit.md).

## Notifications (EP-11)
- **`listMyNotifications`** (list, every role): `{ cursor?, pageSize?, grouped? }` → the page of the caller's own in-app notices, newest first (50 a page by default), plus `unreadCount` and `groups`. Items: `id` (`NT-2026-00042`), `kind`, `group` (`signature`, `stopped`, `late`, `info`), `text`, `entityType`, `entityId`, `route`, `createdAt`, `readAt`. With `grouped: true` an owner also gets the four groups in that order, each with `count`, `unreadCount`, `toldBy` (`clock` for late) and `actions` (false for info); any other caller gets `groups: null`.
- **`markNotificationRead`** (command, every role): `{ id }`. Only the caller's own app notice; another's or an unknown code answers `not_found`. Read is one-way. Not audited (`AUDIT_EXEMPT_OPERATIONS`).
- **`readNotificationDelivery`** (read, owner only, "Only the owner can see whether a message was delivered."): `{ id }` → `{ ok, deliveries: [{ channel, status, sentAt, readAt, attempts }] }` for the notice's event and recipient.
- There is no operation that creates a notification or records a delivery receipt: both are internal (`src/notifications/notification-store.ts`).
- Email: `ACCOUNT_EMAIL_MODE` is `stub`, `gmail` (needs `GMAIL_USER` and `GMAIL_APP_PASSWORD`) or unset (production: no email). Gmail sends the account emails and the notice emails. Details: [notifications.md](notifications.md).
## WhatsApp (EP-12)

- **`createWhatsAppTemplate`** (create, owner only, "Only the owner can register and list WhatsApp templates."): `{ name, purpose, language, body, secretVariables?, examples? }` → `{ ok, id }` (the template name). English only and no price, else `rule_refused` "WhatsApp templates in v1 are English only and carry no price."; a name taken already is `validation` on `name`. Submitted to Meta and stored `pending`; audit `whatsapp_template_registered`.
- **`listWhatsAppTemplates`** (list, owner only): page → items `{ name, purpose, language, status, rejectionReason, updatedAt }`.
- **`readWhatsAppMessageStatus`** (read, owner and staff): `{ id }` (`WA-2026-00042`) → `{ ok, message: { id, templateName, session, recipientType, status, sentAt, deliveredAt, readAt, failureReason } }`, no phone or values. Staff see only a broadcast message they requested, else `forbidden` "Only the owner can see this message's status."; an unknown code is `not_found`.
- Sending is internal (`sendTemplateMessage`, `sendSessionMessage` in `src/whatsapp/outbound.ts`): `sendWhatsAppTemplate` and `sendWhatsAppSession` are not operations and answer `not_found`. Details: [whatsapp.md](whatsapp.md).

## Wishes (EP-33)

- **`listWishesQueue`** (read, owner and staff): `{}` → today's and tomorrow's birthdays and anniversaries with `groupLine`, `consentLine`, `action` and `phone` (only on "Call instead" rows).
- **`sendWishes`** (command, owner and staff): `{ items: [{ customerId, occasion }], senderSlot? }` → one outcome per item (`queued`, `already_wished`, `skipped_not_opted_in`, `refused`). The send runs in the `wish-send` job; audit `wish_sent` (`wish_resent` when a failed wish is queued again).
- **`readWishSetup`** (read, owner and staff): the sender slots with their version and each occasion's message with its approval state.
- **`updateWishSenders`** (command, owner only): `{ version, slots, defaultSlot }` → `{ ok, version }`; a stale version is 409 `conflict`; audit `wish_sender_changed`.
- **`updateWishTemplate`** (command, owner only): `{ occasion, text }` → `{ ok, version }`; registers the new version with Meta through `createWhatsAppTemplate`; audit `wish_template_changed` and `whatsapp_template_registered`.
- **`readWishPreview`** (read, owner and staff): `{ customerId, occasion, senderSlot? }` → the text that would be sent, the sender and the version.
- **`listSentWishes`** (read, owner and staff): today's wishes with status, time and failure reason, and `todayCount`. Details: [wishes.md](wishes.md).

## Broadcast and catalogue share (EP-34)
Staff and owner (`shopFloor`) unless noted; a karigar is refused. Details, sentences and the acceptance map: [broadcast.md](broadcast.md).
- **`countAudience`** (read): `{ audience? }` → numbers per audience (opted-in reachable and skipped); no name or phone.
- **`listBroadcastTemplates`** (read): the fixed texts with `{name}`, their approval and "Waiting for WhatsApp approval".
- **`listShareablePieces`** (list): in-stock pieces; filters `q`, `style`, `collection`, `tag`, `minWeightG`, `maxWeightG`.
- **`createBroadcastDraft`**, **`updateBroadcastDraft`** (commands, not audited), **`readBroadcastDraft`**, **`readBroadcastPreview`** (reads).
- **`sendBroadcast`** (create, `Idempotency-Key`): `{ broadcastId, version }` → `{ ok, id }`; audit `broadcast_sent`; the sends run in `broadcast-send` jobs.
- **`scheduleBroadcast`**, **`cancelScheduledBroadcast`** (commands): audit `broadcast_scheduled`.
- **`readLatestBroadcast`** (read): the code of the shop's newest broadcast that is not a draft, or null.
- **`readBroadcastStatus`** (read): counts, failure reasons and replies.
- **`createBroadcastFromAgeingAlert`** (command, owner only): a draft of the aged pieces.
- **`createShowcaseDraft`**, **`updateShowcaseDraft`**, **`readShowcaseDraft`**, **`listOptedInCustomers`**, **`sendShowcase`** (create; audit `showcase_sent`, and `broadcast_sent` for an audience).
- **`createShowcaseLink`** (command): `{ showcaseId, version }` → `{ ok, id, url, expiresAt }`; the address is in this answer only; audit `showcase_link_created`; "None of these pieces are in stock now." when none is in stock. **`revokeShowcaseLink`** (command): `{ showcaseId }` → `{ ok }`; audit `showcase_link_revoked`.
- **`POST /api/showcase/read`** is not an operation and has no session: body `{ token }`, answer `{ ok, pieces, expiresAt }` or the same 404 `{ ok: false, code: 'not_found', message: 'This showcase is no longer available.' }` for every dead token. It is counted by the rate-limit hook as `readPublicShowcase` per client address (EP-39-S3 AC5).
## Sign-in (EP-04)

Sign-in has its own router, `POST /api/auth/<operation>` (`packages/api/src/auth/auth-router.ts`), because these calls may run without a session and set or clear the session cookie. The operations are declared in `packages/shared/src/contract/auth-contract.ts` (`authContract`); errors use the same `{ code, message, field? }` body. The shop of a public call is the installation's only shop, never the client's.

| Operation | Session | Input | Answer |
| --- | --- | --- | --- |
| `signIn` | not needed | `{ phone, password, deviceLabel? }` | `{ ok, user: { userId, name, role }, landingRoute, permissions, shopName, serverTime }` and sets the cookie (`shopName` is the shop's name, `serverTime` the server's ISO time, EP-08). A wrong password, an unknown, pending or deactivated phone: 401 "Phone number or password is wrong.". |
| `readCurrentSession` | needed | `{}` | The same as `signIn` (including `shopName` and `serverTime`); extends the session, unless the request carries `X-Background-Refresh: 1` (see below). |
| `signOut` | needed | `{}` | `{ ok: true }`; ends the session and clears the cookie. |
| `requestPasswordReset` | not needed | `{ phone }` | Always `{ ok: true }`; only an active user with that phone gets a reset email. |
| `checkPasswordLink` | not needed | `{ token, purpose: 'activation' \| 'reset' }` | `{ ok: true, state: 'valid' \| 'used' \| 'expired' }`. Unknown and replaced links are `expired`. |
| `activateAccount` | not needed | `{ token, password }` | `{ ok: true }`; sets the first password and makes the user active. |
| `resetPassword` | not needed | `{ token, password }` | `{ ok: true }`; sets the new password and ends every open session of the user. |
| `createFirstOwner` | not needed | `{ name, phone, email }` | `{ ok: true }`; only while the shop has no owner and setup is not complete (the setup wizard, EP-45). Then 422 "The first owner has already been created.". |

`issueActivationLink`, `unlockAccount` and `revokeAllSessions` are server-only functions (EP-05, EP-45) with no route.

- **Phone:** an Indian mobile number in any common form ("98410 11111", "+91 98410 11111", "09841011111"), normalised to E.164.
- **Passwords:** at least 8 characters, stored as scrypt hashes (`$scrypt$ln=15,r=8,p=3$<salt>$<hash>`; N = 2^15, r = 8, p = 3). The plain password is never stored or logged.
- **Cookie:** `gs_session=<token>; Path=/; HttpOnly; SameSite=Lax`, plus `Secure` outside development. The token is 32 random bytes; only its sha256 is stored (`sessions.token_hash`).
- **Expiry:** sliding; a session ends `SESSION_IDLE_MINUTES` (default 720) after the last accepted operation.
- **Lockout:** 5 wrong passwords in a row lock the account (or an unknown phone) for 15 minutes: 422 "Too many wrong passwords. Try again after HH:MM." (Asia/Kolkata).
- **Rate limits:** per hashed phone and per client address, in fixed windows stored in `rate_limit_counters` (shared by every api instance, EP-39-S2; the old `auth_rate_counters` table is unused, FU-109), for `signIn` and `requestPasswordReset`. Over a limit: 429 "Too many requests. Wait a few minutes and try again.". The general API limit below applies as well.
- **Links:** activation links last 24 hours and reset links 1 hour; each works once, and a new link replaces the earlier unused one. The token is in the URL fragment (`<APP_URL>/activate#token=…`, `<APP_URL>/reset-password#token=…`) and is stored only as its sha256.
- **Account email:** `ACCOUNT_EMAIL_MODE=stub` (the default outside production) keeps the last 50 emails in the api's memory, readable at `http://localhost:<API_PORT>/dev/mailbox` (and `/dev/mailbox.json`); the console line names the subject and the masked address, never the link. In production the mode defaults to disabled (sending fails) and `stub` stops the server at startup. A real sender is EP-11-S12.

| Variable | Default | Meaning |
| --- | --- | --- |
| `ACCOUNT_EMAIL_MODE` | `stub`, or disabled in production | Account-email delivery; only `stub` today. |
| `SESSION_IDLE_MINUTES` | 720 | Idle time after which a session ends. |
| `AUTH_RATE_WINDOW_MINUTES` | 15 | Length of a rate-limit window. |
| `AUTH_SIGN_IN_PER_PHONE` | 10 | Sign-in attempts per phone per window. |
| `AUTH_SIGN_IN_PER_DEVICE` | 30 | Sign-in attempts per client address per window. |
| `AUTH_RESET_PER_PHONE` | 3 | Reset requests per phone per window. |
| `AUTH_RESET_PER_DEVICE` | 10 | Reset requests per client address per window. |

`SESSION_SECRET` keys the HMAC of phones and client addresses in the rate-limit and lockout tables. Rotating it: [secrets-rotation.md](secrets-rotation.md).
## General API limit (EP-39-S3)
Every call of the rate-limit hook (operations, `/api/auth/*`, `/api/files/*`, `GET /api/contract-version`, unknown operations) is counted per signed-in user and per client address (HMAC of the address) in a fixed window, in `rate_limit_counters`. `readHealth` (`/health`) is never counted. Over either limit: 429 `rate_limited` with `Retry-After`. The values are provisional; tune them in staging (FU-108).
| Variable | Default | Meaning |
| --- | --- | --- |
| `API_RATE_WINDOW_SECONDS` | 60 | Length of the window. |
| `API_RATE_PER_USER` | 300 | Requests per signed-in user per window. |
| `API_RATE_PER_ADDRESS` | 1200 | Requests per client address per window. |
The `rate-counter-cleanup` job deletes expired counters every 60 minutes.
## Security and privacy (EP-39)
- **`listConsentHistory`** (list, staff and owner): `{ customerId, cursor?, pageSize? }` → a customer's consent ledger, newest first: `{ kind, source, channel, at, atLocal, recordedBy, evidenceRef }`. An erased or unknown customer answers `not_found`.
- **`createDeletionRequest`** (create, staff and owner): `{ customerId, receivedVia: 'counter' }` → `{ ok, id }` (`DR-001`). A second open request for the customer answers `rule_refused`. The owners get a `deletion_request_open` notice.
- **`listDeletionRequests`** (list, staff and owner): `{ cursor?, pageSize?, status?, customerId? }`.
- **`decideDeletionRequest`** (command, owner only): `{ requestId, version, decision: 'approve' | 'refuse', reason }`. An empty reason is `validation` "Give a reason."; a decided request is `conflict`. Approval schedules the `deletion-run` job, which erases the customer, clears the linked leads, deletes their files and marks the request `done`.
- **`readAccessReview`** (read, owner only) and **`recordAccessReview`** (command, owner only, `{ reviewedUserIds }`): the access review list and "Mark review done"; the `access-review-reminder` job tells the owners when a review is due (`ACCESS_REVIEW_INTERVAL_DAYS`, default 90).
- Rules, the audit secret guard, the functions other epics call and the acceptance map: [security.md](security.md).

## Observability (EP-37)
Every response carries the header `X-Request-Id`, the id the api made for the request; a browser's own `X-Request-Id` is ignored. The same id is on the request's JSON log line and on every notification, job, send and live publish line it causes ([observability.md](observability.md)).
Two operations in `packages/shared/src/contract/observability-contract.ts`, handlers in `packages/api/src/observability/client-reports.ts`, both `command`, every role, no audit entry (operational telemetry), 401 without a session:
- **`createClientErrorReport`**: `{ routeId, message (1 to 1000), stack? (at most 8000), source: 'error' | 'unhandledrejection' }` → `{ ok }`. Writes one `error_report` log line with service `web` (`portal` for a karigar), the session's role and the server's release; a role or release sent by the client is ignored.
- **`createClientTiming`**: `{ timing }`, where `timing` is `{ type: 'live_event', eventName, seq, receivedAt, sentAt, catchUp }` or `{ type: 'screen_load', routeId, loadMs (0 to 600000), deviceType: 'mobile' | 'tablet' | 'desktop' }` → `{ ok }`. Stores one `client_timings` row; a live event's delivery time is computed against its `published_at`, and an unknown sequence number stores nothing.
## Calling the api locally

Every operation needs the `gs_session` cookie. Seeded users are `pending_activation` with no password, so give one a password first. Both commands below run in development only (`APP_ENV=development`). A lane uses its own api port (4001 for lane a, see `docs/setup/parallel-lanes.md`).

```sh
npm run db:reset && npm run db:seed
npm run db:dev-password -- "Rajesh Verma" "counter-2026"   # sets the password; the user becomes active
npm run dev -w @goldsmith/api
curl -s localhost:4000/health
curl -s -c /tmp/jar -X POST localhost:4000/api/auth/signIn \
  -H 'content-type: application/json' -d '{"phone":"98410 11111","password":"counter-2026"}'
curl -s -b /tmp/jar -X POST localhost:4000/api/ops/markLeadLost \
  -H 'content-type: application/json' \
  -d '{"leadId":"LD-2026-213","reason":"Customer went elsewhere."}'
# {"ok":true}
curl -s -b /tmp/jar -X POST localhost:4000/api/ops/markLeadLost \
  -H 'content-type: application/json' -d '{"leadId":"LD-2026-201"}'
# {"code":"rule_refused","message":"A converted lead cannot be marked lost."}  (HTTP 422)
```

Without signing in, `npm run db:dev-session -- "Rajesh Verma"` opens a 12 h session for an active user and prints its token; send it as `curl -b 'gs_session=<token>' …`.

Activation and reset emails go to the stub mailbox: after `curl -s -X POST localhost:4000/api/auth/requestPasswordReset -H 'content-type: application/json' -d '{"phone":"98410 11111"}'`, open `http://localhost:4000/dev/mailbox` for the link.
