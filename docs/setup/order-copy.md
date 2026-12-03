# Order copy and karigar jobs (EP-19)

An order copy is the brief and targets sent to a karigar. Sending it creates a karigar job (`MO-2026-NNN`) and its order copy (`OC-2026-NNN`), and issues the gold from the metal pool, all in one transaction. The job then moves `sent` → `accepted` → `on_bench` → `ready` → `handed_over`. A job in `sent` can be cancelled. The settlement against the karigar's allowance is made per job when its parcel is released.

Code: `packages/shared/src/contract/jobs-contract.ts`, `packages/shared/src/domain/karigar-jobs.ts`, `packages/api/src/karigar-jobs/`, `packages/web/src/components/jobs/`. Migration: `packages/api/migrations/20261201T1812_ep19_order_copy_and_jobs.sql`.

## Operations

`jobId` is the job code, `karigarId` the karigar code (`KG-01`). List entries and designs go by their codes (`PUR-002`, `STY-001`, `CAT-003`, `DS-014`). Weights cross as four-decimal gram strings and are stored as integer units of 0.0001 g. Dates are Asia/Kolkata calendar dates (`YYYY-MM-DD`). No result carries a lead, customer or money field.

| Operation | Kind | Who | What it does | Audit kind |
| --- | --- | --- | --- | --- |
| `createOrderCopyAndJob` | create | staff, owner | Checks the input, locks the pool, checks the karigar is active, resolves purity, style, category and design, checks each reference image, writes the job and its order copy (allowance copied from the karigar), posts the `issued` entry through `postIssue`, attaches the images, audits and emits. Answers `{ ok, id: <MO code> }`. | `order_copy_job_created`, `file_attached` |
| `readJob` | read | staff, owner | The desk shape of one job: targets, gold issued, allowance, dates, days over, version. | none |
| `readSuggestedGold` | read | staff, owner | qty × target gross × (10,000 + allowance bp) ÷ 10,000, rounded half up. A hint only. | none |
| `acceptJob` | command | everyone | `sent` → `accepted` with the confirmed date. | `job_accepted` |
| `startJob` | command | everyone | `accepted` → `on_bench`, optional bench note. | `job_started` |
| `markJobReady` | command | everyone | `on_bench` → `ready`, optional bench note. | `job_marked_ready` |
| `readJobTracker` | read | staff, owner | Open jobs in the lanes `sent`, `accepted`, `on_bench`, `ready`, plus `overdue` (late jobs, worst first). Optional `karigarId` filter. | none |
| `readOverdueJobs` | read | staff, owner | `{ count, jobs: [{ id, karigar, overdueDays, reminded }] }`, worst first. | none |
| `cancelJob` | command | staff, owner | A job in `sent` only: the gold issued, less earlier returns, goes back in one `returned` entry with cause `job_cancelled`. | `job_cancelled` |
| `readJobSettlement` | read | owner | The settlement figures of one settled job. | none |
| `readReorderDraft` | read | staff, owner | A draft from a sold-out design: the design, its category and style, and the maker of its latest piece if still active. No weights. Stores nothing. | none |

A karigar calling `acceptJob`, `startJob` or `markJobReady` may move only their own job; another karigar's job answers `not_found`. The karigar reads jobs through `listMyJobs` and `readMyJob` (EP-05-S3), which now also carry the brief, targets, tolerance, agreed date, days over, version and `cancelledAt` (a cancelled job keeps status `sent`, so the karigar app reads this field), and a reference image from the job's order copy. Their `dueDate` and `confirmedDate` are shop dates (YYYY-MM-DD), as in `readJob`.

### Internal functions (no contract operation)

- `handOverJob(tx, ctx, { jobCode, parcelCode })` in `packages/api/src/karigar-jobs/hand-over-job.ts`: `ready` → `handed_over` with the parcel. It must run inside the caller's transaction. The EP-20 `handOver` operation (`packages/api/src/karigar-portal/hand-over.ts`) calls it after making the parcel; the karigar presses it on the phone, and staff or the owner may press "Handed over" on the job tracker for the karigar (EP-20 user answer 3). It now also sets `handed_over_at`, and it allows an `on_bench` job whose parcel was sent back (EP-20-S7). See [karigar-portal.md](karigar-portal.md).
- `settleJob(tx, ctx, jobCode)` in `packages/api/src/karigar-jobs/settle-job.ts`: inside the parcel release of EP-23. It locks the pool and the job, takes net returned from the job's pieces in that parcel, returns from `pool_entries`, the allowance from `order_copies.allowance_bp` (the karigar's current allowance for a job with no order copy), and writes one `job_settlements` row and `job_settled`. A second settle is refused with "This job is already settled."; a job with no parcel throws.

Both are tested with a test caller (`packages/api/test/karigar-jobs/job-transitions.test.ts`, `settle.test.ts`).

## Rules and sentences

Sentences are in `JOB_MESSAGES` (`packages/shared/src/domain/karigar-jobs.ts`).

