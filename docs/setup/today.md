# Staff Today home (EP-31)

The first screen staff see after sign-in: what needs them now, three start tiles, the showcase figures, today's birthdays and anniversaries, and a piece search. The screen only reads; no write and no audit entry exists here. Stories: [EP-31 stories](../stories/EP-31-stories.md). Epic: [EP-31](../epics/EP-31-staff-today-home.md).

## Operations
All four are in `packages/shared/src/contract/today-contract.ts`, kind `read`, rule `shopFloor` (staff and owner; a karigar gets `forbidden` and no data). Handlers are in `packages/api/src/today/`. Every query is scoped by the caller's shop. No result holds a price, an amount or a phone number.
| Operation | Input | Result |
| --- | --- | --- |
| `readTodayCards` | `{}` | `{ ok, cards: [{ key, kind, tone, title, detail, action: { label, route, params } \| null }] }`, already ranked |
| `readShowcaseFigures` | `{}` | `{ ok, pureGoldOnFloorG, sellableCount, heldBackCount, piecesOutTodayCount, goldOutTodayG }`; the two gold figures are four-decimal gram strings, the counts integers |
| `listWishesDueToday` | `{}` | `{ ok, count, items: [{ customerId, name, group, occasion, line }] }` |
| `findPieceByTerm` | `{ term }` (trimmed, 1 to 64 characters) | `{ ok, piece: { tagNo, name, status, grossG, stoneG, pureGoldG } \| null }` |

The owner reads the same cards as staff (S1 AC4). `readShowcaseFigures` counts `in_stock` pieces for the floor and the sellable count, `draft`, `with_owner` and `stopped` pieces (`WITH_QC_STATES`) for "held back", and billed pieces for "out today". `listWishesDueToday` wraps EP-33's `listWishesQueue` handler: it keeps rows for today whose action is not `sent` and drops the phone, the dates and the consent text. `findPieceByTerm` runs one statement: exact tag (any case), then exact HUID (any case), then name contains (`%` and `_` in the term are literal), ordered by match kind, `tag_no`, `id`; every piece status is searched.

## Card kinds, tones and tiers
Kinds (`TODAY_CARD_KINDS` in `packages/shared/src/domain/today-home.ts`): `parcel_mismatch`, `parcel_problem`, `job_problem`, `piece_problem`, `parcel_unweighed`, `parcel_untagged`, `parcel_ready`, `lead_sla`, `more_leads`. Tones: `stop`, `wait`, `gold`. Action routes (`TODAY_ACTION_ROUTES`): `parcel-match`, `parcel-arrival`, `parcel-tag`, `lead-review`, `lead-convert`, `leads`, `stock`. No card opens `parcel-clear` or any owner-only route.

Card keys: the parcel code, the problem code (`PR-nnn`) for a job or piece problem, the lead code (`LD-...`), or `more-leads`.

Order, decided by the owner on 2026-12-03 (leads first). `TODAY_CARD_TIERS` is the one constant to change if the rule changes:
1. `lead_sla` cards.
2. `more_leads`.
3. `parcel_mismatch` and `parcel_problem`.
4. `job_problem` and `piece_problem`.
5. `parcel_unweighed`, `parcel_untagged` and `parcel_ready`.

