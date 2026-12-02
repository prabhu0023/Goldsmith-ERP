# Karigar portal (EP-20)

The karigar's phone screen is the wired route `k-jobs` (`packages/web/src/components/karigar/KarigarPortal.tsx`). It is a React page in the phone's browser (D5), online only (D6). Every button and input is at least 56 px tall (`min-h-14`) and no text is below 15 px; there is no हिन्दी chip. A karigar reaches only their own jobs: another karigar's job answers `not_found`, the same answer as a job that does not exist (EP-20-S1).

Built: S1 to S9, S10a, S11, and the Me tab (EP-16-S12). Not built: S10b (G16 answered "not yet") and S13 (G14 answered "not yet"). Deferred: S12a and S12b (D6).

## Operations

The contract is `packages/shared/src/contract/karigar-portal-contract.ts`; handlers are in `packages/api/src/karigar-portal/`. `jobId` is the job code (`MO-2026-118`).

| Operation | Kind | Who | What it does | Audit |
| --- | --- | --- | --- | --- |
| `readMyBench` | read | karigar | Open jobs (not handed over, not cancelled) by agreed date (confirmed, else due) then code, and `finishedThisYear`: jobs handed over in the current Asia/Kolkata year. | none |
| `handOver` | create | karigar (own job), staff, owner | A `ready` job becomes `handed_over` (`handed_over_at` set) and a parcel `BATCH-YYYY-NNN` is made at stage 1, status `open`, verdict `incomplete`. On a job whose parcel was sent back (still `on_bench`, or `ready` again after "Ready for checking"), the same parcel is reset instead (S7). Emits `parcel.handed_over`. Answers the parcel code. | `job_handed_over`, `parcel_created` or `parcel_reset_after_send_back` |
| `raiseProblem` | create | everyone (a karigar on own jobs only) | Stores problem `PR-NNN` (target kind `job`, status `open`) and stops the job in one transaction. Emits `karigar_job.status_changed` with `{ reason: 'stopped', problemId }`, so the owner gets the EP-11-S4 notice. No version input. | `problem_raised` |
| `updateJobNote` | command | karigar | Writes `benchNote` (trimmed, at most 500 characters; an empty note clears it) on an own job that is not handed over or cancelled. No live event; the desk sees it on its next `readJob`, and a staff tracker open on the job keeps the old version until it refetches (FU-EP20-06). | `job_note_updated` |

Used as they are from earlier epics: `listMyJobs`, `readMyJob` (EP-05-S3, EP-19; now with `benchNote`), `acceptJob`, `startJob`, `markJobReady` (EP-19; staff and owner may also record them, decision 3b), `readGoldWithKarigar` (EP-18-S11, called with no id), `readMyKarigarProfile` (EP-16-S12), `readFileLinks` (reference image) and `POST /api/files` (bench photo, EP-09).

The bench photo is an EP-09 attachment with owner `job` and role `bench`, uploaded through `POST /api/files?name=…&purpose=image&ownerType=job&ownerId=<MO code>&role=bench` with the raw file as the body. The web client is `packages/web/src/api/file-upload.ts`: it keeps the Idempotency-Key when an upload's answer did not come back, so sending the same photo again stores it once.

## The screen

