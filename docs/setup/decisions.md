# Decisions, the owner's home (EP-32)
Decisions shows the owner only what nobody else may do: cards for what is stopped or waiting on him, what is running late, what went through without him today, the rules behind the alerts, where the gold is, the karigars worst first and the gold sitting too long. Stories: [EP-32 stories](../stories/EP-32-stories.md). Epic: [EP-32](../epics/EP-32-owner-decisions-home.md). Follow-ups: FU-EP32-01 to FU-EP32-05 in [followups.md](../followups.md).
Code:
- Shared rules: `packages/shared/src/domain/decisions-home.ts` (card kinds, blocks, routes, wording, the card builders) and the contract `packages/shared/src/contract/decisions-contract.ts`.
- Server: `packages/api/src/decisions/` (`read-owner-queue.ts`, `queue-queries.ts`, `scrap-seam.ts`, `read-went-through-today.ts`, `read-gold-locations.ts`, `list-karigars-worst-first.ts`, `read-ageing-alert.ts`).
- Screen: `packages/web/src/components/home/OwnerDecisions.tsx` and `decisions-queries.ts`, wired at route `decisions` in `components/registry.tsx`. Under the header an at-a-glance row (`OwnerSnapshot.tsx`) shows five tiles. Each is a button that opens its page and each shows only once its main read has data: needs you (`readOwnerQueue`, a donut of stopped and late; it jumps to the queue on the page); stock on hand (`readGoldLocations` and `readAgeingAlert`, pure gold in grams split into showroom, aged and with karigars; opens Showroom stock); sold and lost enquiries (`listStockOuts` and the lead entries of `listAuditEntries`, pieces sold and enquiries lost this week; opens Stock-out); lead conversion (`listLeads`, `readLateLeads` and `listAuditEntries`, a donut of leads won against lost this week with the leads waiting for a reply and the late ones; opens Leads); jobs due this week (`readJobTracker`, a strip of an Earlier cell and Monday to Sunday with a count per day and the overdue ones in red; opens Karigar jobs). This week is Monday to Sunday in Asia/Kolkata, from the server clock, and sales and leads count from Monday 00:00. A lead is won when a line was sold from stock or sent to a karigar (`lead_sold_from_stock`, `line_routed_make`) and lost on `lead_lost`; a lead counts once, by its newest entry. One page of 200 entries is read, and a busier week shows counts with a plus and no percent. Stock is in grams because no read holds a gold rate or a value. A stock-out here is a sale; nothing records an enquiry the shop could not supply, so the tile counts leads lost instead. The aged-pieces list stays reachable through Melt and remake in the ageing alert. Then come the queue and the ageing alert, then a glance block (gold with a share-by-place bar, went through with icon counters, karigars with a loss bar); each card has an icon for its kind. The charts are small SVG and CSS primitives in `components/ui` (`Donut`, `SegmentBar`, `BulletBar`, `IconBadge`) with the figures in `home/decision-figures.ts`; every picture carries its words as text. The detail lines, extra karigars and the rules panel are behind closed disclosures. Trends and history (gold movement over days, loss over time) need new reads and are not built.
- No migration and no audit kind: every operation is a read.
## Operations
All five are reads, owner only (`ownerOnly`, sentence "Only the owner can see the Decisions screen."); staff and karigar get `forbidden`. None takes an input. Weights are four-decimal gram strings made from integer sums; no result has a money field or a rating.
| Operation | Result |
| --- | --- |
| `readOwnerQueue` | `{ ok, cards, blockingCount, lateCount, total }` |
| `readWentThroughToday` | `{ ok, date, parcels: { count, pieceCount, pureGoldG, codes }, piecesOut, piecesOutGoldG, wishesSent }` |
| `readGoldLocations` | `{ ok, floor, withKarigars, pool, outToday }` |
| `listKarigarsWorstFirst` | `{ ok, total, unmeasured, over, inside }` |
| `readAgeingAlert` | `{ ok, alert }`; `alert` is null when no threshold is set or nothing is older |
Clearing a problem, saving a rule and every other write uses the operation that already owns it (`clearProblem`, `setSetting`); the screen adds no write and no new read operation: the snapshot also uses `listStockOuts`, `listLeads`, `readLateLeads`, `readJobTracker` and `listAuditEntries` (leads group), which already exist.
## Cards and order
A card is `{ key, kind, block, title, detail, note, action: { label, route, params }, problemId }`. `note` is a second line or null. `problemId` is set only on `problem` cards (the "Clear it and start again" button). `route` is one of `parcel-clear`, `edit-apply`, `scrap-decision`, `leads`, `karigars`, `job-tracker`, `stock`. "See tracker" opens `job-tracker`, whose Overdue lane shows the late jobs (EP-19-S10 AC2); the EP-32 stories say `karigars` (FU-EP32-06).
| Order | Kind | Block | One card per | Key | Button opens |
| --- | --- | --- | --- | --- | --- |
| 1 | `parcel_mismatch` | blocking | stopped parcel with a mismatch, no resolution and no open problem of its own | parcel code | `parcel-clear` `{ parcelId }` |
| 2 | `problem` | blocking | open raised problem | problem code | a parcel: `parcel-clear`; a piece: `stock` `{ pieceId }` (tag no); a job: `karigars` `{ karigarId }` |
| 3 | `edits` | blocking | all open proposals (`proposed`, `token_sent`) | `edits` | `edit-apply` |
| 4 | `scrap` | blocking | all pending scrap requests | `scrap` | `scrap-decision` |
| 5 | `late_leads` | late | all leads past the SLA | `late_leads` | `leads` |
| 6 | `overdue_jobs` | late | all jobs past their agreed date | `overdue_jobs` | `karigars` |
Mismatch cards are ordered by `stopped_at` then code, problem cards by `raised_at` then code. A parcel that matched and was released has no card; it is counted under "Went through without you today". The ageing alert is not a card: it is not in the badge or in `blockingCount`.
The badge is the existing `readRailBadges` `decisions` count (`ownerDecisionCount` in `packages/shared/src/domain/rail-badge-rules.ts`) and equals the queue `total`: each mismatch and each problem counts 1, and the edits, scrap, late-leads and overdue-jobs cards count 1 each. `queue-parity.test.ts` ties the two.
## Readings
Choices the stories leave open, made so existing behaviour keeps working. FU-EP32-05 lists the ones the owner should review.
1. **Order and keys:** as in the table above.
2. **Card shape:** the superset of S1 AC2 above. Every card has an action. A job problem opens `karigars` with the karigar's code; a parcel problem opens `parcel-clear`; a piece problem opens `stock`.
3. **Counting:** as `ownerDecisionCount`; a parity test asserts it.
4. **Mismatch card:** the measured pure gold is the net of the parcel's non-scrapped pieces, the expected is the net of its weighings (the sums `readVerdict` uses). The gap is the stored `gap_net_units`: "short" below 0, "over" above. "Pieces frozen" counts non-scrapped pieces. The average is the last six released gaps of that karigar (`released_at` newest first, absolute values), integer mean rounded half up to whole mg. A karigar with no released parcel has no note. The count is "six" in words up to ten and digits above; one parcel reads "His last parcel averaged".
5. **Edits card:** oldest first, three named, then "and N more". A weight decrease reads "Rajesh wants 40 mg off TAG-8841"; a weight increase reads "wants the gross weight changed" and any other field "Deepak wants the stone count changed on TAG-9012"; no other wording is invented. The proposer is shown by first name.
6. **Scrap card:** `scrap_requests.status = 'pending'` (the stories' "requested" is the prototype word; main stores `pending`). Days in stock are Asia/Kolkata calendar days from `pieces.in_stock_at`; pure gold is gross minus stones in integer units; "asked by" is the first name.
7. **Problem card:** the detail is the text in quotes. The note is the raised-by line, plus " · due today" when the job's agreed date (confirmed, else due) is today in Kolkata, plus " · a karigar can stop the line too" when a karigar raised it.
8. **Went through today:** `parcels.status = 'released'`, `released_at` on today's Kolkata day, `resolution is distinct from 'loss_accepted'`. Pieces are the parcel's non-scrapped pieces; pure gold is the integer net sum. Pieces out and gold out come from `readStockOutToday`; wishes sent from `listSentWishes.todayCount`.
9. **Gold locations:** floor from `readStockTotals`, karigars and pool from `readCustodySummary`, past-date jobs from `readOverdueJobs.count`, out today from `readStockOutToday`. Each is called as a handler inside one transaction, so the figures cannot drift from their own screens. "Metal lost this month" is not shown (S9 AC5).
10. **Karigars worst first:** over is an active karigar whose metal loss is above the allowance, sorted by loss minus allowance (`compareDirectory`, `packages/api/src/karigars/list-karigars.ts`). Inside is an active karigar with a measured loss at or below the allowance. A karigar with no finished job is in neither list and is counted in `unmeasured`; the screen does not show them. A deactivated karigar with no open jobs is not listed. `total` counts every karigar.
11. **Ageing:** days in stock are Kolkata calendar days from `in_stock_at`; a piece counts when the days are more than the threshold. "Mostly <style>" is the style with the most aged pieces (ties by style name; pieces without a style are ignored; with none, the phrase is left out). The threshold is `ageingThresholdDays` (one global number, empty at first, no default).
12. **Rules panel wording:** the existing sentence "Nothing for you to set. Every item tagged, and gross, stone and net all agree within what the scales can explain, or I see it." stays.
13. **Header:** exactly the S2 AC2 sentence, with no name appended.
14. **Shared files:** the new code sits in new files so the shared files (`contract.ts`, `permissions.ts`, `services/index.ts`, `registry.tsx`, `event-query-map.ts`, `check-store-usage.mjs`) take one or two added lines each.
## Seams
- **Scrap source:** `packages/api/src/decisions/scrap-seam.ts` (`listPendingScrap`) counts and names the `scrap_requests` rows that are `pending`; EP-27's `requestScrap` creates them and `scrap-decision` is the real screen. The api tests insert rows directly (`addScrapRequest`) and close them with `decideScrapRequest`, which sets the decision columns the EP-27 check needs. FU-EP32-01 is closed.
- **Routes that are not wired yet:** `isWiredRoute(route)` in `packages/web/src/components/registry.tsx`. The ageing buttons show only when their route is wired. "Melt and remake" opens `scrap-decision` with `pick=aged` (the EP-27-S9 pick list, every aged piece oldest first) and shows. "Push on WhatsApp" opens `broadcast` (EP-34 wired it, closing FU-EP32-02) and passes the alert's `pieceIds` only as the sign to start a draft; the server picks the pieces. The scrap card's "Decide" opens the real `scrap-decision` list of pending requests.
## Live events
The event map `packages/web/src/query/event-query-map.ts` refetches the five reads (`REAL_READS`) on these events: `parcel.stopped`, `parcel.released`, `parcel.problem_cleared`, `problem.raised`, `problem.cleared`, `edit.proposed`, `edit.applied`, `lead.alert`, `karigar_job.status_changed`, `metal_pool.changed`, `piece.billed`, `piece.scrapped`, `settings.changed`. `readOwnerQueue` is refetched on each of them that can change a card, and `readRailBadges` carries the badge. The owner's stream resumes with `since` after a cut and the reads are fetched again (`refetch_all` refetches everything).
A piece scrapped from `scrap-decision` (EP-27-S10) sends `piece.scrapped`, which refetches the queue, the gold locations and the ageing alert. Missing, so the screen waits for the next refetch (FU-EP32-04): a scrap request and a decline (EP-27 sends no event for them, FU-EP27-05), a job passing its agreed date (time based) and a wish sent. A saved SLA reaches the queue through `settings.changed`, not through the action's own refetch.
## Acceptance map
| Story | Where it is tested |
| --- | --- |
| S1 queue on the server | `packages/api/test/decisions/queue-shape.test.ts`, `queue-parity.test.ts`, `queue-performance.test.ts`; `packages/shared/test/decisions-home.test.ts` |
| S2 land on Decisions | `packages/shared/test/decisions-home.test.ts` "headline and date (S2)"; `packages/web/src/components/home/owner-decisions.test.tsx` "EP-32-S2" |
| S3 mismatch cards and average | `queue-mismatch.test.ts`; `decisions-home.test.ts` "average gap (S3 AC2)", "mismatch card (S3)"; `owner-decisions.test.tsx` "EP-32-S3" |
| S4 problem cards and clear | `queue-problems.test.ts`; `decisions-home.test.ts` "problem card (S4)"; `owner-decisions.test.tsx` "EP-32-S4" |
| S5 edits and scrap cards | `queue-edits-scrap.test.ts`; `decisions-home.test.ts` "edits and scrap cards (S5)"; `owner-decisions.test.tsx` "EP-32-S5" |
| S6 late leads and overdue jobs | `queue-late.test.ts`; `decisions-home.test.ts` "running late cards (S6)"; `owner-decisions.test.tsx` "EP-32-S6" |
| S7 went through today | `went-through.test.ts`; `decisions-home.test.ts` "went through today (S7)"; `owner-decisions.test.tsx` "EP-32-S7" |
| S8 rules panel | `packages/api/test/settings/set-setting.test.ts` (staff refused); `queue-late.test.ts` "AC4"; `owner-decisions.test.tsx` "EP-32-S8" |
| S9 where the gold is | `gold-locations.test.ts`; `owner-decisions.test.tsx` "EP-32-S9" |
| S10 karigars worst first (Partial) | `karigars-worst-first.test.ts`; `owner-decisions.test.tsx` "EP-32-S10" |
| S11 ageing alert (Partial: "Melt and remake" opens the EP-27-S9 pick list; "Push on WhatsApp" is wired by EP-34) | `ageing.test.ts`; `decisions-home.test.ts` "ageing card (S11)"; `owner-decisions.test.tsx` "EP-32-S11" |
| S12 live badge and cards (Partial) | `decisions-live.test.ts` (two sessions, one live stream); `queue-parity.test.ts`; `owner-decisions.test.tsx` "EP-32-S12"; `packages/web/src/query/event-query-map.test.ts` |
| S13 owner only | `owner-only.test.ts` |
All paths under `packages/api/test/decisions/` unless written in full.
| Epic AC | Test |
| --- | --- |
| 1. 044 stopped 138 mg short: mismatch card, `parcel-clear`, badge counts it | `queue-mismatch.test.ts` "AC4"; `decisions-live.test.ts` |
| 2. A matched and released parcel appears only under "went through" | `queue-shape.test.ts` "AC4"; `went-through.test.ts` "AC1" |
| 3. Rajesh proposes an edit: the edits card within about 1 s | `decisions-live.test.ts` "Rajesh proposes an edit" |
| 4. Staff updating the SLA hours is refused | `packages/api/test/settings/set-setting.test.ts` "EP-13-S2 AC1" |
| 5. 6 pieces with 196.4 g pure gold past the threshold: the ageing alert | `ageing.test.ts` "AC1" |
| 6. Nothing waiting: empty states and a badge of 0 | `queue-parity.test.ts` "an empty shop"; `owner-decisions.test.tsx` "FR-32-15" |
## Live two-client test
`decisions-live.test.ts` runs the owner on one live stream, and Rajesh Verma and Deepak Rao on their own signed-in sessions, against the real app on port 0 (the pattern of `test/live/two-clients.test.ts` and `test/edits/live-edits.test.ts`). It covers an edit proposal (event, edits card, badge +1 within about 1 s), a mismatch stop (card, badge +1), a raised problem cleared by the owner (card gone, badge down), a stock-out by Deepak (`piece.billed`, floor gold down by the piece's pure gold, pieces out +1), the owner's stream cut during a stop and resumed (the stop is replayed and the queue has the card), and staff having no `decisions` badge. It needs no dev server and no browser, so the manual two-browser run in [web-data.md](web-data.md) is covered by this test.

## On approval cards (EP-46)
Two new card kinds. `approval_return`: one blocking red card per memo with a held line, action Decide (opens the memo). `approval_overdue`: one red late card for overdue memos, action See memos. The rail counts `approvalReturns` (one per memo with a held line, in the blocking count) and `overdueApprovals` (1 in the late block when any memo is overdue).
