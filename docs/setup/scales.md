# Scale registry (EP-14)
The shop's scales, the scale each staff member picked last, and the match ceiling computed on the server from the scales a parcel was weighed on. Code: `packages/api/src/scales/`; contract: `packages/shared/src/contract/scales-contract.ts`; rules and sentences: `packages/shared/src/domain/scale-registry.ts`; schema: migration `20261201T0759_ep14_scale_registry.sql` (extends `scales` from `0002_master_records.sql`, adds `user_scale_preference`) and `20261203T1347_ep14_scale_admin.sql` (the five scale audit kinds).
Built: EP-14-S1 to S7, S9 to S12, and S8 on the owner side: the owner types the counter a scale sits at. Staff have no counter yet, so the picker does not order by it (FU-EP14-02). The owner's `scales` screen is `packages/web/src/components/settings/ScalesRules.tsx` (query, actions and form helpers in `scale-admin.ts`); the prototype copy and its worked example are gone (FU-EP14-03).
Readability and capacity are integers of 0.0001 g in the database and the contract (`readabilityUnits`, `capacityUnits`), with the four-decimal gram strings beside them (`readabilityG`, `capacityG`). D9 is decided: weights are typed by hand, so the registry has no model, port or serial number; reading from the balance is EP-36.
## Operations
| Operation | Kind | Who | Input | Answer |
| --- | --- | --- | --- | --- |
| `listScales` | list | staff, owner | `{ cursor?, pageSize?, includeRetired? }` | page of `{ id, name, readabilityUnits, readabilityG, capacityUnits, capacityG, status, counterKey, version }`, active scales in name order; `includeRetired: true` adds the retired ones |
| `readMyLastScale` | read | staff, owner | `{}` | `{ ok, scaleId }`, the code of the scale the caller picked last, or `null` |
| `setMyLastScale` | command | staff, owner | `{ scaleId }` | `{ ok }` |
| `computeCeiling` | read | staff, owner | `{ weighings: [{ scaleId }] }` (at most 5000) | `{ ok, ceiling: { halfSteps, ceilingG, weighings, line, rows: [{ scaleId, name, readabilityG, halfStepG, count, halfSteps }] } }` |
| `createScale` | create | owner | `{ name, readability, capacity }` (grams as typed: `"0.001"`, `"200"`) | `{ ok, id }`, the new code (`SC-001`) |
| `updateScale` | command | owner | `{ scaleId, version, name, readability, capacity }` | `{ ok }` |
| `updateScaleStatus` | command | owner | `{ scaleId, version, status: 'active' \| 'retired' }` | `{ ok }` |
| `updateScaleAssignment` | command | owner | `{ scaleId, version, counterKey: string \| null }` | `{ ok }` |
`scaleId` is the scale code (`SC-BENCH`, `SC-PLAT`); the uuid never leaves the server. A karigar is refused the first four (and staff and karigar the owner ones) with "A karigar can only work on their own jobs.". An unknown or retired scale in `setMyLastScale` is `validation` on `scaleId`, and an unknown scale in `computeCeiling` is `validation` on `weighings.<index>.scaleId`, both with "Pick the scale this was weighed on.". `upsertScale` stays in `PLANNED_OPERATIONS` with its owner-only rule.
## Registering, editing and retiring (S3 to S7, S12)
The three owner operations are owner-only: the permission check refuses staff and karigar with "Only the owner can change the scales." before the input is read, so an invalid request from staff gets the role refusal (S4). `upsertScale` stays in `PLANNED_OPERATIONS` as the prototype's name and is not served.
- **Create:** the server sets the code (`SC-001`, next free number), status `active`, version 1, created at and the shop's location; the contract is `strict`, so a request that names any of them is `validation`. Fields are parsed by `parseScaleFields` (`packages/shared/src/domain/scale-registry.ts`), in this order: name ("Name the scale.", at most 80 characters), smallest step ("Enter the smallest step the scale reads." for empty, 0, negative or not a number; "The smallest step can have at most four decimals, for example 0.0001." for 0.00005), heaviest load ("Enter the heaviest load the scale can take, in grams."; four decimals at most). The web form runs the same function. A repeated idempotency key creates one scale.
- **Update:** saves with the `version` read (a stale one is `conflict`, "Someone else changed this scale. Reload and try again."). The scale row is locked `for update` first, so a weighing saved at the same moment (`checkWeighingScale` and `computeCeilingFor` read `for share`) is either counted by the open-parcel check or waits for the edit. A retired scale is refused with "Reactivate the scale before changing it.". A save of the stored values changes nothing, writes no entry and keeps the version.
- **Retire and reactivate:** `updateScaleStatus` moves `active` to `retired` (retired at from the server clock) and back (retired at cleared). A scale is never deleted. Asking for the status it already has changes nothing.
- **In use (S6, S7):** Decided (user, this session): an edit that changes the smallest step, and a retire, are refused while an open parcel has a weighing on the scale. Open means the parcel is not released (`open` or `stopped`); a weighing is a parcel weighing, or a piece of that parcel that is not scrapped, the same rows the match ceiling counts. The refusal is `rule_refused` and names the parcels: "Bench balance is used by open parcel BATCH-2026-044. Change its smallest step once it is released." (up to five codes, then "and 2 more"; "Retire it once it is released." for a retire). A name or capacity change and a reactivation are never blocked. A refusal writes nothing, so it leaves no audit entry; no schema change. The alternative, keeping the old readability on each weighing (`readability_at_weighing`, which would let an edit through), is a possible later change: FU-EP14-01.
- **Assign (S8):** `updateScaleAssignment` stores the counter as the owner typed it, trimmed, at most 40 characters; null clears it; blank text is `validation` on `counterKey` ("Name the counter this scale sits at, or clear the assignment."). One shop, no branch (D7): the contract is `strict`. A retired scale is reactivated first, a stale version is `conflict`, and the stored value saved again writes nothing. It never blocks on open parcels (a counter moves no ceiling) and does not stop any staff member picking any active scale. Staff have no counter yet, so the picker keeps name order (S8 AC2, S9 AC3; FU-EP14-02).
- **Audit (S12):** one entry per committed change, in the same transaction as the change: `scale_added` (before none, after name, readability, capacity, status), `scale_edited` (the changed fields), `scale_retired` and `scale_reactivated` (status before and after). Entity type `scale`, entity id the scale code. Weights are integer units of 0.0001 g under the keys `readabilityG` and `capacityG` (1 and 10 for 0.0001 g and 0.001 g), which the security log shows as grams. `scale_assigned` is written by the assignment (before and after `counterKey`). The owner reads them in the security log by entity (the scale code); staff are refused.
## Last scale for the session (S9)
`user_scale_preference` holds one row per user: the scale and the session (`sessions.id`) that picked it. `readMyLastScale` returns the scale only while that session is live (`ended_at is null and expires_at > now`) and the scale is active. So:
- the same user on a second device sees the scale while the session that picked it is live;
- sign-out (EP-04-S11) or expiry (EP-04-S12) of that session clears the default, with no change to the auth code;
- a retired scale is never the default.
The router passes the session id to handlers as `ctx.sessionId` (`OperationCtx`). `setMyLastScale` writes no audit entry: it is the caller's own preference, not a shop record (`AUDIT_EXEMPT_OPERATIONS`).
Until staff have a counter (S8, FU-EP14-02), the default when nothing is remembered is the first active scale in name order (`pickerDefault`).
## Ceiling (S10, G10)
The ceiling is Σ ½ × readability over the weighings. Half of 0.0001 g is not a whole stored unit, so it is held as a whole count of 0.00005 g half-steps, which is the sum of the readability units of every weighing: 13 bench weighings give 13, one platform weighing plus 300 bench weighings give 400. Nothing is stored for it. A gap of `g` units of 0.0001 g is within the ceiling when `2 × |g| ≤ halfSteps` (`withinCeiling`, for EP-23).
The ceiling is shown exactly: four decimals when the count is even (`"0.0200"`), a fifth only for a half-step (`"0.00065"`). The line reads "13 weighings × ½ × 0.0001 g = 0.00065 g" for one scale and "300 × 0.00005 + 1 × 0.005 = 0.0200 g" for several. A retired scale still counts, because old weighings stay valid. Mockup 14 shows the rounded 0.0007 g; the user decided G10 on 2026-12-01 and chose the exact display.
The scale rows are read `for share`, so one computation sees one version of each scale.
## For EP-21 and EP-23
Both are exported from `packages/api/src/scales/index.ts` and run inside the caller's transaction.
- **EP-23:** `computeCeilingFor(tx, ctx, weighings)` returns the ceiling above, or throws the `validation` refusal for an unknown scale.
- **EP-21:** `checkWeighingScale(tx, ctx, scaleCode, grossUnits)` returns `{ scaleUuid, readabilityUnits, warning }` for a weighing it saves. It refuses an unknown or retired scale with "Pick the scale this was weighed on.", and `warning` is "The bench balance takes up to 600 g." when the weight is above the capacity in the registry. The warning never refuses the save (S11 AC4; FU-054).
## Web
`ScalePicker` (`packages/web/src/components/parcels/ScaleAndWeights.tsx`) reads `listScales` and `readMyLastScale` and offers the active scales as "Bench balance · 0.0001 g". A row with no scale of its own shows the remembered scale, else the first active one. A pick calls `setMyLastScale`, which refetches `readMyLastScale`. If the remembered scale cannot be read there is no remembered default. `WeightField` takes a `warning`, shown with an icon and `role="status"` in place of the hint, and `parcel-arrival` and `parcel-tag` pass `capacityWarning(scale, gross)`. The rest of those two screens still runs on the prototype store until EP-21; the scale codes are the same in both.
The `scales` screen (owner rail "Scales & rules") reads `listScales` with `includeRetired` and shows each scale as "reads to 0.0001 g · up to 600 g" with its exact half step, a Retired mark, Edit (active scales), Retire and Reactivate. The owner also has a counter field per active scale ("Save counter"; empty clears it); the counter shows beside the scale for everyone. Add and edit run the shared checks before sending and show the server's field sentence under the field; any other refusal (a conflict, a scale in use) shows beside the buttons. A save refetches `listScales`, so the picker offers a new scale at once. Staff who open the route see the list and no controls.
## Acceptance criteria
| Story / AC | Test |
| --- | --- |
| S1 AC1 columns, status values, nullable fields, version 1 | `packages/api/test/db/scale-schema.test.ts` |
| S1 AC2 "reads to 0.0001 g · up to 600.0000 g" | `packages/api/test/scales/list-scales.test.ts` |
| S1 AC3 readability and capacity above zero | `packages/api/test/db/scale-schema.test.ts` |
| S1 AC4 staff see active scales, the owner adds retired ones | `packages/api/test/scales/list-scales.test.ts` |
| S1 AC5 a karigar is refused | `packages/api/test/scales/list-scales.test.ts`, `packages/api/test/permissions/role-matrix.test.ts` |
| S1 AC6 the location is set by the server | `packages/api/test/db/scale-schema.test.ts` |
| S2 AC1 the two seeded scales | `packages/api/test/db/seed.test.ts` |
| S2 AC2 a second run creates nothing | `packages/api/test/db/seed.test.ts` |
| S2 AC3 picker labels | `packages/web/src/components/parcels/scale-picker.test.tsx`, `packages/api/test/scales/list-scales.test.ts` |
| S2 AC4 not in production | `packages/api/test/db/seed.test.ts` |
| S9 AC1 to AC5 | `packages/api/test/scales/last-scale.test.ts`; the picker default in `scale-picker.test.tsx` |
| S10 AC1 to AC5 | `packages/api/test/scales/compute-ceiling.test.ts`, `packages/shared/test/scale-registry.test.ts` |
| S10 AC6 500 weighings under 10 ms | `packages/shared/test/scale-registry.test.ts`, `packages/api/test/scales/compute-ceiling.test.ts` |
| S11 AC1 to AC3, AC5 | `packages/shared/test/scale-registry.test.ts`, `packages/web/src/components/parcels/scale-picker.test.tsx` |
| S11 AC4 the server sentence from the registry | `packages/api/test/scales/check-weighing-scale.test.ts` |
| S8 AC1, AC4, AC5 (AC2 waits for a staff counter) | `packages/api/test/scales/update-scale-assignment.test.ts`, `packages/shared/test/scale-registry.test.ts`; web `components/settings/scale-admin.test.tsx` |
| S3 AC1 to AC6 | `packages/api/test/scales/create-scale.test.ts`, `packages/shared/test/scale-registry.test.ts` ("the fields the owner types"); web `components/settings/scale-admin.test.tsx` |
| S4 AC1 to AC5 | `packages/api/test/scales/scale-owner-only.test.ts`, `packages/shared/test/permissions.test.ts`, `packages/api/test/permissions/role-matrix.test.ts` |
| S5 AC1 to AC5 | `packages/api/test/scales/update-scale.test.ts` |
| S6 AC1, AC3 to AC5 (AC2 is the later alternative, FU-EP14-01) | `packages/api/test/scales/update-scale.test.ts` ("S6: open parcels that use the scale"), `packages/shared/test/scale-registry.test.ts` (the sentence) |
| S7 AC1 to AC5, and the in-use rule | `packages/api/test/scales/update-scale-status.test.ts` |
| S12 AC1, AC2, AC5 | `create-scale.test.ts`, `update-scale.test.ts`, `update-scale-status.test.ts` |
| S12 AC3 | `packages/api/test/scales/scale-audit.test.ts`, `update-scale-status.test.ts`, `update-scale-assignment.test.ts` |
| S12 AC4, AC6 | `packages/api/test/scales/scale-audit.test.ts`; every operation has an audit case in `test/audit/every-operation-audits.test.ts` |
| Screen | web `components/settings/scale-admin.test.tsx` |

## Return weighing (EP-46)
A return from approval uses the same ceiling rule as the parcel gate: the gap must be within half the readability of the scale used for the return plus half that of the scale the piece was tagged on (`compareReturnWeight`, `withinCeiling`).
