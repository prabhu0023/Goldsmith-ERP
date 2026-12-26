# Touch estimates
Wholesale estimates priced by touch. Sales makes an estimate for an existing customer from in-stock pieces, a second person approves it, and finance sells it through `stockOut` with the estimate code. Customer terms (touch add-ons and stone rates) are in [customers.md](customers.md). The operations of the api: the "Estimates" section of [api.md](api.md). The sale: "Sell from an estimate" in [stock-out.md](stock-out.md). The screens are in the "Screens" section below.
"Approval" in this repo already means the on-approval memo ([on-approval.md](on-approval.md)). Everything here is named `estimate*`; the estimate's own approval record is `estimate_approvals`, code `EA-YYYY-NNN`.
## Rules
- **Touch** of a piece is its purity's fineness divided by 10, held as basis points of a percent: fineness 916 is 9160 (91.6), 750 is 7500. The purity comes from `pieces.purity_id`, else from the `purities` row whose `label` equals `pieces.purity`. If neither resolves the estimate is refused: "<tag> has no purity set, so its touch is unknown."
- **Add-on** is the customer's figure for the piece's category (customer terms). **Charged touch** is touch plus add-on: 91.6 + 7.4 = 99; 75 + 7.4 = 82.4. A piece with no category, or a customer with no figure for its category, gets add-on 0 and `addOnSource: 'none'` and the estimate is still made. A stored figure of 0 is `addOnSource: 'customer'`.
- **Net weight** is gross units minus stone units (stone units already include wax). **Fine gold** units are `floor((net_units * charged_bp + 5000) / 10000)`: half-up to four decimals (units of 0.0001 g). `FINE_GOLD_DECIMALS = 4` is one constant, not a setting. 70.8200 g net at 99 is 70.1118 g.
- **Totals** are integer sums of the rounded line figures, never a recomputation from the total net weight.
- **Stone amount** is one row per stone inclusion of the piece with weight above 0: `floor((weight_units * rate_paise + 5000) / 10000)` paise, with the customer's rate for that stone type in paise per gram. A line's stone amount is the sum of its rows. Wax has no stone type and no rate. A used stone type with no customer rate refuses the estimate with one sentence naming the customer and every missing type ("Set <customer>'s rate for Ruby and Emerald on the customer record before making this estimate.") and stores nothing. A stored rate of 0 counts as entered.
- **Hallmark charge** is 25.00 (`HALLMARK_CHARGE_PAISE = 2500`) for every piece with a HUID, for every customer. Not a setting.
- **Snapshot.** Every figure is stored on the line when the estimate is made (touch, add-on and its source, charged touch, weights, fine gold, the stone rows with their rates and amounts, the hallmark charge, plus the tag, name, category name, HUID and purity label). Later edits to the customer, the lists or the piece never change an estimate. There is no edit, reject or cancel of an estimate.
- **Who.** Create: the owner or a staff member in the `sales` team (the handler answers others with "Only the sales team or the owner can make an estimate."). Approve: any active owner or staff member except the person who made it; a karigar cannot. Read and list: staff and owner. Sell: the owner or a finance-team staff member, through `stockOut`.
- **Statuses:** `pending` (made), `approved` (a second person approved), `sold` (billed through a stock-out). One estimate maps to one stock-out and so to one invoice number.
- Money crosses the contract as a two-decimal text ("5397.00"), touch as points ("99", "82.4"), weights as four-decimal gram texts. No contract field name ends in `INR` or is called `price`.
## Operations
Four operations in `packages/shared/src/contract/estimates-contract.ts`, handlers in `packages/api/src/estimates/`, all `shopFloor` in `OPERATION_RULES`.
| Operation | Input | Result |
| --- | --- | --- |
| `createEstimate` | `{ customerId, tagNos, note? }` strict | `{ ok, id: 'EST-2026-001' }` |
| `approveEstimate` | `{ estimateId }` | `{ ok, approvalId: 'EA-2026-001' }` |
| `listEstimates` | `{ status?, customerId?, cursor?, pageSize? }` | a page, newest first, with maker, customer, piece count, `fineGold` total and `stockOutId` |
| `readEstimate` | `{ estimateId }` | the sheet: header, `approval { code, by, at } \| null`, `stockOut { id, invoiceNo } \| null`, lines (`touch`, `addOn`, `addOnSource`, `chargedTouch`, `fineGold`, `stones [{ type, weightG, rate, amount }]`, `stoneAmount`, `hallmarkCharge`) and totals |
`createEstimate` order: refuse an empty list and a blank customer; the sales-team check; lock the customer; resolve each tag once (case-insensitive, in the order entered) and lock the pieces for share in tag order (an unknown tag is `not_found`); refuse the first piece not in stock; refuse a piece with no purity; read the customer's terms; refuse once for every missing stone rate; build the lines with `buildEstimateLine` (`packages/shared/src/domain/estimate-rules.ts`); store the estimate and lines with the code from `nextCode`; write `estimate_created`. Any refusal writes nothing.
`approveEstimate` locks the estimate, refuses a status other than `pending` ("<code> is already approved." or "<code> is already sold."), refuses its maker ("You made this estimate, so someone else has to approve it."), inserts the approval row, sets the status `approved` and writes `estimate_approved`.
## Screens
Four routes, all in `packages/web/src/components/estimates/`, in the rail for staff and the owner as **Estimates** (after On approval). A karigar opens none of them.
| Route | Screen | What it does |
| --- | --- | --- |
| `estimates` | `EstimatesList` | One row per estimate, newest first, under the Pending, Approved and Sold chips. The "Make an estimate" button shows to the owner and to the sales team. |
| `estimate-new` | `EstimateNew` | 1 Customer (search an existing one), 2 Pieces (a tag typed or scanned, or "Add a set": every in-stock piece of an open set, read with `readSet`; pieces not in stock are named as left out), a totals strip, "Save estimate". The server's refusal (including the missing-stone-rate sentence) shows above the button and the form keeps what was typed. Staff outside the sales team see the sales sentence and no form. |
| `estimate-view` (`estimateId`) | `EstimateView`, `EstimateSheet` | The sheet: SI NO, tag, product, G.WT, stones with weights, NET WT, CALC (charged touch, with touch + add-on under it), PURE (fine gold), ST AMT (rupees), HUID. Totals: gross, stone, net, total fine gold in grams, stone amount, "HM pcs n x 25" with the charge. A line whose customer has no add-on figure says "no add-on set". Approved and sold estimates show the estimate ID and the approval ID; a sold one also its stock-out and invoice. |
| `estimate-print` (`estimateId`) | `EstimatePrint` | A4 or A5 preview and Print button, as the memo print. The page has the shop name (the session's), the IDs, customer, table, totals and two signature lines. No WhatsApp send. |
The **Approve this estimate** button shows to anyone but the maker; the maker sees "Someone else has to approve this estimate." The estimate read names its maker, not an id, so the screen compares names; the server refuses the maker whatever the screen shows.
Money prints as plain two-decimal numbers with "rupees" in the column hint and the totals labels, never with a currency sign, and not through `ValueSlot` (the `currency-sweep` test checks every screen).
**Stock-out** gains "From an approved estimate": a picker of the approved estimates. Choosing one fills the list with its pieces and locks it (no scan field, no remove), shows the estimate ID and the approval ID, takes the customer from the estimate and sends only `estimateId` with the seller, reference and invoice number. After the sale the screen shows the stock-out and the estimate as sold. The Stock-out screen and rail item are for the finance team and the owner (see [stock-out.md](stock-out.md)).
Tests: `estimates-list.test.tsx`, `estimate-new.test.tsx`, `estimate-view.test.tsx`, `estimate-print.test.tsx` beside the screens, `stock-out-screen.test.tsx` for the picker, `nav.test.ts` for the rail, `currency-sweep.test.tsx` for the money rule.
## Tables (migration `20261225T1728_estimates.sql`)
- `estimates`: code, customer, status (`pending`, `approved`, `sold`), note, `created_by`, `stock_out_id`, `sold_at`, version. A check ties the status `sold` to a stock-out and a sale time; `estimates_shop_stock_out` is unique on `(shop_id, stock_out_id)`.
- `estimate_lines`: one line per piece and position, the snapshot columns, `stones` (jsonb) and the money in paise.
- `estimate_approvals`: code `EA-YYYY-NNN`, `estimate_id` unique, `approved_by`, `approved_at`.
- Audit kinds `estimate_created`, `estimate_approved`, `estimate_sold` and entity type `estimate`. The audit entries hold codes, tags and the fine gold total, no customer name or phone.
## Sentences
`ESTIMATE_MESSAGES` in `estimate-rules.ts`: "Add the pieces for the estimate.", "Pick the customer this estimate is for.", "<tag> is not in stock.", the no-purity and missing-rate sentences above, "<code> is not approved yet.", "<code> is already sold.", "The sale must list exactly the pieces of <code>.", "An estimate sale cannot also be for a lead.", "An estimate sale cannot also be for a memo.", "This sale goes to the customer on the estimate."
## Acceptance map
| Rule | Test |
| --- | --- |
| 22K at 7.4 gives touch 91.6, charged 99, fine gold 70.1118 g; 18K gives 82.4 | `packages/api/test/estimates/create-estimate.test.ts`, `packages/shared/test/estimate-rules.test.ts` |
| Two categories on one estimate use their own figures; no category or no figure gives add-on 0 and source `none` | `create-estimate.test.ts` |
| A missing stone rate refuses once and stores nothing; a rate of 0 is accepted | `create-estimate.test.ts` |
| Stone amounts 5397.00 and 2816.00, hallmark 25.00 per HUID piece, totals as sums of rounded lines, half-up rounding | `create-estimate.test.ts`, `estimate-rules.test.ts` |
| The snapshot does not change when the customer's figures change | `create-estimate.test.ts` |
| The maker cannot approve, another owner or staff can, a karigar cannot, a second approval is refused | `approve-estimate.test.ts` |
| The sale bills exactly the estimate's pieces, marks it sold, refuses a second sale, a pending estimate, wrong tags, non-finance staff, a lead or a memo | `estimate-stock-out.test.ts` |
| List and read, paging, filters, shop scoping | `list-read-estimate.test.ts`, `permissions/shop-scoping.test.ts` |
| Tables, checks, unique stock-out, audit kinds | `packages/api/test/db/estimate-schema.test.ts` |
## Known limits
- Purities and stone types are not seeded in production. An estimate needs each piece's purity and a rate for every stone type used; the shop must have those lists first.
- Selling the pieces of a set through an estimate leaves the set rows `open`, exactly as selling a set member alone does today.
- An estimate nobody approves stays `pending`; there is no reject, edit or cancel.
