# Scale registry (EP-14)
The shop's scales, the scale each staff member picked last, and the match ceiling computed on the server from the scales a parcel was weighed on. Code: `packages/api/src/scales/`; contract: `packages/shared/src/contract/scales-contract.ts`; rules and sentences: `packages/shared/src/domain/scale-registry.ts`; schema: migration `20261201T0759_ep14_scale_registry.sql` (extends `scales` from `0002_master_records.sql`, adds `user_scale_preference`).
Built in this slice: EP-14-S1, S2, S9, S10 and S11. Registering, editing, retiring and assigning scales (S3 to S8) and their audit entries (S12) are not built; the `scales` screen is still the prototype. See FU-053.
Readability and capacity are integers of 0.0001 g in the database and the contract (`readabilityUnits`, `capacityUnits`), with the four-decimal gram strings beside them (`readabilityG`, `capacityG`). D9 is decided: weights are typed by hand, so the registry has no model, port or serial number; reading from the balance is EP-36.
## Operations
| Operation | Kind | Who | Input | Answer |
| --- | --- | --- | --- | --- |
| `listScales` | list | staff, owner | `{ cursor?, pageSize?, includeRetired? }` | page of `{ id, name, readabilityUnits, readabilityG, capacityUnits, capacityG, status, counterKey, version }`, active scales in name order; `includeRetired: true` adds the retired ones |
| `readMyLastScale` | read | staff, owner | `{}` | `{ ok, scaleId }`, the code of the scale the caller picked last, or `null` |
| `setMyLastScale` | command | staff, owner | `{ scaleId }` | `{ ok }` |
| `computeCeiling` | read | staff, owner | `{ weighings: [{ scaleId }] }` (at most 5000) | `{ ok, ceiling: { halfSteps, ceilingG, weighings, line, rows: [{ scaleId, name, readabilityG, halfStepG, count, halfSteps }] } }` |
`scaleId` is the scale code (`SC-BENCH`, `SC-PLAT`); the uuid never leaves the server. A karigar is refused all four with "A karigar can only work on their own jobs.". An unknown or retired scale in `setMyLastScale` is `validation` on `scaleId`, and an unknown scale in `computeCeiling` is `validation` on `weighings.<index>.scaleId`, both with "Pick the scale this was weighed on.". `upsertScale` stays in `PLANNED_OPERATIONS` with its owner-only rule.
## Last scale for the session (S9)
`user_scale_preference` holds one row per user: the scale and the session (`sessions.id`) that picked it. `readMyLastScale` returns the scale only while that session is live (`ended_at is null and expires_at > now`) and the scale is active. So:
- the same user on a second device sees the scale while the session that picked it is live;
- sign-out (EP-04-S11) or expiry (EP-04-S12) of that session clears the default, with no change to the auth code;
- a retired scale is never the default.
The router passes the session id to handlers as `ctx.sessionId` (`OperationCtx`). `setMyLastScale` writes no audit entry: it is the caller's own preference, not a shop record (`AUDIT_EXEMPT_OPERATIONS`).
With no counter assignments yet (S8), the default when nothing is remembered is the first active scale in name order (`pickerDefault`).
## Ceiling (S10, G10)
The ceiling is Σ ½ × readability over the weighings. Half of 0.0001 g is not a whole stored unit, so it is held as a whole count of 0.00005 g half-steps, which is the sum of the readability units of every weighing: 13 bench weighings give 13, one platform weighing plus 300 bench weighings give 400. Nothing is stored for it. A gap of `g` units of 0.0001 g is within the ceiling when `2 × |g| ≤ halfSteps` (`withinCeiling`, for EP-23).
The ceiling is shown exactly: four decimals when the count is even (`"0.0200"`), a fifth only for a half-step (`"0.00065"`). The line reads "13 weighings × ½ × 0.0001 g = 0.00065 g" for one scale and "300 × 0.00005 + 1 × 0.005 = 0.0200 g" for several. A retired scale still counts, because old weighings stay valid. Mockup 14 shows the rounded 0.0007 g; switching the display to round up to four decimals changes only `halfStepsToGrams`, not the comparison (FU-055).
The scale rows are read `for share`, so one computation sees one version of each scale.
## For EP-21 and EP-23
Both are exported from `packages/api/src/scales/index.ts` and run inside the caller's transaction.
- **EP-23:** `computeCeilingFor(tx, ctx, weighings)` returns the ceiling above, or throws the `validation` refusal for an unknown scale.
- **EP-21:** `checkWeighingScale(tx, ctx, scaleCode, grossUnits)` returns `{ scaleUuid, readabilityUnits, warning }` for a weighing it saves. It refuses an unknown or retired scale with "Pick the scale this was weighed on.", and `warning` is "The bench balance takes up to 600 g." when the weight is above the capacity in the registry. The warning never refuses the save (S11 AC4; FU-054).
## Web
`ScalePicker` (`packages/web/src/components/parcels/ScaleAndWeights.tsx`) reads `listScales` and `readMyLastScale` and offers the active scales as "Bench balance · 0.0001 g". A row with no scale of its own shows the remembered scale, else the first active one. A pick calls `setMyLastScale`, which refetches `readMyLastScale`. If the remembered scale cannot be read there is no remembered default. `WeightField` takes a `warning`, shown with an icon and `role="status"` in place of the hint, and `parcel-arrival` and `parcel-tag` pass `capacityWarning(scale, gross)`. The rest of those two screens still runs on the prototype store until EP-21; the scale codes are the same in both.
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
