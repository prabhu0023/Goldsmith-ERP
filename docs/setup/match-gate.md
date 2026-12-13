# Exact-match gate and owner clearance (EP-23)

A tagged parcel reaches stock only when the tags add up to what the parcel weighed. The server works out the verdict on every tag save, stores it on the parcel, stops a mismatch for the owner, and releases an exact or last-digit parcel when staff press release. The owner clears a stopped parcel in one of three ways. Weights are integers of 0.0001 g; the ceiling is a whole count of 0.00005 g half-steps (G10). Every comparison is in integers.

## Rules

`packages/shared/src/domain/match-gate.ts`:

- `evaluateGate({ weighings, pieces, expected, halfSteps }, policy)` gives `incomplete` until every item on the list is tagged, `exact` when every gap is 0, `last_digit` when the worst of the gross, stones and pure gold gaps is inside the ceiling (`withinCeiling`: `2 × |gap| ≤ halfSteps`), and `mismatch` otherwise. The gap is tags minus weighings, so short is negative.
- The tag weight (EP-23-S15): `evaluateGate` also takes `tagUnits` (default 0), the parcel's tag weight in units. The tags side is the sum of the piece weights plus `tagUnits`, added to the gross; the stones side is unchanged and pure gold is gross minus stones, so the tag counts in gross and in pure gold. The gap is still tags minus said and the tolerance is the existing ceiling (a tag weighing with a scale is one more weighing). No tag weight is 0, so a parcel without one evaluates as before. `readParcelVerdict` returns `pieces`, `tagWeight` and `tags` (pieces plus tag weight); `parcel-match` and `parcel-clear` show "Pieces X g + tag weight Y = Z g", or "Tag weight not entered. Counted as 0." on an open parcel. A tag weight entered after tagging re-runs the verdict and can stop the parcel; the owner flow is unchanged. Assumptions: FU-EP21-12.
- `LAST_DIGIT_POLICY` is `release_and_log` (Q5d default). `treat_as_mismatch` turns every last-digit verdict into a mismatch with no other code change (S5 AC5).
- The screen sentences: `taggedLine` ("8 of 12 tagged"), `bandLine` ("The faint band is ±0.00065 g — all that 13 weighings of rounding could ever explain."), `lastDigitLine` ("Off by the last digit only · 0.4 mg, inside the 0.65 mg the scales could cause"), `releaseButtonLabel`, `settlesNote`, `usualLine` and `MATCH_MESSAGES`.

## Operations

In `packages/shared/src/contract/match-gate-contract.ts`. Handlers are in `packages/api/src/parcels/`. `parcelId` is the parcel code.

| Operation | Kind | Who | Input | Notes |
| --- | --- | --- | --- | --- |
| `readParcelVerdict` | read | staff, owner | `{ parcelId }` | The stored snapshot. A parcel never evaluated (seed rows) gets the same answer worked out without writing. A karigar gets `forbidden`. |
| `releaseParcel` | create | staff, owner | `{ parcelId, version }` | Returns `{ ok, id }`. The Idempotency-Key replays the first answer (S4 AC5). |
| `ownerSendBack` | command | owner | `{ parcelId, version }` | |
| `ownerRecheckTag` | command | owner | `{ parcelId, version, tagNo }` | |
| `ownerAcceptLoss` | command | owner | `{ parcelId, version, reason }` | The reason is at most 300 characters; the server trims it and needs 3. |
| `readKarigarRecentGaps` | read | owner | `{ parcelId }` | The karigar, the gold issued on the job, his last six released-parcel gaps other than this one (newest first) and `usual`. |

No input carries a verdict, a gap or a ceiling.

### Release check order

`releaseParcel` locks the parcel row first, then:

1. Released: "This parcel has already been released."
2. The verdict worked out again from the locked rows. A mismatch gives "The weights do not agree. Only the owner can clear this." (also for the owner, S6 AC4). Incomplete gives "Tag every item on the list first."
3. Stopped: "This parcel is stopped. Only the owner can start it again."
4. Old version: 409 `conflict`.
5. "Check every piece before releasing the parcel."

A release moves every piece `draft → in_stock`, sets `released_at`, `released_by`, `released_by_name` and stage 3, and settles the parcel's job through `settleJob` (G23: nothing is booked to the karigar ledger). A last-digit release also writes `parcel_last_digit` with the gaps and `ceilingHalfSteps`.

### Owner operation refusals

In this order:

1. Not stopped: "Only a stopped parcel can be sent back.", "Only a stopped parcel can have a tag re-checked." or "Only a stopped parcel needs this.".
2. Already sent back (`resolution` `sent_back`): "This parcel was sent back; it is with the karigar." for all three; `parcel-clear` disables the three ways out and shows the same line. The karigar's next hand-over resets the parcel.
3. An open raised problem: "Clear the raised problem first."
4. Old version: 409.
5. Send-back only, the job's state (EP-19-S6): a stopped job "This job is stopped. Only the owner can start it again.", a cancelled one "This job was cancelled.".
6. Re-check of a tag from another parcel: "TAG-8841 is not in this parcel.". An accept-loss with a short reason: "Say why this loss is acceptable. It is kept against your name."; one that no longer mismatches: "This parcel does not have a loss to accept.".

