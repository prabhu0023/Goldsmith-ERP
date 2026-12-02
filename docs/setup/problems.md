# Stop the line (EP-24)

Anyone can raise a problem on a parcel, a job or a piece, and the target stops until the owner clears it (BR-24-1). Mismatch stops are EP-23 ([match-gate.md](match-gate.md)); this page covers stops raised by a person. Stories: [EP-24 stories](../stories/EP-24-stories.md). Epic: [EP-24](../epics/EP-24-stop-the-line.md).

## Operations

All in `packages/shared/src/contract/problems-contract.ts`; handlers in `packages/api/src/problems/`.

| Operation | Kind | Who | Input | Result |
| --- | --- | --- | --- | --- |
| `raiseProblem` | create | everyone; a karigar only on an own job | `{ targetKind: 'parcel' \| 'job' \| 'piece', targetId, text }` | `{ ok, id }` (the `PR-NNN` code) |
| `clearProblem` | command | owner only | `{ problemId }` | `{ ok }` |
| `listOpenProblems` | list | everyone, scoped by role | `{ cursor?, pageSize? }` | a page of `problemView`, oldest first |
| `readProblemsOn` | read | everyone, scoped by role | `{ targetKind, targetId }` | `{ ok, problems: problemView[] }`, oldest first |

`targetId` is the parcel code, the job code or the tag number. `problemView` is `{ id, targetKind, targetId, text, raisedByName, raisedByRole, raisedAt, title }`: `raisedAt` is UTC (ISO) and screens show it in Asia/Kolkata; `title` is `problemCardTitle` ("Vijay Kumar stopped his own job MO-2026-118", "Rajesh Verma stopped BATCH-2026-044").

