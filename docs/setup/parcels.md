# Parcel intake and tagging (EP-21)

A karigar's finished work comes back as a parcel. Staff weigh the whole parcel (or each tray), list what is inside, tag every piece with its own weights and photos, and check each piece before the parcel goes to the match step (EP-23). Weights are integers of 0.0001 g in the database and four-decimal gram strings on the wire; every comparison is in integers (`gramsToUnits`, `unitsToGrams`, `netUnits`).

## Operations

All are in `packages/shared/src/contract/parcels-contract.ts`, handled in `packages/api/src/parcels/`, and allowed to staff and the owner (`shopFloor`). A karigar is refused `forbidden`. No input carries who, when or a location: the server sets them.

| Operation | Kind | Input | Result and effect |
| --- | --- | --- | --- |
| `listParcels` | list | `cursor?, pageSize?` | Open and stopped parcels, newest arrival first: `id, karigar, jobId, poRef, arrivedAt, stage, status, tagged, expected, oldestDraftAt, version`. Released parcels are not listed. |
| `readParcel` | read | `parcelId` | Weighings (`trayNo, label, scaleId, grossG, stoneG, netG`), totals, manifest (`kindId, kind, count, tagged, left`), pieces in tagging order (`itemNo`, text fields, weights, `trayNo`, `taggedByName`, `checked`, `retag`, `photoFileIds`, `version`), `progress { tagged, expected, checked }`, `netSoFarG`, `status`, `resolution`, `recheckTagNo`, `stage`, `version`. |
| `recordParcelArrival` | create | `parcelId?, version?, karigarId?, poRef?, weighings[{ scaleId, grossG, stoneG }], manifest[{ kindId, count }]` | With `parcelId` it weighs a handed-over parcel; without it, it receives a parcel with no job (`BATCH-YYYY-NNN`). `id` is the parcel code. The Idempotency-Key covers a repeat. Stage becomes 2. |
| `addParcelWeighings` | command | `parcelId, version, weighings[]` | One more tray, only while no piece is tagged. |
| `removeParcelWeighing` | command | `parcelId, version, trayNo` | Removes one tray, only while no piece is tagged; the last weighing stays. The rest are relabelled ("Whole parcel" when one is left). Added on the user's decision (review finding 7); the screen shows "Remove this tray" on each saved tray. |
| `recordParcelTagWeight` | command | `parcelId, version, tagWeight { value, unit }, scaleId?` | The weight of the paper tags cut off the parcel and weighed on their own (EP-21-S15). `unit` is `mg` (the default on screen), `g`, `ct` or `kg`; the value is exact decimal text, refused when finer than 0.0001 g, zero allowed. Allowed while the parcel is open, also after tagging started; refused with "Weigh the parcel first." before a weighing, "Enter the weight of the tags." when empty, and the stopped or released sentence otherwise. A given scale adds one weighing to the ceiling. Re-entering replaces the value. The tag weight is added to the pieces in the match (EP-23-S15); `readParcel` returns it as `tagWeight` (`weightG, text, scaleId, byName, at`, null when not entered). |
| `saveTag` | create | `parcelId, tagNo, kindId, name, huid?, purityId?, styleId?, collection?, size?, stoneCount?, grossG, stoneG, scaleId, trayNo?, photoFileIds?, note?` | A `draft` piece. `trayNo` is required when the parcel was weighed in 2 or more trays. `id` is the tag number. Emits `tag.saved`. |
| `updateTag` | command | the same fields plus `version` | A re-tag. Clears the piece's check and any send-back; omitting `photoFileIds` keeps the photos. On a stopped parcel only the piece the owner asked to re-check. Emits `tag.saved`. |
| `qcTick` | command | `parcelId, tagNo, reweighG, scaleAgrees, hallmark, deductions` | One check row. All three must be true and the re-weigh must equal the tag exactly. A sent-back piece is refused until its re-tag (user decision, review finding 3). A repeat answers ok and writes nothing. |
| `sendTagBack` | command | `parcelId, tagNo, version, reason?` (max 300) | Removes the check and names who asked and why. Emits `tag.saved`. |

