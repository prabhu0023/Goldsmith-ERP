# Stock-out (EP-26)
Epic: [docs/epics/EP-26-stock-out.md](../epics/EP-26-stock-out.md). Stories and status lines: [docs/stories/EP-26-stories.md](../stories/EP-26-stories.md). Piece states and `updatePieceState`: [stock.md](stock.md). Live events: [live.md](live.md). Operations of the api: the "Stock-out (EP-26)" section of [api.md](api.md).
A stock-out records one sale: one or more `in_stock` pieces leave the showcase, one seller gets the count, and the reference and tax invoice number from the paper billing book are stored. The owner and staff in the **finance** team do it themselves, no owner approval. Staff with no team, or without finance, are refused with "Only the finance team or the owner can take pieces out of stock." and nothing is stored. The gate is the first statement of the `stockOut` handler (`mayActAs(..., 'finance')`, `packages/api/src/users/team-access.ts`), so it covers every path: a plain sale, `sellSet`, a lead sale and a memo sale. The rail hides Stock-out from staff outside finance and the screen shows the same sentence. Teams are set by the owner (see "Teams" in [api.md](api.md)); the seed puts every seeded staff member in sales and finance. Pricing is off: no amount or value is read, stored, audited or shown.
## Interim behaviour while the owner questions are open (FU-EP26-03)
Nothing below is decided; each is the behaviour the stories give until the owner answers.
| Question | Built now |
| --- | --- |
| Q10: split a sale between two sellers | Exactly one seller per stock-out; the whole count goes to that seller. |
| G13: record the customer | `stock_outs.customer_id` exists, is nullable and is never written. No customer field on the form. |
| Reference and invoice number uniqueness and format | Trimmed, non-blank text. No unique key, no format check. |
| Is a mistaken stock-out reversible, by whom | No undo and no owner override anywhere. |
| A4: can a piece with an open edit be sold | Decided by the user (EP-22 A4): yes. The sale does not look at open edits. |
## Operations
All five are staff and owner (`shopFloor`); a karigar is refused `forbidden`.
- `stockOut` (create, idempotent): `{ tagNos: string[], sellerId?, reference, invoiceNo }`, strict, so an `amountINR` field is refused as `validation` and nothing is stored. Returns `{ ok, id }` with an `SO-NNN` id (`nextCode`, prefix `SO`, pad 3; the seed holds `SO-101` to `SO-108`, so the next is `SO-109`). Audited: `stock_out` and one `piece_state_changed` per piece.
- `listSellers` (list): `{ cursor?, pageSize? }` → active users with role staff or owner, `{ userId, name, role }`, by name then id.
- `listStockOuts` (list): newest first by `(at, id)`, `{ id, at, sellerName, actorName, reference, invoiceNo, pieceCount, pureGoldG }`.
- `readStockOut`: `{ stockOutId }` → the record with seller, actor, reference, invoice number and each piece (`tagNo, name, purity, huid, pureGoldG`). Unknown id or another shop's: `not_found`.
- `readStockOutToday`: `{}` → `{ piecesOut, pureGoldG }` for the Asia/Kolkata day (`shopStartOfDay`, not SQL time zones). Integer units summed, four decimals.
`readPiece` also matches the tag ignoring case, reports `soldBy` as the stock-out's seller, and returns `stockOut: { id, invoiceNo } | null` for the drawer.
## Sentences
All `rule_refused` (422), in this order. Proposed wording for owner review (FU-EP26-04); the EP-22 sentences come from `PIECE_MESSAGES`.
1. "Add the pieces that are leaving." (empty list)
2. "Enter the reference number."
3. "Enter the tax invoice number from your billing book."
4. "Pick an active staff member as the seller." (a karigar, a deactivated user, an unknown or non-uuid id; no silent fall-back to the actor)
5. Per piece, in tag order, the first that fails: "<tag> is not in stock." (draft or with the owner), else EP-22's sentence for the state: already taken (billed), stopped, scrapped. An unknown tag is `not_found`.
On the screen: "No piece with that tag." and "<tag> is not in stock." under the scan field, and "<tag> was sold by <name> just now." (shop time once older than a minute) when a listed piece is billed elsewhere.
## The sale, step by step
One transaction (`packages/api/src/stock/stock-out.ts`):
1. Trim reference and invoice number; refuse empty list, blank reference, blank invoice number.
2. Seller: absent means the actor; otherwise an active staff or owner user of this shop.
3. De-duplicate the tags (trim, case-insensitive, entered order) and resolve each to its stored tag.
4. Lock the piece rows `for update` in ascending tag order and check each; nothing is written yet, so a refusal leaves everything as it was (S3 AC2).
5. Insert `stock_outs` (`seller_user_id`, `actor_user_id`, `billing_ref`, `invoice_no`, `at = ctx.at`) and `stock_out_pieces` in entered order.
6. `updatePieceState(..., to: 'billed', operation: 'stock_out', stockOutId)`: status, `sold_at`, `stock_out_id`, transitions, `piece_state_changed` audit and the `piece.billed` outbox events.
7. (Inside step 6) `updatePieceState` voids every open edit proposal on the pieces (EP-25-S11, reason `sold`, actor the person recording the sale), burns its token and writes one `edit_voided` entry each; `stockOut` declares `edit_voided` as an audit kind it may write.
8. Add the number of pieces to the seller's sale count (atomic upsert).
9. Append the `stock_out` audit entry: summary "<n> pieces out · <invoice>", detail with seller, reference, invoice and tags, before `in_stock`, after `billed`. No weights, no amount.
Any failure after step 5 rolls everything back, including the outbox events.
## A sale for a lead
`stockOut` takes optional `leadId` and `customerId` (EP-30, sell from stock). With `leadId` it locks the lead row first, then the pieces by tag (the link's order); refuses a lead that needs a glance or is lost, a tag not linked to that lead ("TAG-8841 is not linked to this lead.") and a linked tag already sold on another stock-out; takes the customer from `customerId` or the lead's own customer, else refuses with "Pick the customer for this sale."; stores `stock_outs.lead_id` and `customer_id`; settles the lead state (converted once every line has sold its quantity); and writes `lead_sold_from_stock` beside `stock_out`. With a customer (lead or not) it adds one `customer_history` row per piece (G13, FU-036). The reads `listStockOuts` and `readStockOut` return `leadId` and `customerId` codes. A sale is not reversible and holds no amount.

The screen opens from the lead's "Sell these pieces" with the `leadId` and `tags` route params, names the lead and its customer, offers a customer search (`listCustomers`) and "Add a customer" when none, and keeps "This locks the pieces for good" above the confirm. A sale for a lead also refreshes `readLeadRouting`, `listLeadLineMatches`, `readLead` and `listLeads`.
## Seller and `seller_sales_counts`
The seller is a `users` row (`seller_user_id`), not a `staff_members` row: sessions, `listUsers` and EP-05 work on `users`, and no api code reads `staff_members`. The sale count lives in its own table, `seller_sales_counts (shop_id, user_id, sales_count)`, bumped with `sales_count = sales_count + n`. A counter on `users` would fire the `bump_version` trigger and make an owner's open edit of that person fail with `conflict`. The migration copies the legacy `staff_members.sales_count` in.
## Seams and follow-ups
- **S8 void open edits: Done.** The EP-26 seam was removed: EP-25's `updatePieceState` already voids open proposals when a piece goes `billed`, in the sale's transaction. Tested in `stock/stock-out-void-edits.test.ts` (AC1 to AC4, a piece with an open edit is still sellable).
- **S10 freeze a billed piece: Partial.** A `before update` trigger on `pieces` (`pieces_refuse_billed_change`) refuses a change to weights, purity, HUID, name, tag number or status of a billed piece with `23514` "Billed pieces are frozen."; note, design, photos and version stay writable. EP-22's `assertPieceWritable` is the application guard. After a real sale, the owner and staff are refused on propose ("<tag> is not in stock, so it cannot be edited."), on apply ("<tag> is billed. Its weights are locked.", also with the token rule off) and on raise problem ("A closed piece cannot be stopped."); nothing is stored, audited or published. Built wording is "locked", the story's "frozen" is open for the owner (FU-EP22-02). The scrap request on a billed piece (AC3) is tested by EP-27: `test/scrap/request-scrap.test.ts` (S3 AC1) answers "<tag> is not in stock." and writes nothing. Not built here: the owner and staff test for it (FU-EP26-05).
## Web
`stock-out` (`components/stock/StockOut.tsx`, reads in `stock-out-queries.ts`) runs on the data layer, no `useStore`:
- A typed or scanned tag (trimmed, upper case, Enter) is read with `readPiece` and added only when found and `in_stock`. A repeat of a listed tag clears the field silently. The route param `pieceId` (from the drawer's "Add to a sale") preloads one row.
- The list is local and is never stored or reserved. Every tag on it is its own `readPiece` entry, so a `piece.billed` event refetches that row; a row that turns billed leaves the list, the total recalculates and the sold-by line shows.
- "Leaving the floor" and the footer come from an integer sum of stored units (`gramsToUnits`, `unitsToGrams`). `ValueSlot` stays and draws nothing while pricing is off.
- "Who sold it" lists `listSellers`, default the signed-in person, shown "RV · Rajesh Verma". Reference and invoice are plain inputs.
- "Take them out of stock" runs through `useAction` with its idempotency key. A refusal keeps the typed reference, invoice and seller and refetches every row, so a piece someone else took drops out. After a lost connection "Try again" resends with the same key. On success the list and form clear and the screen shows "Done. 2 pieces · 54.1900 g pure gold are out and locked. Tax invoice INV-2026-0855." from `readStockOut`.
- "Recently recorded" is `listStockOuts`; opening one shows `readStockOut`.
- The piece drawer shows "Add to a sale" for an `in_stock` piece, and "Billed · locked" with the tax invoice number for a billed one. There is no "Edit tag" button (EP-25).
- The staff and owner homes read `readStockOutToday` for "Gold out today" and "Pieces out today"; the server's four-decimal string is shown as sent. The rest of those two screens is still the prototype store (EP-31, EP-32).
The web tests render static markup, so a typed refusal is covered in two parts: the action's refusal and retry in the action controller, and the rows read again after it. Keeping the typed text and the typed-tag flow were also checked by hand in the lane-f run below.
## Live behaviour
`piece.billed` now also comes from `stockOut` (one per piece, to `role:staff` + `role:owner` except the actor, none to a karigar). The envelope has ids and versions only, so the other browser reads the piece again and gets `soldBy`. The event map sends `piece.billed` to `readPiece` (the named tag), `listPieces`, `readStockTotals`, `listStockOuts`, `readStockOut`, `readStockOutToday` and `readRailBadges`.
## Acceptance map
api tests are in `packages/api/test/`, web in `packages/web/src/`.
| Story | AC | Test file |
| --- | --- | --- |
| S1 store a stock-out | AC1–AC4 | `db/stock-out-schema.test.ts` |
| S1 | AC5 (`SO-109`, seeded rows join) | `db/seed.test.ts` |
| S2 one locked transaction | AC1–AC5 | `stock/stock-out.test.ts` |
| S3 already taken | AC1, AC2, AC4, AC5 | `stock/stock-out-concurrency.test.ts` |
| S3 | AC3 | `stock/stock-out.test.ts`, `components/stock/stock-out-screen.test.tsx` |
| S4 add by tag | AC1–AC3, AC5 | `components/stock/stock-out-screen.test.tsx`, `services/read-piece.test.ts` (case-insensitive) |
| S4 | AC4 | `components/stock/stock-screens.test.tsx` (drawer), lane-f run |
| S5 pure gold before confirming | AC1–AC3, AC5 | `components/stock/stock-out-screen.test.tsx` |
| S5 | AC4 | `stock/stock-out.test.ts` |
| S6 seller | AC1, AC2 | `components/stock/stock-out-screen.test.tsx` |
| S6 | AC1, AC3 (server) | `stock/list-sellers.test.ts` |
| S6 | AC2–AC5 (server) | `stock/stock-out.test.ts` |
| S7 reference, invoice, take out | AC1, AC5 | `components/stock/stock-out-screen.test.tsx` |
| S7 | AC2–AC5 | `stock/stock-out.test.ts` |
| S8 void open edits | AC1–AC4 | `stock/stock-out-void-edits.test.ts`, `stock/double-sell.test.ts` (A4) |
| S9 sale count | AC1–AC3 | `stock/stock-out.test.ts` |
| S9 | AC4 | `stock/stock-out-concurrency.test.ts` |
| S10 freeze | AC4 | `stock/billed-freeze.test.ts` |
| S10 | AC1, AC3 (problem; scrap request waits for EP-27) | `stock/stock-out-void-edits.test.ts` |
| S10 | AC2 | `components/stock/stock-screens.test.tsx` |
| S10 | AC3 (scrap request on a billed piece) | `scrap/request-scrap.test.ts` |
| S11 live | AC1–AC4 | `stock/stock-out-live.test.ts`, lane-f run |
| S11 | AC2, AC3 | `components/stock/stock-out-screen.test.tsx` |
| S12 audit | AC1–AC5 | `stock/stock-out.test.ts`, `audit/every-operation-audits.test.ts` |
| S13 today and records | AC1, AC3, AC4, AC5 | `stock/stock-out-reads.test.ts` |
| S13 | AC1, AC2 (home tiles) | `components/home/out-today.test.tsx` |
| S13 | AC2 | `stock/stock-out-live.test.ts`, lane-f run |
| S13 | AC4 (screen) | `components/stock/stock-out-screen.test.tsx` |
## Lane-f two-browser run
The automated check is `packages/api/test/stock/stock-out-live.test.ts` (two `LiveClient` browsers against the real app, every run). This section records the manual run in two real browsers on lane f (EP-26-S11 AC1, AC2; S13 AC2).
Setup, from the `ep26-stock-out` worktree (`LANE=f`: web 3006, api 4006, database `goldsmith_dev_f`):
```bash
LANE=f npm run db:reset && LANE=f npm run db:seed
LANE=f npm run db:dev-password -- "Rajesh Verma" counter-2026   # same for Deepak Rao and Sanjay Seth
LANE=f nohup npm run dev > /tmp/ep26-dev.log 2>&1 & echo $! > /tmp/ep26-dev.pid
# two isolated Chrome contexts on http://localhost:3006 (chrome-devtools), then:
kill $(cat /tmp/ep26-dev.pid); lsof -iTCP:3006 -iTCP:4006 -sTCP:LISTEN   # prints nothing
```
Run of 2 Dec 2026 (UTC), Chrome through chrome-devtools, two isolated contexts, times from the same machine clock (`Date.now()` in each page; a MutationObserver in Deepak's page):
| Step | What showed | Time |
| --- | --- | --- |
| Deepak signed in, `stock-out`, TAG-8841 and TAG-9040 added (typed " tag-8841 " and "TAG-9040"; Deepak typed his own reference and invoice) | "Antique Kundan Choker TAG-8841 · 22K · 9X82K1 41.5900 g", "Jadau Emerald Ring TAG-9040 · 18K · 8H33Z9 12.6000 g", "LEAVING THE FLOOR 54.1900 g · 2 pieces", footer "2 pieces · 54.1900 g pure gold · sold by Deepak" | |
| Rajesh: typed TAG-0000; TAG-8841 twice; TAG-9040; REF-2026-1182 and INV-2026-0855 | "No piece with that tag."; the repeat cleared the field with no error and left one row; footer "2 pieces · 54.1900 g pure gold · sold by Rajesh · INV-2026-0855" | |
| Rajesh pressed "Take them out of stock" (t0) | His screen: "Done. 2 pieces · 54.1900 g pure gold are out and locked. Tax invoice INV-2026-0855." | 112 ms after the press |
| Same, in Deepak's browser | TAG-9040 row replaced by "TAG-9040 was sold by Rajesh Verma just now." | 402 ms |
| Same | TAG-8841 row replaced by "TAG-8841 was sold by Rajesh Verma just now."; "LEAVING THE FLOOR" 0.0000 g, "pure gold · 0 pieces" | 407 ms |
| Same, read about 2 s later | Rail badge "Showroom stock 42" became 40; "Recently recorded" had "2 pieces · INV-2026-0855 Rajesh Verma · REF-2026-1182" at the top; Deepak's own reference and invoice were still in the fields | |
| Deepak's page reloaded, `Today` | "GOLD OUT TODAY … 266.5900 g" and "Pieces out today 13" (212.4000 g and 11 before, plus 54.1900 g and 2) | |
| Deepak's `Showroom stock` | "40 pieces you can sell · 1,793.0100 g pure gold on the floor", "Can sell · 40", "Billed · 25" (1,847.2000 g minus 54.1900 g) | |
| Deepak typed TAG-8841 | "TAG-8841 is not in stock." and his reference and invoice stayed | |
| Deepak listed TAG-8797, then a second request of his own session sold it (his actor is left out of the event, so his row stayed stale), then he pressed "Take them out of stock" | "TAG-8797 is already taken. It was billed a moment ago." shown 31 ms after the press; reference and invoice kept; the row was read again and replaced by "TAG-8797 was sold by Deepak Rao just now." | |
| Deepak opened TAG-8728 in the stock drawer and pressed "Add to a sale" | `stock-out` opened with TAG-8728 on the list, 119.5785 g | |
The seed has no race between two real people, so the refused sale used a stale row made by a second request of the same session; the server refusal and the screen's reaction are the real ones. The automated test `stock/stock-out-concurrency.test.ts` covers two different sellers racing for one piece.
Afterwards the dev server was stopped with `kill $(cat /tmp/ep26-dev.pid)`; `lsof -iTCP:3006 -iTCP:4006 -sTCP:LISTEN` printed nothing and no vite, tsx or concurrently process was left.

## Sell from an estimate
`stockOut` takes an optional `estimateId` (the estimate code, see [estimates.md](estimates.md)). It is the finance sale of an estimate and goes through the same finance gate as every stock-out. With it, the estimate is locked first (before the customer and the pieces); a `pending` estimate is refused ("<code> is not approved yet.") and a sold one is refused ("<code> is already sold."); a `customerId`, if sent, must equal the estimate's ("This sale goes to the customer on the estimate."); the customer for the sale is the estimate's; the entered tags must be exactly the estimate's pieces, no more and no fewer ("The sale must list exactly the pieces of <code>."). `estimateId` with `leadId` or with `approvalId` is refused. After the pieces are billed the estimate becomes `sold` with `stock_out_id` and `sold_at`, and one `estimate_sold` entry is written (entity type `estimate`, reference the stock-out code). A piece that left stock after the estimate was made refuses the whole sale with its usual sentence and the estimate stays `approved`. `readStockOut` returns `estimateId` (null for a sale without one). Pricing stays off in the stock-out: the money is only on the estimate. The screen: "From an approved estimate" on Stock-out lists the approved estimates; choosing one fills and locks the piece list, shows the estimate ID and the approval ID, and sends only `estimateId` (no customer, lead or memo). The sale button waits until every piece of the estimate is in stock. See "Screens" in [estimates.md](estimates.md). Tests: `packages/api/test/estimates/estimate-stock-out.test.ts`, `packages/web/src/components/stock/stock-out-screen.test.tsx`.
## Sell from a memo (EP-46)
`stockOut` takes an optional `approvalId` (the memo code). With it, the memo is locked, the customer is the memo's (a `customerId` must equal it), each tag must be an `out` line of the memo, and after billing the lines become `sold` and the memo closes when settled. `approvalId` with `leadId` is refused. Without it, an on-approval piece is refused. See [on-approval.md](on-approval.md).