Scoping of the reads: the owner sees every problem; staff see parcel and piece problems (a job target is `forbidden`); a karigar sees problems on his own jobs (a parcel or piece is `forbidden`, another karigar's job is `not_found`, an unlinked karigar gets an empty page).

EP-20's job-only `raiseProblem` moved here; the karigar phone's request `{ targetKind: 'job', targetId, text }` is unchanged.

## Sentences

In `packages/shared/src/domain/problems.ts` (`PROBLEM_MESSAGES`, `STOP_THE_LINE_WORDS`):

- "Say what is wrong." (`validation` on `text`: fewer than 3 characters once trimmed)
- "A closed piece cannot be stopped." (a billed or scrapped piece)
- "Only the owner can clear a problem." (`clearProblem` for anyone else)
- "A karigar can only work on their own jobs." (a karigar on a parcel or a piece)
- "This parcel is stopped. Only the owner can start it again.", "This job is stopped. Only the owner can start it again.", "This piece is stopped. Only the owner can start it again." (every move on a stopped target, S2)
- "This parcel has already been released." (a raise on a released parcel)

The staff composer uses mockup 13's words: "Stop the line · <target>", "Nothing moves until the owner clears it", "What is wrong?", "Tell the owner", "Cancel". The karigar phone keeps EP-20's "Raise a problem / Send the problem" (FU-EP24-07).

## Freeze and restore

Raise, per target:

- **Parcel:** `status 'stopped'`, `stopped_at = coalesce(stopped_at, now)`; the pieces are not touched. A parcel already stopped (a mismatch, or another problem) keeps its first `stopped_at`.
- **Job:** `stopped = true` in the transaction that stores the problem. A cancelled or handed-over job is refused.
- **Piece:** `updatePieceState(… to 'stopped', operation 'problem_raised')`, which keeps `prev_status`. A second problem on a stopped piece changes no piece field.

Clear restores only when no other problem stays open on the target (S10):

- **Piece:** `updatePieceState` back to `prev_status` (operation `problem_cleared`). A parcel's piece locks the parcel first. A piece stopped `with_owner` whose parcel has reopened since (an owner re-check that weighed up) missed the reopen's move, so it then follows it to `draft` (operation `parcel_reopen`); otherwise the parcel's release, which moves `draft` pieces, would leave it out of stock.
- **Job:** `stopped = false`.
- **Parcel:** the verdict is worked out again (`evaluateLocked`). A mismatch, or a parcel the owner sent back, stays `stopped`; otherwise the parcel goes back to `open` and its pieces `with_owner → draft` (as EP-23's reopen).

A problem already cleared is a no-op: `{ ok: true }`, no audit entry, no event.

Guards on a stopped target (S2) besides the existing parcel and job checks: `updateTag`'s re-check path is refused while a raised problem is open; `updateTag`, `qcTick`, `sendTagBack` and `ownerRecheckTag` refuse a stopped piece; release and accept-loss refuse a parcel holding a stopped piece; `cancelJob` refuses a stopped job. `packages/api/test/problems/stopped-guard.test.ts` walks the contract and fails for any target-keyed create or command that is neither guarded nor listed as exempt with a reason.

## Lock order

Every raise and clear locks the target row first (`lockParcel`, `loadJobForUpdate` / `loadJobInScope`, `lockPiece`), then takes the next `PR` code or locks the problem row `for update`. A raise therefore serialises against a release, a sale, a job step and another raise on the same target (S14), and two clears of one problem give one clear and one no-op.

## Events

Published after commit through the outbox; envelopes carry ids and versions only ([live.md](live.md)).

| Target | Raise | Clear |
| --- | --- | --- |
| Parcel | `parcel.stopped`, payload `{ reason: 'raised', problemId }`; owners get the `parcel_problem` notice | `parcel.problem_cleared`, payload `{ problemId, openProblems, status }`; no notice |
| Job | `karigar_job.status_changed`, payload `{ reason: 'stopped', problemId }`; owners get `job_stopped` | `karigar_job.status_changed`, payload `{ reason: 'cleared', problemId, openProblems }`; no notice |
| Piece | `problem.raised`, payload `{ problemId }` (from `updatePieceState`, or emitted directly for a second problem on a stopped piece) | `problem.cleared`, payload `{ problemId, openProblems }` (from `updatePieceState` when the piece goes back, else emitted directly) |

The events carry ids and counts only, not the raiser's name, role, text or time (S11): screens refetch `readProblemsOn` and `listOpenProblems` for those, as the live envelope rule asks (FU-EP22-04).

On the web (`packages/web/src/query/event-query-map.ts`) all five topics refetch `readProblemsOn` and `listOpenProblems`, so banners and the owner's cards follow within the live delay.

## Audit

- Raise: `problem_raised`, entity the problem code, `ref` the target, before the target's state, after `{ targetKind, targetId, text, <state after> }`. A piece raise also writes `piece_state_changed`.
- Clear: `problem_cleared`, `reason` "Raised by <name>: <text>", before `{ problem: 'open', … }`, after `{ problem: 'cleared', …, openProblems }`. A piece restore also writes `piece_state_changed`.
- The audit group `problems` lists both kinds. A refused raise or clear writes nothing; an audit failure rolls the raise back.

## Web

`packages/web/src/components/problems/`:

- `problem-queries.ts`: `problemsOnQuery`, `OPEN_PROBLEMS_PAGED`, `raiseProblemAction`, `clearProblemAction`.
- `StopTheLine.tsx`: the staff composer. A refusal shows the server's sentence and keeps the text.
- `ProblemBanner.tsx`: the open problems on one target, "Stopped: <text>", "<name> · <Role> · <time IST>". Only the owner gets "Clear it and start again".
- `OpenProblemCards.tsx`: the owner's cards (title, quoted text, "Raised from the bench 08:40" / "Raised 08:40", "Clear it and start again").

Wired on `parcel-match` (banner, and "Stop the line" until released), `parcel-clear` (banner above "Clear the raised problem first."), `parcel-tag` (banner only), the `stock` piece drawer (banner, and "Stop the line" unless billed or scrapped), the karigar job sheet (banner under the stopped sentence, no clear button) and the prototype `decisions` screen ("Nothing moves until you answer", FU-EP24-06).

## Decisions

User decisions: G15 no (the whole parcel stops); audit per piece for exact release; a sent-back parcel's pieces go back to draft; staff → owner escalation after 4 hours for late leads, staff warned first; owner-only settings; WhatsApp quiet hours 21:00–09:00 IST. G26 accepted through EP-22 (`problem.raised`, `problem.cleared`); the parcel half is `parcel.problem_cleared`.

Open questions of epic section 17, not built and kept as follow-ups:

- Withdrawal by the raiser: only the owner clears (FU-EP24-01).
- Channel and staff-first for a raised stop: the EP-11 rules stay as they are; a piece stop sends no notice (FU-EP24-02).
- Category and photo on a problem (FU-EP24-03).
- A reason when clearing (FU-EP24-04).
- G22: problem text is kept as typed in `problems` and in the audit log (FU-EP24-05).

## Acceptance map

| Epic AC | Story AC | Test |
| --- | --- | --- |
| 1. Staff stops 044 → stopped, tag/release refused, owner card ≤ 1 s | S3 AC1, S2 AC1, S11 AC1, AC2 | `test/problems/raise-parcel.test.ts` "S3 AC1"; `stopped-guard.test.ts` "S2 AC1"; `raise-live.test.ts` "S11 AC1", "S11 AC2" (live freeze ≤ 1000 ms) |
| 2. Vijay stops MO-2026-118 → three actions refused | S5 AC1, AC2, S2 AC2 | `raise-job.test.ts` "S5 AC1", "S5 AC2"; `stopped-guard.test.ts` "S2 AC2" |
| 3. Karigar on another's job refused | S6 AC1 | `raise-job.test.ts` "S6 AC1" |
| 4. Staff clear refused; owner clear → in_stock, audit names raiser, text, owner | S9 AC1, S13 AC2 | `clear.test.ts` "S9 AC1"; `clear-audit.test.ts` "S13 AC2" |
| 5. Two problems on a job: stays stopped until the second clear | S10 AC1 | `keep-stopped.test.ts` "S10 AC1" |
| 6. Billed piece → "A closed piece cannot be stopped." | S7 AC1 | `raise-piece.test.ts` "S7 AC1" |
| Live unfreeze ≤ 1 s | S12 AC1–AC3 | `clear-live.test.ts` |
| Screens: composer, banner (owner-only clear), cards | S3, S4, S8, S9 | `packages/web/src/components/problems/problems.test.tsx`; `parcel-match.test.tsx`, `parcel-clear.test.tsx`, `stock-screens.test.tsx`, `job-sheet.test.tsx` "EP-24" cases; `query/live-bridge.test.ts` "EP-24-S11, S12" |

Api test paths are under `packages/api/`.
