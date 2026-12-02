# Leads (EP-28): manual intake and inbox

Contract: `packages/shared/src/contract/leads-contract.ts` (plus `markLeadLost`, handler `packages/api/src/services/mark-lead-lost.ts`). Handlers: `packages/api/src/leads/`. Domain rules (SLA, states): `packages/shared/src/domain/leads.ts`. Screens: `packages/web/src/components/leads/` (`LeadInbox.tsx`, `LeadDrawer.tsx`, `LeadCreate.tsx`). Migration: `packages/api/migrations/20261202T1148_ep28_leads.sql`.

## Operations and roles
All six use the rule `shopFloor`: staff and owner may call them; a karigar is refused `forbidden` and cannot open the leads screens.

| Operation | Kind | Input → answer |
| --- | --- | --- |
| `createLead` | command | name, phone (the server links the customer from its own phone match; a sent `customerId` is ignored), neededBy (YYYY-MM-DD), note, items (at most 50: style, qty, approxWeightG), attachmentFileIds (at most 5; the form sends one). Stores the lead (`LD-<IST year>-NNN`), its lines and photos (EP-09 attachments, owner `lead`, role `reference`), sets the SLA timer, writes `lead_created` (and `file_attached` per photo) and emits `lead.alert` `{ phase: 'arrived' }`. |
| `listLeads` | read, paged | tab `glance` / `worked` / `all` → rows `{ leadId, title, source, state, confidence, arrivedAt, takenByName, takenAt, ageLabel, sla, version }` and counts `{ glance, worked, all }`. Age and SLA labels come from the server. |
| `readLead` | read | `{ leadId }` → row plus customerName, phone, customerId, neededBy, note, lostReason, slaBreachedAt, items (weight as a four-decimal string), attachmentFileIds. |
| `startWorkingLead` | command | `{ leadId }` → state `being_worked`, takenAt now; takenBy stays the taker already recorded (the creator of a counter lead), else the caller. Stops the SLA clock; `lead_work_started`. The row is locked: of two callers at once, one takes it and the other gets the lead back showing who did. Not `opened`: `needs_glance` is refused, any other state is returned unchanged. |
| `markLeadLost` | command | `{ leadId, reason }` → state `lost`, `lost_reason`; `lead_lost`. Empty reason: `rule_refused` "Say why the lead was lost."; converted lead: `rule_refused`; already lost: returned unchanged with no second entry. The row is locked, so two parallel calls give one change and one unchanged result. |
| `readLateLeads` | read | `{}` → count, sentence (null when none is late) and items, for the EP-32 Decisions card. |

Refusals of `createLead`: `rule_refused` for the name, items and item-name sentences; `validation` on `neededBy`, `items.N.qty`, `items.N.approxWeightG`, `attachmentFileIds`.

## Decisions
| Question | Answer |
| --- | --- |
| A2 clock or shop hours | Clock hours (EP-13-S11 not built; FU-EP28-02). |
| A3 audience | Setting `lateLeadAudience`; staff first, owner after `lead_escalation_minutes` (240). Built by EP-11. |
| G25 expiry | No automatic expiry; staff close old leads with Mark lost. S12 Deferred (FU-EP28-01). |
| G7 match | Phone only; the name datalist is removed. One phone per customer, so S5 AC5 does not apply. |
| Takeover | First taker keeps `takenBy`; no takeover or reassign (FU-EP28-06). |
| Clock stop | At `being_worked`. |
| Empty lost reason | Required: "Say why the lead was lost." (wording for owner review, FU-EP28-07). |
| Lead code year | Asia/Kolkata year; other codes keep the UTC year (FU-EP28-07). |
| WhatsApp / email intake | Not built; seam `insertLead` (FU-EP28-04). |
| Design master | Not on this base (FU-EP28-05). |