The sentences are `PARCEL_MESSAGES` and the helpers beside it in `packages/shared/src/domain/parcel-intake.ts`:

- Arrival: "Weigh the parcel first.", "Pick the scale this was weighed on.", "Enter what the parcel weighs on the scale.", "Stones cannot weigh more than the whole parcel.", "List what is inside the parcel.", "This parcel has already been weighed.", "Tagging has started. Weighings can no longer change.", "A parcel keeps at least one weighing.", "Say which karigar it came from.", and per tray "Tray 14: the stones cannot weigh more than everything together.".
- Tagging: "Weigh the parcel before tagging.", "Give the piece a tag number.", "Name the piece.", "Enter what the piece weighs on the scale.", "Stones cannot weigh more than the piece.", "Pick the scale this piece was weighed on.", "Pick a tray this parcel was weighed in.", "Pick a photo you uploaded that is not on another record.", "All 12 items on this parcel's list are already tagged." (the kind itself is never refused), "<tag> is already used on another piece.", "<tag> is not in this parcel.".
- Checks: "Confirm all three checks first.", "This piece was sent back. Re-tag it before checking.", "Matches", "Differs by 20 mg. Send the tag back to be weighed again.", "Check every piece before releasing the parcel.", "There is no separate QC manager.".
- Freeze: "This parcel is stopped. Only the owner can start it again.", "This parcel has been released.", "This parcel is stopped, so checks are paused.".

Audit kinds: `parcel_arrival_recorded`, `parcel_created_without_job`, `parcel_weighing_added`, `parcel_weighing_removed`, `parcel_tag_weight_recorded`, `tag_saved`, `tag_rechecked`, `tag_sent_back`, `qc_checked`, plus `file_attached` / `file_detached` for photos. The tag kinds use the tag number as the entity and the parcel code as `ref`, so `listAuditEntries { entity: 'BATCH-2026-044' }` lists the arrival, the tags, the checks and the send-backs of one parcel.

## Web screens

| Route | File | What it does |
| --- | --- | --- |
| `parcels` | `packages/web/src/components/parcels/ParcelsList.tsx` | `listParcels` by cursor: stage, "7 of 12 tagged · 5 to tag", the next action ("Weigh it", "Keep tagging", "Match and release", "Open") and "Draft for 3 days". A stopped row has the stop colour and the word "Stopped". |
| `parcel-arrival` | `ParcelArrival.tsx` | The scale picker and weights per row or tray with the capacity warning, a category picker per manifest row, "That is N items to tag in the next step", the pure gold line ("447.3000 g", "485.5000 − 38.2000"), "Start tagging · 0 of N". Without a `parcelId` it shows the karigar picker (active karigars only, FU-030) and the PO field. A weighed parcel shows "BATCH-2026-044 is already weighed" with its figures, and "Add Tray N" while no piece is tagged. |
| `parcel-tag` | `TagItem.tsx` | "Tag item 8 of 12" with the reserved tag number (`reserveTagNumber`), the kind picker with the parcel's kinds first ("On this parcel", with how many are still to tag) and every other active kind after them ("Other kinds", with the hint "Not on this parcel's list. The owner sees it at the match."), HUID checked on blur, purity, style, tray, empty weights, photos uploaded through `uploadImage` (`packages/web/src/api/files-client.ts`), presence, the frozen state, and a re-tag with `pieceId`. |
| `parcel-qc` | `QcCheck.tsx` | "You re-weigh" with "Matches" or the differs sentence, the three questions, "Checked — on to piece 5", "Send this tag back to Deepak" with an optional reason, "Photo at tagging" through `readFileLinks`, "No photo", and "This parcel is stopped, so checks are paused.". |