Staff get 403 `forbidden` with the sentence from `permissions.ts`.

### State after each action

- **Tag save that completes a mismatch:** status `stopped`, `stopped_at` set once, pieces `draft → with_owner`, a `parcel_stopped` entry and `parcel.stopped`. A re-check save that still mismatches keeps the parcel stopped, moves the piece back to `with_owner` and emits `parcel.stopped` again. One that matches reopens the parcel (`open`, pieces back to `draft`).
- **Send back:** the parcel stays stopped with resolution `sent_back`. Its pieces go `with_owner → draft` (user answer A), and the job goes back to `on_bench` (`karigar_job.status_changed`). When the karigar hands over again, EP-20's reset clears the tags.
- **Re-check:** resolution `rechecking`, `recheck_piece_id` set, that piece `with_owner → draft` with its check cleared, a `tag_recheck_requested` entry and `tag.saved` for the piece.
- **Accept loss:** released with resolution `loss_accepted`, `loss_units` the size of the net gap, the trimmed `loss_reason`, a `loss_accepted` entry and the settlement.

## Screens

| Route | File | Reads | Actions |
| --- | --- | --- | --- |
| `parcel-match` | `packages/web/src/components/parcels/ParcelMatch.tsx` | `readParcel`, `readParcelVerdict` | `releaseParcel` |
| `parcel-clear` | `packages/web/src/components/parcels/OwnerClearMismatch.tsx` | `readParcel`, `readParcelVerdict`, `readKarigarRecentGaps` (owner only) | `ownerSendBack`, `ownerRecheckTag`, `ownerAcceptLoss` |

The queries and actions are in `packages/web/src/components/parcels/match-queries.ts`. Every action refetches `readParcelVerdict`, `readParcel`, `listParcels`, `readRailBadges` and `readKarigarRecentGaps`. Both screens follow `parcel:<code>` and read again after a reconnect (S3 AC5). `tag.saved` and `parcel.stopped` refetch the verdict. `karigar_job.status_changed`, sent after a release settles the job, refetches the gaps panel (S13 AC5). The match screen's check panel goes to `parcel-qc`, which closes FU-EP21-07. The prototype's problem banner and "Raise a problem" are not wired (EP-24, FU-EP23-03). Staff see `parcel-clear` read-only.

## Decisions

User answers, recorded 2026-12-03:

- **G15: no.** Per-tray stop and partial release are out of scope; the whole parcel is judged as one. EP-23-S14 stays Not started (FU-EP23-01).
- **Exact-release audit: A.** A release writes one `piece_state_changed` entry per piece (operation `parcel_release`) and no parcel-level entry. The open question "Should an exact release by staff also be audited?" stays open (FU-EP23-06).
- **Send-back moves pieces to `draft`: A.** EP-20-S7's reset refuses a parcel holding any non-draft piece, so pieces left `with_owner` would block epic AC4. This replaces "all 12 pieces stay `with_owner`" in S9 AC1 (FU-EP23-07).
- **Catch-up:** `ep21-parcel-tagging` and then `origin/main` were merged into this branch (merges only).

Defaults stated to the user, not objected to:

- **Q5d:** a gap above 0 and inside the ceiling is released by staff and logged (FU-EP23-04).
- **G4:** "Is this like him?" shows his last six released-parcel gaps, newest first, with no time window (FU-EP23-05).
- **Sent-back first tags are not kept;** the hand-over reset deletes them (FU-EP23-09).

Engineering choices:

- No `karigar_gaps` table. The gap history is `parcels.gap_net_units` and `released_at` of released parcels, as EP-16's scorecard reads it.
- The verdict snapshot lives on `parcels`. One function decides the stop: `syncParcelVerdict` in `packages/api/src/parcels/parcel-verdict.ts`, called by `saveTag` and `updateTag` in their transaction.
- Every EP-23 operation locks the parcel row first. That serialises release against late tag saves (S12).
- Re-checks reuse `tag_recheck_requested`. The new audit kinds are `parcel_stopped` and `piece_state_changed`.

## EP-22 hook

