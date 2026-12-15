# Stock and piece lifecycle (EP-22)
Epic: [docs/epics/EP-22-stock-and-piece-lifecycle.md](../epics/EP-22-stock-and-piece-lifecycle.md). Stories and status lines: [docs/stories/EP-22-stories.md](../stories/EP-22-stories.md). Operations and their inputs: the "Stock (EP-22)" section of [api.md](api.md); live events: [live.md](live.md).
## The six states
A piece is in one of six states (`pieces.status`, `PIECE_STATES` in `packages/shared/src/domain/piece-lifecycle.ts`). Words on screen: Draft, With the owner, Stopped, In stock (the card says "In showcase"), Billed, Scrapped.
| From | May go to |
| --- | --- |
| `draft` | `with_owner`, `in_stock`, `stopped` |
| `with_owner` | `in_stock`, `draft`, `scrapped` |
| `in_stock` | `billed`, `scrapped`, `stopped`, `with_owner` (a scrap request, EP-27; `prev_status` stays empty, see [scrap.md](scrap.md)) |
| `stopped` | its `prev_status` only (the state it was stopped from) |
| `billed` | nothing |
| `scrapped` | nothing |
Every move goes through one function, `updatePieceState(tx, ctx, { tagNos, to, expectedVersions?, reason?, operation, stockOutId?, actor? })` in `packages/api/src/stock/update-piece-state.ts`. It locks the pieces `for update` in tag order, checks the table **before** the version (so of 20 sales of one piece at once, one wins and 19 get "already taken"), then the version (`conflict`, 409), sets the fields, inserts a `piece_state_transitions` row, writes one `piece_state_changed` audit entry per piece and emits the live events inside the transaction (outbox, published after commit). It is an internal function, not a contract operation. No other code may write `pieces.status`: `packages/api/test/stock/status-writers.test.ts` scans `src/` (only `src/stock/`, the `draft` insert of `saveTag` and the seed are allowed). There is no database trigger for the table.
Field rules: `in_stock_at` is set on entering `in_stock` only when it is null (a stopped piece cleared back keeps its date); `sold_at` and `stock_out_id` are set on `billed`; `prev_status` is set on entering `stopped` and cleared on leaving it.
A move to `billed` or `scrapped` also voids the piece's open edit proposal in the same transaction (`voidOpenEdits`, EP-25-S11): the proposal becomes `void` with reason `sold` or `scrapped`, its open token is burnt and one `edit_voided` entry is written. An operation that can move a piece to `billed` or `scrapped` therefore declares `edit_voided` among its audit kinds (the fixtures `sellPiece` and `movePieceState` do). See [edits.md](edits.md).