`parcel-match` and `parcel-clear` are wired by EP-23 ([match-gate.md](match-gate.md)). The match screen's check panel leads to `parcel-qc`, so the checks of a parcel created on the server can be reached (closes FU-EP21-07). The read and the actions are declared in `packages/web/src/components/parcels/parcel-queries.ts`; every write refreshes `readParcel`, `listParcels` and `readRailBadges`.

## Decisions

- **Presence (S12), delegated answer:** the tag form shows names only and never blocks. A save is never refused because someone else has the item open; the EP-21-S5 checks decide. Presence is by tag number: a new item joins with its reserved number, a re-tag with the piece's tag number.
- **Draft age (S10 AC2), delegated answer:** a fixed 3 days, the one shared constant `DRAFT_FLAG_DAYS` used by the list on the server and the web (FU-EP21-02).
- **Trays (G15):** only the nullable tray link on a piece is built (`pieces.tray_weighing_id`). The per-tray stop and partial release are EP-23 and not confirmed by the user (FU-EP21-01).
- **Weights are typed by hand (D9).** Stones in grams only, no carat conversion (FU-EP21-05). No business limit on trays or items beyond the 5000-weighing cap of the ceiling (Q5c, FU-EP21-06).
- **Event content:** `tag.saved` keeps the strict EP-07 envelope (tag number, piece version, audience `parcel:<code>`). The kind and the tagger reach the other browser through the `readParcel` refetch it causes (FU-EP21-03). `tag.saved` and `parcel.stopped` reach only `parcel:<code>` subscribers (and `role:owner` for the stop), so a staff member's `ParcelsList` does not refresh its rows on a tag or a stop; it refreshes on `parcel.handed_over` and on its own reads (also FU-EP21-03).
- **Parcel channel on the screens:** the tag form joins presence, which puts the stream on `parcel:<code>`; the check screen subscribes to `parcel:<code>` while open. The hub does not replay entity-channel events after a cut, so both screens read the parcel again once the connection is back (FU-EP21-11).
- **The tag form keeps typed values on another person's save.** It is opened fresh (empty weights, a new reserved number) only after the person's own save, so a save elsewhere updates the panel and shows "All 4 … are already tagged. The owner sees the extra one at the match." without wiping what is typed (S11 AC2), and a stop freezes the form with the values still shown (S13 AC2).
- **Reconnect:** events on an entity channel sent while a stream was cut are not replayed, so the tag screen reads the parcel again when the connection comes back (S11 AC4).
- **No version map on `readParcel`:** a stop may arrive at a parcel version the screen already holds, and must still refetch.
- **An empty gross is sent as 0** so the server answers with the story sentence; an empty stones field is sent as typed and refused, never defaulted (BR-21-1).
- **Tag weight (S15):** each parcel can carry one tag weight, entered by the person who weighs the parcel (`shopFloor`) in mg by default. It is optional and never blocks tagging, checks or release; no tag weight counts as 0. It is added to the pieces in the exact match ([match-gate.md](match-gate.md)); a mismatch stops the parcel and notifies the owner through the existing flow. The card "Weigh the tags" is on the weighed-parcel screen and in the tag page sidebar. Open points: FU-EP21-12 and OQ-EP21-03.
- **A re-tag save goes to `parcel-qc` for that piece**, because the save cleared its check (FR-21-11).

## EP-23 hooks

Built by EP-23 ([match-gate.md](match-gate.md)):

- `releaseParcel` calls `assertEveryPieceChecked(tx, ctx, parcelUuid)` last in its check order ("Check every piece before releasing the parcel.", BR-21-8, FU-EP21-04).
- `saveTag` and `updateTag` call `syncParcelVerdict` after `recomputeStage`. It stores the verdict, stops a mismatch, and reopens a stopped parcel when a re-check save matches.
- `stage` is 1 with no weighings, 2 while tagged < expected, 3 when all are tagged (`parcelStage`); a release sets 3.

## `parcel.stopped` reaches staff

