# Scrap (EP-27)
Epic: [docs/epics/EP-27-scrap.md](../epics/EP-27-scrap.md). Stories and status lines: [docs/stories/EP-27-stories.md](../stories/EP-27-stories.md). Piece states and `updatePieceState`: [stock.md](stock.md). The pool and `postRecovery`: [metal-pool.md](metal-pool.md). Void of open edits: [edits.md](edits.md). Live events: [live.md](live.md). Operations of the api: the "Scrap (EP-27)" section of [api.md](api.md).
Staff or the owner ask to scrap an in-stock piece with a reason. The piece leaves the floor and waits with the owner. Only the owner decides: marking it scrapped closes the piece for good and puts its net gold back in the metal pool; declining puts it back in stock. Scrap here means melting an in-house piece and reusing its gold (BR-27-1). No amount is stored or shown.
Code: `packages/shared/src/domain/scrap.ts` (sentences), `packages/shared/src/contract/scrap-contract.ts` (operations), `packages/api/src/scrap/` (handlers and reads), migration `packages/api/migrations/20261203T0458_ep27_scrap_requests.sql`, web `packages/web/src/components/stock/` (`ScrapDecision.tsx`, `ScrapAged.tsx`, `scrap-queries.ts`, `PieceDrawer.tsx`).
## Operations
| Operation | Kind | Who | Input → answer | Audit kind |
| --- | --- | --- | --- | --- |
| `requestScrap` | create (idempotent) | staff, owner | `{ tagNo, reason }` → `{ ok, id }` (the `SR-NNN` code) | `scrap_requested`, `piece_state_changed` |
| `readScrapRequest` | read | owner, or the person who asked (anyone else `forbidden`) | `{ requestId }` → `{ ok, request }` | none |
| `listPendingScrapRequests` | list | owner ("Only the owner can see the scrap requests waiting for him.") | `{ cursor?, pageSize? }` → pending requests, oldest first | none |
| `ownerScrap` | command | owner ("Only the owner can mark a piece as scrap.") | `{ requestId }` → `{ ok }` | `scrap_marked`, `piece_state_changed`, `edit_voided` |
| `ownerDeclineScrap` | command | owner ("Only the owner can decline a scrap request.") | `{ requestId }` → `{ ok }` | `scrap_declined`, `piece_state_changed` |
| `listAgedPieces` | list | owner ("Only the owner can see the pieces sitting too long.") | `{ cursor?, pageSize? }` → in-stock pieces older than the shop's ageing threshold, oldest first | none |
A request item carries `requestId, status, tagNo, pieceName, purity, daysInStock, grossG, stoneG, pureGoldG, requestedBy, requestedAt, reason, decidedBy, decidedAt, poolEntryCode`. An aged item carries `tagNo, name, purity, daysInStock, pureGoldG`. Weights are four-decimal gram strings worked out on integer units of 0.0001 g. `readPiece` carries `scrapRequest: { id, requestedBy, requestedAt } | null` for a parked piece.
## Sentences
All `rule_refused` (422) unless stated; wording from `SCRAP_MESSAGES`.
- "<tag> is not in stock." (a request on a billed, stopped, draft, scrapped or already parked piece; checked before the reason)
- "Say why it should be scrapped." (reason under 3 characters once trimmed; the stored reason is the trimmed text)
- "This request is already decided." (a second decision, a decline after a scrap and the reverse, a retry after commit)
- A decision on a request whose piece is `stopped` gets EP-24's "This piece is stopped. Only the owner can start it again." and rolls back; the request stays pending.
- A piece with no gold weight, or one already recovered into the pool, is refused by EP-18's sentences ("<tag> has no gold weight to put back in the pool.", "already back") and the whole scrap rolls back.
- An unknown request id is `not_found` ("Scrap request <id> was not found."); an unknown tag is `not_found`.
Proposed wording for owner review: FU-EP27-03.
## The transactions, step by step
Request (`request-scrap.ts`):
1. Lock the piece row by tag. Unknown tag: `not_found`. Not `in_stock`: "<tag> is not in stock.".
2. Trim the reason; under 3 characters: "Say why it should be scrapped." (nothing is written yet).
3. `nextCode` `SR-NNN`; `updatePieceState(..., to: 'with_owner', operation: 'scrap_requested', reason)`; insert the `scrap_requests` row (`pending`, requester, `requested_at` from the server clock).
4. Append the `scrap_requested` audit entry and queue `scrap.requested` ("Scrap requested") for the tag at the piece's new version, payload `{ requestId }`.
Scrap (`owner-scrap.ts`), lock order **pool, request, piece** (see [metal-pool.md](metal-pool.md) "Lock order"):
1. `lockPool`. 2. Lock the request row by code; not `pending`: "This request is already decided.". 3. `updatePieceState(..., to: 'scrapped', operation: 'scrap_marked')`: locks the piece, voids its open edit (`voidOpenEdits`, reason `scrapped`, one `edit_voided` entry) and queues `piece.scrapped`. 4. `postRecovery`: reads gross less stones on the server, posts one `recovered` entry (`note` "Scrap: <tag>", `ref_type` `piece`, `ref_id` the tag) and queues `metal_pool.changed`. 5. Update the request: `scrapped`, decider, `decided_at`, `pool_entry_code` (the `PL-nnn` code). 6. Append `scrap_marked`: summary "TAG-7701 marked as scrap · 78.4000 g back in the pool", detail "Asked by Rajesh Verma: <reason>", before `with_owner` and the balance, after `scrapped`, the new balance and the PL code (balances and net in integer units).
Decline (`owner-decline-scrap.ts`), lock order **request, piece**: lock the request; not pending: "This request is already decided."; `updatePieceState(..., to: 'in_stock', operation: 'scrap_declined')` (keeps `in_stock_at`, so the days in stock carry on; open edits stay open); update the request (`declined`, decider, time); append `scrap_declined`; queue `scrap.declined` ("Scrap request declined") for the tag at the piece's new version, payload `{ requestId }`. The pool is not touched.
Any refusal or failure rolls the whole transaction back, including the queued events and audit entries. `requestScrap` and `stockOut` lock the piece first; request creation cannot deadlock with a decision because it refuses before inserting whenever the piece is already `with_owner`.
Aged list (`list-aged-pieces.ts`): the shop setting `ageingThresholdDays` (null: an empty page); `in_stock` pieces with `in_stock_at` before the start of the shop day N days back, so a piece exactly N shop days old is not listed; order `(in_stock_at, tag_no)`.
## Decisions
1. **`prev_status` stays empty on a parked piece.** The database check `pieces_prev_status_when_stopped` allows `prev_status` only on a `stopped` piece, so a `with_owner` piece cannot carry `in_stock` there (story S4 AC1 asks for it). The earlier state is the `from_status` of the `piece_state_transitions` row; decline moves `with_owner` to `in_stock` explicitly (FU-EP27-01).
2. **One pool reference.** `pool_entries` is append-only with one reference, so `postRecovery` is unchanged (the entry keeps `ref` piece = tag). The request-to-entry link is `scrap_requests.pool_entry_code` and the `scrap_marked` audit entry (FU-EP27-02).
3. **Transition names** `scrap_requested`, `scrap_marked`, `scrap_declined` (a-z and `_` only); the typed reason goes in the transition's `reason`.
4. **Table change.** `in_stock` may go to `with_owner`; nothing else in `PIECE_TRANSITIONS` changed.
5. **Lock order** as above.
6. **No idempotency key on decisions.** Only creates take an `Idempotency-Key`; `requestScrap` does. A retried decision after commit answers "This request is already decided.".
7. **No new rules for unspecified cases.** A stopped parked piece refuses a decision with EP-22's sentence. Wording stays "<tag> is scrapped. Its weights are locked." in the drawer (the story's "closed ... frozen" is FU-EP27-03).
8. **Decline of a piece that came from a parcel** still emits `parcel.released` (from `updatePieceState`). A test pins it (`decline-scrap.test.ts`) (FU-EP27-04, FU-EP22-05).
9. **Integer weights only.** The pool "after" figure on `scrap-decision` is `unitsToGrams(balanceUnits + gramsToUnits(pureGoldG))`, never a float. 8 125 800 + 784 000 = 8 909 800 units = 890.9800 g.
10. **Boundary with EP-32.** The `decisions` card and the "Melt and remake" button on the ageing alert are EP-32 (lane e). EP-27 supplies the reads and the `scrap-decision` route with its params (`requestId`; `pick=aged`).
## Open questions (not decided; each story text is built as written)
- **Q1 (G26): answered.** The owner approved "Scrap requested" (`scrap.requested`) and "Scrap request declined" (`scrap.declined`) as new live events for staff and the owner; "Piece scrapped" already existed. They carry the tag and the piece's version, and `{ requestId }` in the internal payload; the requester's name and the reason are read through the normal reads.
- A5 (owner-only melting): built as BR-27-3. Stone weight (App. B Q2): net gold only; stones stay on the scrapped piece. Selling scrap to a refiner (App. B Q3): out of scope. Pool purity: one pool per shop (EP-18). Tag net versus re-weighed net and melting loss: tag net, nothing booked to a karigar (EP-19 4a). Withdrawing a request: not built (no `withdrawn` status). A reason on decline: none asked.
## Web
- `scrap-decision` with `requestId` (`ScrapDecision.tsx`, no `useStore`): reads `readScrapRequest` and `readPoolBalance`. It shows "TAG-7701 · 22K · 108 days in stock", "On the scale 84.5000 g", "Stones, pearls, lac 6.1000 g", "Pure gold in this piece 78.4000 g", "Why Rajesh asked" with the reason and "asked by", "If you mark it scrap" with the pool now (812.5800 g) and after (890.9800 g), and "If you decline". The owner on a pending request gets "Mark it scrapped" and "Decline, keep it in stock" and goes to stock on success; the requester gets "Only the owner can mark a piece as scrap." and no buttons; a decided request shows "This request is already decided: marked as scrap." or "...: declined." and no buttons; a server refusal shows through `ActionError`.
- Without `requestId`: the pending list from `listPendingScrapRequests` (tag, name, "asked by", "Open"), oldest first, or "Nothing is waiting. No scrap request is open.". Staff are told only the owner sees it.
- With `pick=aged` (`ScrapAged.tsx`, S9): `listAgedPieces` with a checkbox per piece, one reason field ("Why scrap them") and one `requestScrap` per picked piece in list order. A refused piece is listed by tag with the server's sentence and the other requests stay created. When all are created the owner lands on the first request; after a partial failure the screen stays and offers "Open the first request". The pick list is not designed in a mockup (FU-EP27-04). There is no "Melt and remake" button here (EP-32).
- Piece drawer: "Ask to scrap" for an `in_stock` piece when the person may request (staff, owner; not a karigar), a dialog "Ask to scrap this piece" ("<name> <tag> comes off the floor while the owner decides.", the pure gold, "Why scrap it", "Send to the owner"). A parked piece shows "<requester> asked to scrap this piece. Waiting for the owner. It cannot be sold meanwhile."; the owner also gets "Decide on the scrap request".
- Live: `piece.scrapped` refetches `readScrapRequest`, `listPendingScrapRequests`, `listAgedPieces`, the stock reads, the edit reads, `listDecisions` and the badges; `scrap.requested` and `scrap.declined` refetch the same without the edit reads (`packages/web/src/query/event-query-map.ts`). The scrap actions refetch the same reads without waiting for an event. `ScrapDecision` left the prototype seam and `scripts/check-store-usage.mjs`.
## Live behaviour
`ownerScrap` queues the existing `piece.scrapped` ("Piece scrapped", `role:staff` + `role:owner`, no actor left out, so the acting owner gets it too) and `metal_pool.changed`, both published after commit; a rolled-back decision publishes neither. A karigar receives nothing. `requestScrap` queues `scrap.requested` and `ownerDeclineScrap` queues `scrap.declined`, to the same audience and with the same rollback rule; a refused request or decision publishes nothing. A decline of a parcel piece also publishes `parcel.released` as a side effect (FU-EP27-04).
## Acceptance map
Api tests are in `packages/api/test/scrap/` unless named otherwise; web tests in `packages/web/src/`.
| Story | AC | Test |
| --- | --- | --- |
| S1 store requests | AC1 | `db/scrap-requests-schema.test.ts`, `request-scrap.test.ts` |
| S1 | AC2 to AC5 | `db/scrap-requests-schema.test.ts` |
| S1 | AC3 (request again after a decline) | `decline-scrap.test.ts` |
| S2 request | AC1 (78.4000 g in the dialog) | `components/stock/scrap-screens.test.tsx` |
| S2 | AC2 | `request-scrap.test.ts`, `scrap-screens.test.tsx` (drawer notice) |
| S2 | AC3 | `request-scrap.test.ts`, `scrap-screens.test.tsx` (refusal shown) |
| S2 | AC4, AC5 | `request-scrap.test.ts` |
| S3 refuse non-stock | AC1 to AC3 | `request-scrap.test.ts` |
| S3 | AC4 (10-round race with a sale) | `request-scrap.test.ts` |
| S3 | AC5 ("Ask to scrap" only for `in_stock`, not a karigar) | `scrap-screens.test.tsx` |
| S4 park | AC1 (prevStatus: decision 1), AC2 to AC5 | `request-scrap.test.ts` |
| S5 pending | AC1 (data for the card), AC3, AC5 | `scrap-reads.test.ts` |
| S5 | AC2, AC4 | `scrap-reads.test.ts`, `scrap-screens.test.tsx` |
| S5 | AC3 (screen: list and empty state) | `scrap-screens.test.tsx` |
| S6 scrap | AC1 to AC4 | `owner-scrap.test.ts` |
| S6 | AC5 | `owner-scrap.test.ts`, `scrap-screens.test.tsx` (drawer line) |
| S6 | lock order, 20 owners at once, scrap against decline | `scrap-concurrency.test.ts` |
| S7 decline | AC1 to AC5 | `decline-scrap.test.ts` |
| S7 | screen (owner buttons, decided notice) | `scrap-screens.test.tsx` |
| S8 void edits | AC1 to AC5 | `owner-scrap.test.ts`, `decline-scrap.test.ts` (AC4) |
| S9 aged | AC1 to AC5 (server) | `aged-pieces.test.ts` |
| S9 | AC2, AC3 (screen: pick list order, one request per piece, failure list) | `scrap-screens.test.tsx` |
| S10 live | AC1 (the push and the pending read; the card is EP-32), AC2, AC3, AC4, AC5 | `scrap-live.test.ts` (staff, owner and karigar connected), `decline-scrap.test.ts`, `request-scrap.test.ts` (outbox rows) |
| S10 | web refetch | `query/event-query-map.test.ts` |
| S10 | catalogue entries, audience | `shared/test/live-catalogue.test.ts`, `test/live/catalogue-delivery.test.ts` |
| S10 | AC1 card on `decisions` | not built (EP-32, FU-EP27-04) |
| S11 audit | AC1 | `request-scrap.test.ts` |
| S11 | AC2 to AC5 | `scrap-audit.test.ts` |
| EP-18-S6 recovery inside a scrap | AC1, AC2 | `owner-scrap.test.ts` |
| EP-26-S10 AC3 scrap request on a billed piece | | `request-scrap.test.ts` (S3 AC1) |