- Header "Vijay Kumar · KG-04" from `readMyKarigarProfile`, then the tabs Jobs, Gold and Me.
- Jobs tab: "GOLD WITH ME 186.4000 g", "across 2 jobs · 0.8% wastage allowed" and "You may be off by 500 mg either way" (`GoldTab.tsx`, `GoldSummary`), then the cards from `readMyBench` with "Due today", "Due in N days" or "N days late" (late cards have a red border), "Target … g · gold … g", and "N delivered this year".
- Job sheet (`KarigarJobSheet.tsx`): the weights, "Allowed to be off by ± N mg", the reference image with "See bigger", "Note from the desk". A `sent` job has "Will you make this?" with the date filled from the due date and "The desk asked for 17 Nov.". Otherwise "Where is it now?" with only the next step pressable. On an `accepted` or `on_bench` job, "Anything to tell the desk?" goes with the next step or with "Send the update", together with "Add a photo (optional)" / "Take a photo of the bench" (`BenchUpdate.tsx`). "Raise a problem" (`KarigarRaiseProblem.tsx`) shows on every job that is not handed over or cancelled.
- Gold tab: the total, then each open job's title, code and gold with him; "No gold with you right now." when there is none.
- Me tab (`MeTab.tsx`): name and code, phone, workshop, specialties ("Best at"), "0.8% wastage allowed", finished jobs (the scorecard's settled count), and "Sign out". An account with no linked record shows "Your account is not linked to a karigar record yet. Ask the owner to link it."
- Staff job tracker: a `ready` card has "Handed over", which calls `handOver` for the karigar (user answer 3).

Live: `karigar_job.status_changed` refetches `readMyBench`, `listMyJobs`, `readMyJob`, `readGoldWithKarigar` and `listAttachments` (`packages/web/src/query/event-query-map.ts`).

## Sentences

From `JOB_MESSAGES` (`packages/shared/src/domain/karigar-jobs.ts`) unless named:

- Stopped: "This job is stopped. Only the owner can start it again."
- Hand-over before ready: "Mark the job ready before handing it over."
- Already handed over: "This job has already been handed over."
- Reset with tagged pieces: "This parcel has pieces past tagging, so it cannot be weighed again."
- Problem text under 3 characters: "Say what is wrong." (field `text`)
- No date picked (screen only): "Pick the date you will deliver by."
- After hand-over (screen): "Sent. The desk will weigh it when it arrives."
- After "Send the update" (screen): "Sent. The desk can see it now."
- Upload refusals are EP-09's (`packages/api/src/files/file-limits.ts`), shown under the photo button.

## Decisions

- D9: weights are typed by hand; no balance integration.
- Decision 3b (EP-19): staff and owner may record accept, start and ready for a karigar.
- User answer 1, G14 → not yet: one job per hand-over (the EP-19 stop-gap). S13 is not built.
- User answer 2, G16 → not yet: no spoken notes. S10b is not built.
- User answer 3, hand-over by staff and owner → yes: `handOver` is open to everyone; the audit actor is whoever pressed.
- User answer 4: the desk's date shows only in the accept box on a `sent` job (S4 AC1).
- User answer 5: any confirmed date from today on is accepted.
- User answer 6: no home-screen install (S12a stays Deferred).
- User answer 7: the note limit stays 500 characters (FU-EP20-01).
- User answer 8: tag numbers cleared by a send-back reset are not reused.
- User answer 9: "You may be off by 500 mg either way" shows beside the gold total; the job sheet shows the job's own tolerance.

## Acceptance criteria → tests

Api tests are in `packages/api/test/karigar-portal/`, web tests in `packages/web/src/components/karigar/`, unless a path is given.

| Story / AC | Test |
| --- | --- |
| S1 AC1, AC2 | `karigar-allow-list.test.ts`; media: `packages/api/test/files/attachments.test.ts` "S10 AC2" |
| S1 AC3 | `karigar-allow-list.test.ts` (unreachable, FU-EP20-04) |
| S1 AC4, S3 AC3 | `karigar-allow-list.test.ts`; `karigar-phone.test.tsx` |
| S1 AC5 | `karigar-allow-list.test.ts`, `packages/api/test/permissions/role-matrix.test.ts` |
| S2 AC1 | `karigar-phone.test.tsx` |
| S2 AC2, AC3 | `packages/web/src/auth/auth-screens.test.tsx` |
| S2 AC4 | `packages/web/src/shell/session-end.test.ts`, `packages/api/test/live/access-close.test.ts` |
| S2 AC5 | `karigar-tabs.test.tsx` |
| S3 AC1, AC4, AC5 | `my-bench.test.ts`; `karigar-phone.test.tsx` |
| S3 AC2 | `job-sheet.test.tsx` |
| S4 AC1, AC3, AC5 | `job-sheet.test.tsx` |
| S4 AC2, AC4 | `packages/api/test/karigar-jobs/job-transitions.test.ts` (EP-19); `job-sheet.test.tsx` |
| S5 AC1 to AC4 | `packages/api/test/karigar-jobs/job-transitions.test.ts` (EP-19); `job-sheet.test.tsx` |
| S5 AC5 | `job-sheet.test.tsx` |
| S6 AC1 to AC5 | `hand-over.test.ts`; `job-sheet.test.tsx`; staff screen FU-EP20-05 |
| S6 audit | `hand-over.test.ts`, `packages/api/test/audit/every-operation-audits.test.ts` |
| 3b staff hand-over | `hand-over.test.ts`; `packages/web/src/components/jobs/job-tracker.test.tsx` |
| S7 AC1 to AC5 | `hand-over-after-send-back.test.ts`; staff screen FU-EP20-05 |
| S8 AC1 to AC5 | `raise-problem.test.ts`; `karigar-tabs.test.tsx`; owner screen FU-EP20-05 |
| S9 AC1, AC3, AC5 | `packages/api/test/pool/custody.test.ts`, `packages/api/test/pool/return-entry.test.ts` (EP-18-S11); `karigar-tabs.test.tsx` (AC1 text); AC5 answers `not_found` (FU-EP20-03) |
| S9 AC2, AC4 | `karigar-tabs.test.tsx` |
| S10a AC1 | `packages/api/test/files/attachments.test.ts` "S10 AC1", `job-note.test.ts`; `packages/web/src/api/file-upload.test.ts`; `karigar-tabs.test.tsx` |
| S10a AC2, AC4 | `job-note.test.ts` |
| S10a AC3 | `packages/api/test/files/attachments.test.ts` "S10 AC5", `packages/api/test/files/upload.test.ts`; `file-upload.test.ts`; `karigar-tabs.test.tsx` |
| S10a AC5 | `karigar-tabs.test.tsx` |
| S11 AC1, AC2, AC4, AC5 | `karigar-live.test.ts`; `packages/web/src/query/event-query-map.test.ts`; `karigar-phone.test.tsx` (AC4) |
| S11 AC3 | `karigar-phone.test.tsx`; `packages/web/src/query/live-bridge.test.ts` |
| Epic AC3 (no signal) | `job-sheet.test.tsx`, `karigar-tabs.test.tsx` |
| Me tab (EP-16-S12) | `karigar-tabs.test.tsx` |

## Open items

FU-EP20-01 to FU-EP20-06 in `docs/followups.md`.