Other epics call `updatePieceState` (FU-EP22-07): EP-23 release and mismatch stop, EP-24 raise and clear a problem, EP-26 the sale, EP-27 scrap. Until EP-23 lands, tests seed released pieces and use the test-only fixture operations `sellPiece`, `movePieceState` and `writePieceWeights` (`packages/api/test/support/fixture-operations.ts`).
**Weight freeze.** `assertPieceWritable({ tagNo, status }, fields)` in `packages/api/src/stock/piece-guards.ts` refuses gross, stone, tag number and state writes on a billed or scrapped piece, and weight writes on a stopped one; no role overrides it. EP-25 (edits) must call it (FU-EP22-03).
## Sentences
All are `rule_refused` (422). Proposed wording, for owner review (FU-EP22-02):
- "<tag> cannot go from <From> to <To>."
- "<tag> is already taken. It was billed a moment ago."
- "<tag> is stopped. Only the owner can clear it."
- "<tag> is billed. Its weights are locked."
- "<tag> is scrapped."
## Operations
- `listPieces` `{ cursor?, pageSize?, filter: 'can_sell' | 'with_qc' | 'billed', q? }`: piece cards and the shop-wide chip counts (`canSell`, `withQc`, `soldOut`, `billed`; they ignore `q`). Search: tag number and HUID by their end ignoring case, name and collection by `ilike` contains (`%` and `_` literal). No trigram index (FU-EP22-06).
- `readStockTotals` `{}`: in-stock count and pure gold (gross minus stones, integer units summed, shown with 4 decimals).
- `listSoldOutDesigns` `{ cursor?, pageSize? }`: designs that have been in stock and have none in stock now (`SOLD_OUT_SQL` of EP-15), with the last tag, asks and the maker of the latest piece for "Order another from <name>".
- `readPiece` gains the drawer facts: pure gold, days in stock (Asia/Kolkata days; to the sale for a billed piece), maker, parcel, design, reorder count, seller, photos, applied edits and the state history.
All four are staff and owner (`shopFloor`), not audited.
## Live events
`piece.billed` (now to `role:staff` + `role:owner` except the actor), and the four G26 events accepted by the user (Q2): `parcel.released` (once per parcel per transition, entity the parcel), `piece.scrapped`, `problem.raised` (entering `stopped`) and `problem.cleared` (leaving it), all to `role:staff` + `role:owner`. Only `updatePieceState` emits them; EP-23 adds no release event of its own. A piece entering stock with no parcel emits no `parcel.released`; an EP-27 scrap declined for a parcel piece does emit it, and a decline of a piece with no parcel emits no `parcel.released`; EP-27's own `scrap.requested` and `scrap.declined` announce a request and a decline (FU-EP27-04). The envelope carries ids and versions only; the seller's name reaches the other browser through the `readPiece` refetch (FU-EP22-04). The web event map is `packages/web/src/query/event-query-map.ts`.
## Web
`stock` (`ShowroomStock.tsx`) and its drawer (`PieceDrawer.tsx`) read the server through `stock-queries.ts`: header from `readStockTotals`, chips Can sell, With QC, Sold out and Billed with server counts, 300 ms debounced search, "Show more" paging, the Sold out list with "Order another" opening the wired order copy. The drawer's "Edit tag" opens `edit-propose` (EP-25, [edits.md](edits.md)) and its Edit history reads `listPieceEditHistory`. "Add to a sale" is shown for an in-stock piece and opens `stock-out` (EP-26, [stock-out.md](stock-out.md)); a billed piece shows "Billed · locked" and its tax invoice number. "Ask to scrap" is shown for an in-stock piece to staff and the owner and opens a dialog (EP-27, [scrap.md](scrap.md)); a parked piece shows who asked and that it cannot be sold. Buttons for flows of later epics are not shown.
## Decisions
- "With QC" counts `draft`, `with_owner` and `stopped` (`WITH_QC_STATES`, Q1: the planner's recommendation, reversible; FU-EP22-01 asks the owner to confirm).
- A piece stays sellable while an edit proposal is open (A4, BR-22-6).
- The ageing alert is EP-32 (G5, FU-057); the drawer shows days in stock only.
- The "N inclusions" line of the weight breakdown is not shown: nothing writes or reads `piece_inclusions` yet (FU-EP15-02). EP-22-S5 is Partial on that clause.
- The migration runner has no down migrations; EP-22-S1 AC4 "can be rolled back" is by restore (EP-38).
## Acceptance map
api tests are in `packages/api/test/`, shared in `packages/shared/test/`, web in `packages/web/src/`.
| Story | Tests |
| --- | --- |
| S1 schema | `db/piece-lifecycle-schema.test.ts` (AC1–AC6), `db/seed.test.ts` (AC4, AC5), `stock/transition-table.test.ts` (AC6) |
| S2 transition table | `piece-lifecycle.test.ts` (shared), `stock/transition-table.test.ts` (AC1–AC4), `stock/status-writers.test.ts` (AC5) |
| S3 in-stock list | `stock/list-pieces.test.ts` (AC1–AC5), `stock/stock-performance.test.ts` (AC4, 5,000 pieces), `components/stock/stock-screens.test.tsx` (AC1, AC5) |
| S4 search | `stock/list-pieces.test.ts` (AC1–AC3, AC5), `stock/stock-performance.test.ts` (AC4), `stock-screens.test.tsx` (AC5) |
| S5 piece facts | `stock/read-piece-facts.test.ts` (AC1–AC5), `services/read-piece.test.ts`, `stock-screens.test.tsx` (AC1, AC3, AC5); inclusions clause of AC3 not built |
| S6 already taken | `stock/double-sell.test.ts` (AC1–AC5; AC4 the seller's name through the `readPiece` refetch, FU-EP22-04), `piece-lifecycle.test.ts` (shared), `stock/live-stock.test.ts` (second sale) |
| S7 live billing | `stock/live-stock.test.ts` (AC1, AC3, AC4), `stock-screens.test.tsx` (AC1, AC2, AC5), lane-a run below |
| S8 freeze | `stock/freeze.test.ts` (AC1–AC3), `stock/transition-table.test.ts` (AC4), `stock/live-stock.test.ts` (AC3, AC4), `stock-screens.test.tsx` (AC3) |
| S9 sold out | `stock/sold-out-list.test.ts` (AC1, AC2, AC4, AC5), `stock/live-stock.test.ts` (AC2, AC4), `stock-screens.test.tsx` (AC3) |
| S10 pure gold | `stock/stock-totals.test.ts` (AC1–AC5), `stock/live-stock.test.ts` (AC2), `stock-screens.test.tsx` (AC1, AC2) |
| S11 audit | `stock/transition-audit.test.ts` (AC1–AC5), `stock-screens.test.tsx` (AC4) |
| EP-07-S2 AC5, S11 AC4, S12 AC1 | `stock-screens.test.tsx`, `stock/live-stock.test.ts`, `live/two-clients.test.ts` |

## Lane-a two-browser run

The automated two-client check is `packages/api/test/stock/live-stock.test.ts` (two `LiveClient` browsers against the real app, every run). This section records the manual run in two real browsers on lane a (EP-22-S7 AC1, AC2, AC4, S10 AC2; EP-07-S11 AC4, S12 AC1).

Setup, from the `ep22-stock` worktree (`LANE=a`: web 3001, api 4001, database `goldsmith_dev_a`):

```bash
npm run db:reset && npm run db:seed
npm run db:dev-password -- "Rajesh Verma" counter-2026
npm run db:dev-password -- "Deepak Rao" counter-2026
npm run db:dev-password -- "Sanjay Seth" counter-2026
npm run dev
# Sign in Deepak and the owner with curl (cookie jars), then give the seed a design (FU-070: it has none):
curl -s -c /tmp/deepak.jar -X POST localhost:4001/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"+91 98410 22222","password":"counter-2026"}'
curl -s -c /tmp/sanjay.jar -X POST localhost:4001/api/auth/signIn -H 'content-type: application/json' \
  -d '{"phone":"+91 98410 33333","password":"counter-2026"}'
curl -s -b /tmp/sanjay.jar -X POST localhost:4001/api/ops/createDesign -H 'content-type: application/json' \
  -H 'Idempotency-Key: run-1' -d '{"name":"Peacock Ruby Pendant","categoryId":"CAT-009","styleId":"STY-005"}'   # DS-001
curl -s -b /tmp/sanjay.jar -X POST localhost:4001/api/ops/setPieceDesign -H 'content-type: application/json' \
  -H 'Idempotency-Key: run-2' -d '{"tagNo":"TAG-7914","designId":"DS-001","version":1}'
```

Two isolated Chrome contexts (no shared cookies or storage) on http://localhost:3001: Rajesh Verma in one and Deepak Rao in the other, each signed in and on `stock`. Pieces are billed through the dev-only route `POST /api/dev/stock/transition` (outside production only, staff or owner, runs Update Piece state with operation `dev_transition`) with Deepak's cookie, because the sale screen was EP-26 and had not shipped (the dev route still stands in for the other transitions; the sale itself is now `stockOut`):

```bash
curl -s -b /tmp/deepak.jar -X POST localhost:4001/api/dev/stock/transition \
  -H 'content-type: application/json' -d '{"tagNo":"TAG-8841","to":"billed"}'
```

Run of 2 Dec 2026 (UTC), Chrome through chrome-devtools, times from the same machine clock (the page's `Date.now()` from a MutationObserver, the shell's before the curl):

| Step | What Rajesh's browser showed | Time |
| --- | --- | --- |
| Opened `stock` | "42 pieces you can sell · 1,847.2000 g pure gold on the floor"; chips "Can sell · 42", "With QC · 27", "Sold out · 1", "Billed · 23"; no prototype notice | |
| Opened TAG-8841 | "PURE GOLD IN THIS PIECE 41.5900 g", "48.6500 g on the scale, minus 7.0600 g of stones, pearls and lac", "In showcase · 13 days old", "BIS hallmark 9X82K1", "Made by Mahesh Soni (KG-02)", "Came in with BATCH-2026-041", "Days in stock 13 days" | |
| Deepak billed TAG-8841 (curl sent 20:03:40.410, answered 20:03:40.475) | TAG-8841 left the Can sell list; chips "Can sell · 41", "Billed · 24" | 404 ms after the request was sent |
| Same | The open drawer read "Billed · locked" and "Sold by Deepak Rao just now" | 420 ms |
| Same, a moment later | Header "41 pieces you can sell · 1,805.6100 g pure gold on the floor" | under 1 s |
| Rajesh's page set offline (DevTools network "Offline"); Deepak billed TAG-8797 and TAG-8728 | Banner "You are offline. What you see may be out of date. Changes need the server."; both cards still shown | |
| Network back | Banner cleared at 20:08:29.370; both cards gone 36 ms later; "Can sell · 39", "Billed · 26", "39 pieces you can sell · 1,659.0591 g pure gold on the floor" | |
| Sold out chip | "Peacock Ruby Pendant", "TAG-7914 · 22K · Antique", "Sold out", "Order another from Mahesh" (no "Asked for": the seed has no lead for DS-001) | |
| Order another from Mahesh | The wired order copy opened with "Reorder of design DS-001. Weights are typed fresh, never copied." | |

Deepak's own browser kept TAG-8841 and "Can sell · 42": the event is not sent to the person who caused it (EP-07-S11 AC4), and a sale made in his browser takes its result from the API answer. The curl billing was outside his browser, so nothing refetched there. The DevTools offline switch also sets `navigator.onLine` to false, so the banner said "You are offline" rather than "Reconnecting…"; the automated test covers the "Reconnecting…" path with a cut stream.

## On approval (EP-46)
A seventh state, `on_approval`, sits between `in_stock` and `billed`. Allowed moves: `in_stock -> on_approval`, `on_approval -> in_stock` (a return) and `on_approval -> billed` (a memo sale). Every other path refuses the piece through the transition table or its `in_stock` filter, and `assertPieceWritable` locks the weights. A design is not sold out while one of its pieces is on approval. See [on-approval.md](on-approval.md).