The catalogue entry is now `entry<{ parcelId }>` with the audience `role:owner` + `parcel:<code>`, so a staff member with the parcel open on the tag or check form gets it and the form freezes (S13 AC2). The dev emit stub (`POST /api/dev/live/emit { event: 'parcel.stopped', entityId }`) passes `parcelId`. The web maps the event to `readParcel`, `listParcels` and the badges (`EVENT_QUERIES`).

## Acceptance-criteria map

Tests are under `packages/web/src/components/parcels/` unless a path starts with `packages/api` or `packages/shared`.

| Epic AC | Story AC | Test |
| --- | --- | --- |
| 1. 485.5000 / 38.2000 on the Bench balance, 12 items, tag stage | S2 AC1 | `packages/api/test/parcels/arrival.test.ts` "S2 AC1"; `parcel-arrival.test.tsx` "S2 AC1" |
| 2. A second TAG-8841 refused | S5 AC2 | `packages/api/test/parcels/tag-rules.test.ts` "S5 AC2" and the same-tag race |
| 3. Two staff: item 8 seen taken within about 1 s | S11 AC1 | `packages/api/test/parcels/live-tagging.test.ts` "S11 AC1"; `tag-item.test.tsx` "S11 AC2"; the two-browser run below |
| 4. A fifth of a kind counted 4 refused | S5 AC3, AC4 | `tag-rules.test.ts` "S5 AC3" and the count race "S5 AC4" |
| 5. Re-tag clears the checks | S9 AC3 | `packages/api/test/parcels/send-back.test.ts` "S9 AC3"; `packages/api/test/parcels/tag-audit.test.ts` "S14 AC2" |
| 6. Stopped parcel: tag form frozen | S13 AC1, AC2, AC3 | `tag-item.test.tsx` "S13 AC1", "S13 AC2"; `packages/api/test/parcels/freeze.test.ts` "S13 AC3"; `live-tagging.test.ts` "S13 AC2" |

| Story | Server tests | Web tests |
| --- | --- | --- |
| S1 storage | `packages/api/test/db/parcel-intake-schema.test.ts` (AC1 to AC6) | |
| S2 arrival | `arrival.test.ts` (AC1, AC3, AC5, race) | `parcel-arrival.test.tsx` (AC1 to AC5) |
| S3 trays | `trays.test.ts` (AC1 to AC5) | `parcel-arrival.test.tsx` (AC1, AC2, AC5) |
| S4 no job | `no-job.test.ts` (AC1 to AC5) | `parcel-arrival.test.tsx` (AC3, AC4) |
| S5 tag rules | `tag-rules.test.ts` (AC1 to AC5, races) | |
| S6 tag one item | `save-tag.test.ts` (AC2 to AC5) | `tag-item.test.tsx` (AC1, AC2, AC3) |
| S7 photos | `tag-photos.test.ts` (AC1 to AC4) | `packages/web/src/api/files-client.test.ts`; `tag-item.test.tsx` (AC1, AC2, AC5); `qc-check.test.tsx` (AC3, AC4); `scripts/check-bundled-images.mjs` (AC5) |
| S8 checks | `qc-checks.test.ts` (AC1 to AC5) | `qc-check.test.tsx` (AC1, AC2) |
| S9 send back | `send-back.test.ts` (AC1, AC3, AC5); `live-tagging.test.ts` (AC2) | `qc-check.test.tsx` (S9); `tag-item.test.tsx` (S9 AC4) |
| S10 parcels in | `list-parcels.test.ts` (AC1 to AC5) | `parcels-list.test.tsx` (AC1, AC2, AC4) |
| S11 live tag | `live-tagging.test.ts` (AC1 to AC5) | `tag-item.test.tsx` (AC1, AC2, AC3, AC4); `packages/web/src/query/live-bridge.test.ts` (EP-21-S11 AC1, S13 AC2) |
| S12 presence | `presence-item.test.ts` (AC1 to AC5) | `tag-item.test.tsx` (AC1, AC2) |
| S13 freeze | `freeze.test.ts` (AC3 to AC5); `live-tagging.test.ts` (AC2) | `tag-item.test.tsx` (AC1, AC2, AC4); `qc-check.test.tsx` (AC2) |
| S14 audit | `parcel-audit.test.ts` (AC1); `tag-audit.test.ts` (AC2 to AC5) | |