- Title required: "Say what the piece is." Brief required (up to 1,000 characters): "Write the brief the karigar will read." Quantity a whole number from 1: "How many pieces? Enter a whole number."
- Target gross above zero: "Enter the weight the finished piece should have." Target net above zero: "Enter the gold inside the finished piece, after stones, in grams." Net above gross: "The gold inside cannot be more than the whole piece."
- No karigar: "Pick who makes it." An inactive karigar gets the EP-16 sentence "<name> is no longer active. Pick another karigar."
- Gold issued negative: "Gold issued cannot be negative." Zero is refused by `postIssue`. Empty is `validation` on `goldIssuedG`. Above the pool balance: `pool_insufficient` and nothing is stored.
- Due date before today: "Pick a due date from today on." Confirmed date before today: "Pick a date from today on."
- State order: "This job has already been accepted.", "Accept the job first.", "Mark it as being worked on first.", "Mark the job ready before handing it over.". A stopped job: "This job is stopped. Only the owner can start it again." A cancelled job: "This job was cancelled."
- Cancel: "This job is already cancelled.", "A job that has been handed over cannot be cancelled.", "A job the karigar has accepted cannot be cancelled." The reason is 3 to 500 characters.
- Reorder of a design that is not sold out: "<design> still has pieces in stock." An unknown design: "Pick a design from the list."
- Settlement: "Only the owner can see a job settlement."
- A job is open when it is not handed over and not cancelled. The pool's gold with karigars, the scorecard's open jobs, the deactivation check, the rail badges and the overdue job all use this.
- Every move takes the job's `version`; a stale one is a `conflict`.
- Weights are typed by hand (D9). Nothing pre-fills a weight from a design, category or piece (BR-19-8).

## Decisions (user answer "1a 2a 3b 4a")

- **1a, allowance change:** "New jobs only. Jobs already sent keep the allowance they were sent with." `order_copies.allowance_bp` is copied from the karigar at send and never changed.
- **2a, cancel after accepted:** "Cancelling is not allowed." Only a job in `sent` can be cancelled.
- **3b, staff move a job for the karigar:** "Staff or the owner can record those steps for the karigar." The audit actor is whoever pressed the button.
- **4a, settlement:** "Per job, when the parcel is released." This is reconciliation B, per job. The exact-match check (reconciliation A) stays in EP-23. Whether the loss is booked against the karigar was not answered; nothing is booked and the flag is readable by the owner only (follow-up in `docs/followups.md`).

## Web screens

- `order-copy` (`components/jobs/OrderCopyPage.tsx`): with no params, the empty builder. With `designId`, a reorder draft from `readReorderDraft`. With `leadId` and `lineNo` (EP-30-S5), `LeadOrderCopy`: it reads `readLeadRouting` and `readLead`, starts the form from the line (title, "{name} · {style}. ", quantity, approximate weight, due date three days before `neededBy`) and sends `leadId`, `lineNo` and the lead's photos as `referenceImageFileIds`; on success it opens `lead-convert` with `{ leadId, sent }`. A line already routed shows "That line has already been routed.". Pickers are `PurityPicker`, `StylePicker`, `CategoryPicker` and `KarigarPicker`. The gold hint comes from `readSuggestedGold` and is never copied into the gold field. The pool balance line and the "The metal pool holds … g." warning come from `readPoolBalance`. There is no "Add a photo" yet: no web upload client exists.
- `job-tracker` (`components/jobs/JobTracker.tsx`, rail item "Karigar jobs" for staff and the owner): the lanes, a karigar filter, the step buttons ("Accepted, date set", "On the bench", "Ready") and "Cancel" on `sent` cards.
- `OverdueJobsCard` (`components/jobs/OverdueJobsCard.tsx`) under Running late on the prototype `decisions` page, with "See tracker".
- `karigar_job.status_changed` refetches `readJob`, `readJobTracker`, `readOverdueJobs` and `readJobSettlement` (`query/event-query-map.ts`). The event carries ids and the version only.

## Acceptance-criteria map

Api tests are under `packages/api/test/karigar-jobs/` unless named otherwise; web tests under `packages/web/src/components/jobs/`.

| Story | Test |
| --- | --- |
| S1 storage | `packages/api/test/db/order-copy-schema.test.ts` |
| S2 issue and create in one transaction | `create-order-copy.test.ts` (AC1 to AC5, concurrency) |
| S3 order copy without a lead | `create-order-copy.test.ts` (server rules, images); `order-copy.test.tsx` (AC1, AC3, AC4, AC5). AC2 "Add a photo" is not built. |
| S4 karigar, due date, suggested gold | `suggested-gold.test.ts`; `create-order-copy.test.ts` (AC2 to AC4); `order-copy.test.tsx` (AC1, AC2, AC4, AC5) |
| S5 karigar receives the job | `job-read.test.ts`; `packages/api/test/permissions/karigar-scope.test.ts` |
| S6 state order and stopped guard | `job-transitions.test.ts`; `packages/shared/test/karigar-jobs.test.ts` |
| S7 live job changes | `job-live.test.ts`; `packages/web/src/query/event-query-map.test.ts` |
| S8 tracker | `tracker.test.ts` (AC1 to AC5); `job-tracker.test.tsx` (AC1 to AC3, AC5) |
| S9 overdue flag and reminder | `packages/api/test/jobs/karigar-overdue.test.ts` |
| S10 overdue on Decisions | `overdue.test.ts` (AC1, AC4, AC5); `overdue-card.test.tsx` (AC1, AC2, AC4); AC3 through `event-query-map.test.ts` |
| S11 cancel | `cancel.test.ts` |
| S12 settlement | `settle.test.ts`; `packages/shared/test/karigar-jobs.test.ts` |
| S13 reorder draft | `reorder.test.ts`; `order-copy.test.tsx` (AC1, AC2, AC4) |
| S14 audit | `job-audit.test.ts`; `packages/api/test/audit/every-operation-audits.test.ts` |