Every piece move goes through `moveParcelPieces(tx, ctx, { parcel, from, to, operation, onlyPieceId? })` in `packages/api/src/parcels/move-parcel-pieces.ts`. It picks the parcel's pieces in the `from` states and passes them to EP-22's `updatePieceState(tx, ctx, { tagNos, to, operation })` (`packages/api/src/stock/update-piece-state.ts`), the one writer of `pieces.status`. That checks the transition table, writes one `piece_state_transitions` row and one `piece_state_changed` entry per piece (the operation is in the entry's detail, not its reference), and emits `parcel.released` when the pieces enter stock. The operations are `parcel_stop`, `parcel_reopen`, `parcel_recheck`, `parcel_send_back`, `parcel_release` and `parcel_accept_loss`. EP-23 adds no `parcel.released` topic of its own. The send-back reset (EP-20 `hand-over.ts`) deletes the draft pieces' transition rows with the pieces; their audit entries stay. S4 AC4 (stock updates live) has the server half: `parcel.released` is emitted and the web refetches `listPieces`; no two-browser check of it has been run yet (FU-EP23-02).

## Acceptance map

| Epic AC | Story AC | Test |
| --- | --- | --- |
| 1. 12 tagged, exact, staff release → in stock, owner sees nothing | S4 AC1, AC2 | `packages/api/test/match-gate/release.test.ts` "S4 AC1", "S4 AC2"; `packages/web/src/components/parcels/parcel-match.test.tsx` "S4 AC1" |
| 2. 0.0004 g against 0.00065 g → released, the audit records the gap | S2 AC3, S5 AC1, AC2 | `release.test.ts` "S5 AC1", "S5 AC2"; `packages/shared/test/match-gate.test.ts` "S2 AC3" |
| Half-step boundary | S1, S2 (G10) | `match-gate.test.ts` "boundary"; `release.test.ts` "boundary"; `stop.test.ts` "boundary" |
| 3. −0.1380 g → refused, owner notified | S6 AC1, S7 AC1, AC2 | `release.test.ts` "S6 AC1"; `stop.test.ts` "S7 AC1", "S7 AC2"; `live-verdict.test.ts` "S7 AC2" |
| 4. Send back → job on the bench, tags cleared after the next hand-over | S9 AC1, AC2 | `send-back.test.ts` "S9 AC1", "S9 AC2" |
| 5. Accept the loss "kemp stones lost in setting" → released, stored, audited | S11 AC1, AC5 | `accept-loss.test.ts` "S11 AC1", "S11 AC5" |
| 6. Tag save during a release → one goes first, the other sees the new state | S12 AC1–AC5 | `concurrency.test.ts` |

Screen tests:

| Story | Test |
| --- | --- |
| S3 AC1–AC4 | `parcel-match.test.tsx` "S3 AC1" to "S3 AC4" |
| S3 AC5 | `useRefetchWhenBack` on both reads; `packages/api/test/match-gate/live-verdict.test.ts` "S3 AC1" |
| S4 AC1, S5 AC3, S6 AC5 | `parcel-match.test.tsx` |
| S9 AC1, AC3, AC5; S10 AC1; S11 AC2 | `packages/web/src/components/parcels/parcel-clear.test.tsx` |
| S13 AC1–AC3, AC5 | `parcel-clear.test.tsx` "S13 AC1, AC2", "S13 AC3", "S13 AC5" |
| Event map | `packages/web/src/query/event-query-map.test.ts` "EP-23-S3, S7, S13 AC5" |

Partial: S1 AC5 (scales can't be edited yet, FU-EP23-08), S4 AC4 (stock screen live, FU-EP23-02), S5 AC4 and S7 AC2's Decisions card (EP-32, FU-EP23-11).

## Two-browser run (lane f, 2026-12-03)

Set up with `npm run db:reset && npm run db:seed` on `goldsmith_dev_f`, passwords set with `npm run db:dev-password` for Rajesh Verma, Deepak Rao and Sanjay Seth, and `npm run dev` (web 3006, api 4006). The chrome-devtools tools ran three isolated contexts.

1. Rajesh opened BATCH-2026-044 from "Parcels in" and landed on `parcel-match`. The screen showed "12 of 12 tagged", gaps −138 mg / 0 / −138 mg, "Gold unaccounted for: 138 mg short, 212 times what rounding could explain. Stopped. Only the owner can clear it.", no release button, and 12 of 12 pieces checked.
2. Sanjay opened the same parcel and pressed "Open the owner's screen". `parcel-clear` showed "BATCH-2026-044 will not add up" and the table. The "IS THIS LIKE HIM?" panel read "Mahesh Soni · KG-02", "Kundan and Polki · gold issued this job 447.3000 g", one earlier gap of 0 mg and "Today: 138 mg — close to his usual.". The three ways out showed, with "Release with the loss booked" disabled while the reason was empty.
3. Sanjay picked TAG-9108 in "Tag to redo" and pressed "Send this tag back". Rajesh's screen showed "Re-tag TAG-9108" without a reload (`tag.saved` from the re-check).
4. Deepak's context sent `updateTag` for TAG-9108 with gross 22.6980 g, closing the 138 mg gap. This was a `fetch` in his signed-in browser, not the tag form. Rajesh's screen showed "Everything matches. Nothing needs the owner." and "Release 12 pieces into stock" **369 ms** after Deepak's request started. The button was disabled with "Check every piece first. 1 still to check." because the re-check cleared TAG-9108's check.

The seed has no parcel at 11 of 12 on the match screen, so step 4 replaces the plan's "12th tag" run with a re-check save; both arrive as `tag.saved`, which refetches `readParcelVerdict`. The 12th-tag case is covered by `live-verdict.test.ts` "S3 AC1".

Found in the run: with an earlier gap history of only 0 mg, `usualLine` said "close to his usual" for a 138 mg gap. Fixed after review: a gap above 0 against an all-zero history reads "Today: 138 mg — his earlier parcels all weighed up." with "This is not his normal polishing loss.".