## Lane-b two-browser run (EP-21 epic AC3, S12, S13 AC2)

Run it on lane b only (api 4002, web 3002, database goldsmith_dev_b):

```sh
npm run db:reset && npm run db:seed
npm run db:dev-password -- "Rajesh Verma" "counter-2026"
npm run db:dev-password -- "Deepak Rao" "counter-2026"
npm run dev
```

1. Sign in as Rajesh Verma (98410 11111) in one isolated browser context and as Deepak Rao (98410 22222) in another. Both open Parcels in, then "Keep tagging" on BATCH-2026-045 (7 of 12 tagged).
2. Deepak saves item 8 as the last Temple Haram. Rajesh's panel shows "8 of 12 items tagged so far" and Temple Haram leaves STILL TO TAG.
3. Both open the saved piece from the Tagged list. Each sees the other's name ("Deepak Rao is also on item 8").
4. Stop the parcel by SQL on goldsmith_dev_b (`update parcels set status = 'stopped' where code = 'BATCH-2026-045'`), then `POST /api/dev/live/emit { "event": "parcel.stopped", "entityId": "BATCH-2026-045" }` from a signed-in browser. Rajesh's open form freezes with the stopped sentence.

Result of the run on the day this was written (two isolated Chrome contexts driven through the DevTools protocol, lane b; times are the browsers' clocks on one machine):

- Step 1: both forms opened on "Tag item 8 of 12" with their own reserved numbers (TAG-1226-9405 for Deepak, TAG-1226-9406 for Rajesh), and each panel showed "Also tagging:" with the other's name.
- Step 2: Rajesh's panel showed "8 of 12", pure gold so far 340.8100 g, and Temple Haram gone from STILL TO TAG **575 ms** after Deepak pressed "Save tag · go to item 9". Rajesh still had Temple Haram picked, and his form showed "All 3 Temple Haram on the list are already tagged. Pick another kind." at the same moment. His reserved number was not taken, so it stayed. Deepak's form opened item 9 with empty weights.
- Step 3: Rajesh saw "Deepak Rao is also on item 8" **24 ms** after Deepak opened the piece; Deepak saw "Rajesh Verma is also on item 8" 52 ms after (from the join answer).
- Step 4: Rajesh had typed 84.4000 in "On the scale now". His form showed "This parcel is stopped. Only the owner can start it again." **360 ms** after the emit request was sent (Deepak's form 365 ms); the fieldset and "Save tag" were disabled and 84.4000 was still in the field.
- The dev servers were stopped and the parcel set back to `open` afterwards.

## Follow-ups

FU-EP21-01 (per-tray stop, EP-23), FU-EP21-02 (draft age), FU-EP21-03 (event content), FU-EP21-04 (verdict and release check, EP-23), FU-EP21-05 (stones in carats), FU-EP21-06 (Q5c limits), FU-EP21-07 (`parcel-match` and `parcel-clear` still the prototype; checks unreachable for server-made parcels until EP-23, user decision), FU-EP21-08 (no notice to the named tagger on a send-back), FU-EP21-09 (parcel sheet print), FU-EP21-10 (proposed sentences and limits for owner review, including "A parcel keeps at least one weighing." and "This piece was sent back. Re-tag it before checking."), FU-EP21-11 (EP-07 owner: the hub does not replay `parcel:<code>` events after a reconnect; the tag and check screens refetch instead). Their rows are in `docs/followups.md`. FU-030 (karigar picker on `parcel-arrival`, EP-16-S8) is closed here.