Inside a tier the oldest comes first (`since`, which is the lead's arrival for a lead, so the most overdue lead leads), and the key breaks a tie. The server ranks; the browser never sorts. `since` is internal and is not in the response.

## Readings
The stories leave these open. They were chosen so existing behaviour keeps working.
1. A parcel gets a card when `status = 'open'`, or `'stopped'` with no resolution. A stopped parcel with an open `parcel` problem is `parcel_problem`; otherwise with verdict `mismatch` it is `parcel_mismatch`; otherwise it has no card (the same split as `readRailBadges.mismatched_parcels`).
2. A parcel's problem is shown once, as the parcel card. Open problems on jobs and pieces make `job_problem` and `piece_problem` cards for staff and owner alike. A job card has no action (S4 AC3 names none), so `action` is `null`.
3. "Pieces held back" on a mismatch card is the parcel's pieces that are not `scrapped`.
4. Relative times use `agoWords` ("20 minutes ago", "7 hours ago", "1 day ago"), which floors minutes, hours and days. They are as of the read; every live event refetches. A null raiser name shows "Someone" and a null lead customer "A customer".
5. A late lead's detail ends "The owner has been told." This is `leadSla`'s own wording. With `staff_then_owner` the owner is told 240 minutes after the staff notice, so the sentence can run ahead of that notice (FU-EP31-05).
6. Search: the name hit is the first by `tag_no`, then `id`. All statuses are searched.
7. "Message" on a wish row opens `wishes`. The line is "<group> · last bought <piece>" for one named purchase, "<group> · N purchases" (singular "1 purchase") otherwise, and the group alone with no purchase.
8. A lead gets a card while it is running with 2 hours or less left (hours rounded up), or when it is late. Leads that are being worked, converted or lost never get a card. Three lead cards show; the rest fold into one "N more leads" card. The window is `LEAD_CARD_WINDOW_HOURS` and the cap `LEAD_CARD_CAP`.

## Seams
- **Lead "Work it" (S6, FU-EP31-01).** The route is the one constant `LEAD_WORK_ROUTE`, now `leads` with `leadId`: the inbox opens that lead's drawer. EP-30-S3 sets it to `lead-convert` when that screen reads server leads. "Check it" for a lead that needs a glance opens `lead-review`.
- **Sell a piece tile (S7).** The tile opens `stock-out`, the real EP-26 screen. The other two tiles (`parcel-arrival`, `customer-new`) are wired.
- **Gold out today (S8, FU-EP31-04).** "Out today" is `pieces.status = 'billed'` with `sold_at` from midnight in Asia/Kolkata to the server's now. It lives in `pieces-out-today.ts` and feeds two fields of `readShowcaseFigures`. The screen shows EP-26-S13's `readStockOutToday` for the gold-out card and the "Pieces out today" stat (a dash until it answers); the two reads are not yet checked against each other.
- **S6 AC5 wording.** The story says a lead with 3 hours left at an 8 h limit "now shows as past the limit" when the limit becomes 6 h. The timer counts clock hours, so that lead (5 hours old) has 1 hour left at 6 h and gets a "close to the 6 h limit" card. A lead 7 hours old is past the limit at 6 h. `cards-leads.test.ts` asserts the real behaviour.
- **S11 AC3 numbers.** The story's "9 to 8 pieces untagged" is 5, 4, 3 in the live test, because the seeded kit is 7 of 12 tagged.

## Live events
`packages/web/src/query/event-query-map.ts`:
- `readTodayCards` refetches on `lead.alert`, `parcel.handed_over`, `parcel.stopped`, `parcel.released`, `parcel.problem_cleared`, `problem.raised`, `problem.cleared`, `karigar_job.status_changed`, `piece.billed`, `settings.changed` and `tag.saved`.
- `readShowcaseFigures` refetches on `piece.billed`, `edit.applied`, `parcel.released`, `piece.scrapped`, `problem.raised`, `problem.cleared`, `parcel.stopped`, `parcel.problem_cleared` and `tag.saved`.
- `listWishesDueToday` refetches only after the user's own `sendWishes`. A 9 am auto-send raises no event, so an open Today shows the old list until its next refetch or a reconnect (FU-EP31-05).

`parcel.stopped` (for staff) and `tag.saved` reach a browser only on the channel `parcel:<code>`. Today therefore follows the channel of each parcel card it shows with `followParcelChannel`, once per parcel, at most 50 (the stream's limit; FU-EP31-03, FU-EP21-03). The follow list is `parcelsToFollow(cards)` in `home/today-queries.ts`, and the subscription effect is keyed on the joined list. The screen also calls `useRefetchWhenBack` for the cards, the figures and the wishes, so a returning tab or a reconnect reads them again.

## Web
`packages/web/src/components/home/`:
- `today-queries.ts`: `cardsQuery`, `figuresQuery`, `wishesDueQuery`, `parcelsToFollow`, `START_TILES`, and the pure search helpers `searchStep` and `searchOutcome`.
- `StaffToday.tsx`: the screen, on the EP-08 data layer (no `store/*` import). Cards, figures and wishes each sit in their own `QueryBoundary`. The headings are "Needs you now · N" and "Say happy birthday · N" (drawn in capitals by CSS). The empty sentence shows only when the cards read has not failed. The greeting and the long date use Asia/Kolkata (`shopGreeting`, `shopLongDate`).
- Search is not a cached query: the screen calls `findPieceByTerm` through the query provider's api, because a cached one-shot would go stale and could not navigate. The button is an `ActionButton`, so it is disabled offline. An empty box opens `stock` with no piece, a hit opens `stock` with `pieceId`, and no hit shows "Nothing in the book matches that." until the next keystroke.
- The "Gold out today" card and the showcase section share one figures read; a failed read shows its error in both.
- Click targets of tiles and cards cannot be tested in the web package (no DOM test library). The tile routes are the `START_TILES` constant, tested directly.

## Acceptance map
Api test paths are under `packages/api/test/today/`, web under `packages/web/src/components/home/`, shared under `packages/shared/test/`.
| Story | Test |
| --- | --- |
| S1 AC1 to AC4, rule (no money or phone) | `cards-rank.test.ts` "S1 AC1 and S2 AC3", "S1 AC2", "S1 AC3", "S1 AC4", "S1 rule" |
| S1 AC5 (40 parcels, 60 leads, 10 problems under 2 s) | `cards-performance.test.ts` |
| S2 AC1 to AC5 | `cards-rank.test.ts` "S2 AC1, AC3, AC4"; `today-home.test.ts` (shared) "EP-31-S2 the card order (leads first)" |
| S3 AC1 to AC5 | `staff-today.test.tsx` "landing and the heading (EP-31-S3)"; `today-home.test.ts` (shared) greeting and date cases |
| S4 AC1 to AC5 | `cards-stops.test.ts` "AC1" to "AC5"; `today-home.test.ts` (shared) "S4 AC1" to "S4 AC4" |
| S5 AC1 to AC5 | `cards-parcels.test.ts` "AC1" to "AC5"; `today-home.test.ts` (shared) "S5" |
| S6 AC1 to AC5 (server) | `cards-leads.test.ts` "AC1" to "AC5" |
| S7 AC1 to AC5 | `staff-today.test.tsx` "start tiles (EP-31-S7)" |
| S8 AC1 to AC5 | `showcase-figures.test.ts` "AC1" to "AC5"; `staff-today.test.tsx` "showcase figures (EP-31-S8)" |
| S9 AC1 to AC5 | `wishes-due.test.ts` "AC1" to "AC5"; `staff-today.test.tsx` "birthdays and anniversaries (EP-31-S9)" |
| S10 AC1 to AC5 | `find-piece.test.ts` "AC1" to "AC4"; `staff-today.test.tsx` "search (EP-31-S10)" |
| S11 AC1 to AC5 | `today-live.test.ts` "S11 AC1" to "S11 AC5"; `staff-today.test.tsx` "live follow (EP-31-S11)" |
| S12 AC1 to AC4 | `staff-today.test.tsx` "S12 AC1, AC4", "S3 AC4" (a failed read is not the empty state) |
| Permissions and manifests | `packages/shared/test/permissions.test.ts`; api `test/permissions`, operation-coverage and validation-matrix manifests |

## Decisions and open questions
User decision (2026-12-03): leads first. The lead timer counts clock hours, staff are warned first and the owner after 240 minutes, weights stay integer units, only the owner changes settings.

Open questions of the epic, built with defaults and kept as follow-ups (FU-EP31-05): A3, the window before the SLA is 2 hours; no dismiss or snooze on a card; G21, no notification centre and no route for one.