## Audit kinds
Existing kinds, no kind migration: `lead_created`, `lead_work_started` (the story's `lead_started`), `lead_lost`, `lead_marked_late` (the story's `lead_late`, written by the SLA job with `limitHours` and `audience`). The security log has a "Leads" group.

## Live events
`lead.alert` (entity `lead`, read `readLead`) is emitted on create (`phase: 'arrived'`), start working, mark lost and by the SLA job when a lead goes late. Its outbox payload is `{ state, source, slaPhase }` (plus `phase: 'arrived'` on create), from `leadAlertPayload` in `packages/shared/src/domain/leads.ts`; never a phone or name. Screens get the entity id and version only (EP-07) and refetch. The web refetches `listLeads`, `readLead` and `readLateLeads` on it. A karigar gets no lead event. Reconnect and catch-up are EP-07/EP-08.

## Intake seam
`insertLead(tx, shop, draft)` and the `LeadDraft` type are exported from `packages/api/src/leads/index.ts`. It stores the lead and its lines and sets the SLA timer; the caller writes the audit entry and emits `lead.alert`. EP-12 (WhatsApp) and EP-29 (email PO) use it with `state: 'needs_glance'`.

## Acceptance map
| Story | ACs → test |
| --- | --- |
| S1 store | AC1-4 `api/test/db/lead-tables.test.ts`; AC5 `api/test/db/seed.test.ts` |
| S2 create | AC1-5 `api/test/leads/create-lead.test.ts`; web `leads-screens.test.tsx` (re-read after create, sentences, field refusals) |
| S3 items | AC1-5 `create-lead.test.ts`; web AC3-5 `leads-screens.test.tsx` |
| S4 photo | AC1, 2, 4, 5 `api/test/leads/lead-photo.test.ts`; AC3 and AC4 web `leads-screens.test.tsx`, `api/file-upload.test.ts` |
| S5 phone match | AC1-4 `create-lead.test.ts`, web `leads-screens.test.tsx`; AC5 not applicable |
| S6 inbox | AC1-5 `api/test/leads/inbox.test.ts`; web `leads-screens.test.tsx`, karigar route `nav.test.ts` |
| S7 tabs | AC1-5 `inbox.test.ts`; web AC1, AC5 `leads-screens.test.tsx` |
| S8 SLA | AC1-4 and AC5 clock-hours half `shared/test/leads.test.ts`; shop-hours half FU-EP28-02 |
| S9 late | AC1 `api/test/jobs/lead-sla.test.ts`; AC2/3 EP-11 `test/notifications/event-rules.test.ts`, `lead-escalation.test.ts`; AC4 EP-10 S6 AC2 in `lead-sla.test.ts`; AC5 data `inbox.test.ts` (`readLateLeads`), card FU-EP28-03 |
| S10 start | AC1-5 `api/test/leads/start-working.test.ts`; web `leads-screens.test.tsx` |
| S11 lost | AC1-5 `api/test/services/mark-lead-lost.test.ts`; web AC3 `leads-screens.test.tsx` |
| S12 expiry | Deferred (G25), FU-EP28-01 |
| S13 live | AC1, AC5 `api/test/leads/lead-live.test.ts`; AC1 counts `inbox.test.ts`; AC3 `start-working.test.ts`; AC4 EP-07/EP-08 `test/live`; AC2 card half FU-EP28-03 |
| S14 audit | AC1, AC4 `create-lead.test.ts`; AC2 `mark-lead-lost.test.ts`; AC3 `lead-sla.test.ts`; AC5 `api/test/audit/audit-log-reads.test.ts`, `shared/test/audit-log.test.ts` |

## Open items
FU-EP28-01 to FU-EP28-07 in [../followups.md](../followups.md). Reading choices without a product rule: the drawer "Open" replaces the prototype `lead-review` / `lead-convert` links; an unsure `needs_glance` row shows "Fields to confirm"; the form allows one photo; phone match fires on blur with 10+ digits and fills only an empty name.
