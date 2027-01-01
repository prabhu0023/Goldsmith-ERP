# Leads (EP-28): manual intake and inbox

Contract: `packages/shared/src/contract/leads-contract.ts` (plus `markLeadLost`, handler `packages/api/src/services/mark-lead-lost.ts`). Handlers: `packages/api/src/leads/`. Domain rules (SLA, states): `packages/shared/src/domain/leads.ts`. Screens: `packages/web/src/components/leads/` (`LeadInbox.tsx`, `LeadDrawer.tsx`, `LeadCreate.tsx`). Migration: `packages/api/migrations/20261202T1148_ep28_leads.sql`.

## Operations and roles
All six use the rule `shopFloor`: staff and owner may call them; a karigar is refused `forbidden` and cannot open the leads screens.

| Operation | Kind | Input → answer |
| --- | --- | --- |
| `createLead` | command | name, phone (the server links the customer from its own phone match; a sent `customerId` is ignored), neededBy (YYYY-MM-DD), note, items (at most 50: style, qty, approxWeightG), attachmentFileIds (at most 5; the form sends one). Stores the lead (`LD-<IST year>-NNN`), its lines and photos (EP-09 attachments, owner `lead`, role `reference`), sets the SLA timer, writes `lead_created` (and `file_attached` per photo) and emits `lead.alert` `{ phase: 'arrived' }`. |
| `listLeads` | read, paged | tab `glance` / `worked` / `all`, optional `order` `newest` / `oldest` (default oldest) → rows `{ leadId, title, source, state, confidence, arrivedAt, takenByName, takenAt, ageLabel, sla, version }` and counts `{ glance, worked, all }`. Age and SLA labels come from the server. |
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
| WhatsApp / email intake | Built by EP-29 through the seam `insertLead`; see [EP-29 automatic intake](#ep-29-automatic-intake). Gmail: see [Gmail lead intake](#gmail-lead-intake). |
| Design master | Not on this base (FU-EP28-05). |

## Audit kinds
Existing kinds, no kind migration: `lead_created`, `lead_work_started` (the story's `lead_started`), `lead_lost`, `lead_marked_late` (the story's `lead_late`, written by the SLA job with `limitHours` and `audience`). The security log has a "Leads" group.

## Live events
`lead.alert` (entity `lead`, read `readLead`) is emitted on create and automatic intake (`phase: 'arrived'`), Check and keep, start working, mark lost and Not an order, and by the SLA job when a lead goes late. Its outbox payload is `{ state, source, slaPhase }` (plus `phase: 'arrived'` on create and intake), from `leadAlertPayload` in `packages/shared/src/domain/leads.ts`; never a phone or name. Screens get the entity id and version only (EP-07) and refetch. The web refetches `listLeads`, `readLead` and `readLateLeads` on it. A karigar gets no lead event. Reconnect and catch-up are EP-07/EP-08.

## Intake seam
`insertLead(tx, shop, draft)` and the `LeadDraft` type are exported from `packages/api/src/leads/index.ts`. It stores the lead and its lines and sets the SLA timer; the caller writes the audit entry and emits `lead.alert`. EP-29's `intakeInboundMessage` (`packages/api/src/leads/intake.ts`) now uses it with `state: 'needs_glance'` for both WhatsApp (EP-12) and email; see below.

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

## EP-29 automatic intake
### Intake path
- **WhatsApp:** EP-12's `whatsapp-webhook` job hands each stored message to `LeadIntake` (`whatsappLeadIntake`), which calls `intakeInboundMessage(tx, shop, now, input)` and fills `whatsapp_inbound_messages.handed_to_lead_code`. Kept media is attached to the lead (role `po`); not-kept notes are added to the message. The `whatsapp-lead-backfill` job hands over, once, the messages stored before EP-29. A backfilled lead arrives, and its SLA starts, at the backfill time (the intake row keeps the original received time), so old messages do not breach their SLA at once and send staff and owner late notices (review 2026-12-03, owner decision).
- **Email:** Amazon SES (ap-south-1) receipt rule → raw MIME in S3 (`EMAIL_INTAKE_BUCKET`) + SNS notification → `POST /api/email/inbound` (SNS signature, topic, bucket and recipient `EMAIL_INBOX_ADDRESS` checked) → `email-intake` job (reads S3, parses with `postal-mime`, stores attachments through EP-09) → `intakeInboundMessage`. SES receipt verdicts (owner decision 2026-12-03): on `virusVerdict` FAIL no attachment is stored and each gets "The attachment was not kept: the mail server found a virus in this email."; on `spamVerdict` FAIL the lead gets "The mail server marked this email as possible spam."; on `spfVerdict` or `dkimVerdict` FAIL it gets "The mail server could not verify the sender of this email." The lead is still made in every case and staff close unwanted ones with Not an order; the receipt rule must keep spam and virus scanning on. Off unless `EMAIL_INTAKE_MODE=ses`; tests use a fake key pair, a fake certificate fetcher and an in-memory email source only.
- Every message is stored once in `inbound_messages` and makes one `needs_glance` lead, unless it is a duplicate (same provider id, or same sender and text within `LEAD_DUPLICATE_WINDOW_MINUTES` = 30), which is linked by `duplicate_of` and makes no lead.
### Decisions
| Question | Answer |
| --- | --- |
| Parser (D10) | No AI parser (user decision 2026-12-02). Staff type items, weights and date on `lead-review`. S5 and S13 Deferred; no ParseRun table or confidence score. |
| Confidence | Text: `unsure`, "What they want" = the text, flagged. No text: `unreadable`, "Could not read", flagged. `clean` only after a keep. |
| How email arrives | Amazon SES → S3 + signed SNS webhook. Not configured yet (FU-EP29-01). |
| Shop inbox | `EMAIL_INBOX_ADDRESS` (env, not a shop setting). |
| Match | G7 phone only (WhatsApp); email leads are not matched. |
| SLA | Clock hours; staff first, owner after 240 min; no expiry; quiet hours 21:00–09:00 IST (EP-11). |
| Retention (owner decision 2026-12-03) | Raw emails and intake messages are kept 12 months. The S3 lifecycle rule deletes raw emails after 365 days; the `inbound_messages` clean-up is not built yet (FU-EP29-03). |
| Thread rule (owner decision 2026-12-03) | Each message is its own lead, as built, for SES email and WhatsApp. Gmail intake is the exception: one lead for each Gmail thread, later messages are follow-ups ([Gmail lead intake](#gmail-lead-intake)). |
| Duplicate window (owner decision 2026-12-03) | 30 minutes, as built. |
| AI parser (owner decision 2026-12-03) | Stays deferred; staff type the fields. |
| Email erasure (owner decision 2026-12-03) | Email intake does not go live until a deletion request also erases email senders and their raw emails in S3 (FU-EP29-03). |
### Readings
1. **Thread rule:** each message makes its own lead (S3 rules' interim rule); true copies are stopped by S12.
2. **Duplicate window:** 30 minutes, a shared constant `LEAD_DUPLICATE_WINDOW_MINUTES` (story default; not a shop setting, so no settings migration or screen). A content match needs non-empty text and the same attachments: the hash covers the normalised text plus the sorted attachment file codes, so the same caption on a different photo is a new lead with its photo. File codes are per message (EP-09 keys an inbound file by message id and item), so this compares file identity, not file bytes: a message with attachments is a copy only by provider message id or email Message-ID, and the same photo and caption sent again is a second lead that staff close with Not an order. A photo-only message is a duplicate only by provider message id, so two different photos are never merged. Comparing file bytes is not built (FU-EP29-04). An approved EP-39 deletion run also clears the linked leads' message and field values, sets their title to "Erased customer", and the sender, subject, text and hash of their intake messages (the sender becomes `erased`), and removes files kept only on a copy.
3. **InboundMessage table:** a new channel-neutral `inbound_messages` table is the lead-intake record for both channels; EP-12's `whatsapp_inbound_messages` stays the webhook/transport record and keeps working unchanged (its `handed_to_lead_code` is now filled). Renaming EP-12's table would rewrite EP-12 code already on main for no behaviour gain. Attachment ids are file codes in a `text[]`, as EP-12 stores `media_file_ids`.
4. **Shop inbox** is the env value `EMAIL_INBOX_ADDRESS`, not a shop setting (it must match the domain's MX setup).
5. **Not-kept attachment note** uses EP-12's existing sentence `inboundNotKeptNote(reason)` ("The attachment was not kept: …") for both channels; the story wording was marked "proposed".
6. **Email message text** is the `text/plain` part, else the HTML part with tags removed. The email title is the subject, else "Email from <sender>" (S2 AC5). Customer name is the From display name, else the address; phone null (no parser, so S7 AC3 does not apply).
7. **Arrival time:** WhatsApp `whatsapp_inbound_messages.received_at` (passed in the handoff); email the SES `mail.timestamp`.
8. **Keep** sentences are the S9 ones ("Add at least one item the customer wants.", "The needed-by date is not a valid date."), separate from EP-28's create sentences. After a keep the screen returns to `leads`; the drawer's "Convert this lead" button opens `lead-convert` (EP-30, below).
9. **Read Lead for review** is `readLead` extended (message, sender, received time, fields, copies), not a second read: `lead.alert` already refetches `readLead`, and the drawer keeps working.
10. **Convert guard (S9 AC4, epic AC4):** shared `assertCanConvert(state)` with "Check and keep this lead before converting it."; EP-30's `assertCanRoute` calls it before a link or a make send, so the same sentence reaches both.
11. **Email parsing library:** `postal-mime` (no dependencies, ships its own types, ESM) in `packages/api`; chosen over `mailparser`, which needs `@types/mailparser` and pulls several packages.
12. **Email ids:** `provider_message_id` is SES's message id and the `Message-ID` header is kept in `email_message_id`. S1 AC2 calls the email message id the provider id, but S1 AC3's unique key would then block the second row S12 AC1 requires; SES is the provider, so its id is the provider id and a repeated header is always a duplicate.
13. **SES S3 read** uses the AWS SDK default credential chain (`@aws-sdk/client-s3`, already a dependency) in `EMAIL_INTAKE_REGION` (default `ap-south-1`); no access key variable is added.
### Operations
| Operation | Kind | Notes |
| --- | --- | --- |
| `readLead` | read | Extended with `message`, `senderLabel`, `receivedAt`, `fields` (`check`: `sure` / `check this`) and `copies` (`count`, `lastAt`). |
| `confirmLead` | change, shop floor | `{leadId, version, customerName, phone?, neededBy, items}`: staff check and keep a `needs_glance` lead; it becomes `opened`, `clean`, taken by them; corrected values are kept on `lead_fields`. |
| `markLeadNotAnOrder` | change, shop floor | `{leadId}`: closes the lead as lost with reason "Not an order"; message, files and inbound row are kept. |
### Audit kinds
`lead_created` by System (WhatsApp intake) / System (email intake); `lead_confirmed` (before/after of changed fields, phone masked); `lead_not_an_order` (new kind, "Lead closed: not an order"). All in the "Leads" group.
### SES set-up (FU-EP29-01)
1. Verify the shop's domain in SES in ap-south-1 (Mumbai).
2. Add an MX record for the inbox domain pointing to `inbound-smtp.ap-south-1.amazonaws.com`.
3. Create a receipt rule for `EMAIL_INBOX_ADDRESS` with an S3 action writing to `EMAIL_INTAKE_BUCKET` and an SNS topic (`EMAIL_INTAKE_SNS_TOPIC_ARN`).
4. Subscribe the topic over HTTPS to `https://<api host>/api/email/inbound`; the api confirms the subscription itself.
5. Add an S3 lifecycle rule on the bucket that deletes raw emails 365 days after they arrive (owner decision 2026-12-03: 12 months).
6. Give the api's IAM role `s3:GetObject` on the bucket (no access key variable).
7. Optional: forward an existing Gmail inbox to the SES address.
Then set `EMAIL_INTAKE_MODE=ses` and the `EMAIL_INTAKE_*` variables (`.env.example`).
### Acceptance map (EP-29)
| Story | AC → test (under `packages/api/test/` unless named) |
| --- | --- |
| S1 | AC1 (02:14 IST → 20:44 UTC), AC2, AC3 unique, AC4 `sms` and dangling `duplicate_of` refused, AC5 corrected value/by half → `db/inbound-messages.test.ts`; AC5 score/ParseRun half not built (no parser) |
| S2 | AC1 one message + one lead `email`/`needs_glance`, message = body, "by email" row → `email-intake/email-intake-job.test.ts`; AC2 arrivedAt = SES time, "within time · 8 h left" → same; AC3 missing/wrong SNS signature refused, nothing stored, log has no body/address → `email-intake/email-webhook.test.ts`, `email-intake/sns-verify.test.ts`; AC4 other mailbox refused → `email-webhook.test.ts`; AC5 title subject / "Email from <sender>", confidence `unsure` → `email-intake-job.test.ts` |
| S3 | AC1 lead from Ramesh's text, `inbound_messages.lead_id` → `leads/intake-whatsapp.test.ts`; AC2 arrivedAt from receivedAt, "arrived … ago" → same; AC3 retried handoff gives one lead → same; AC4 second message in a thread is its own lead → same; AC5 STOP not handed over → same (with EP-12 `whatsapp/inbound.test.ts`) |
| S4 | AC1 image stored once and attached → `intake-whatsapp.test.ts`; AC2 JPEG + PDF in order → `email-intake-job.test.ts`; AC3 refused file, lead still made, note on the message → both files; AC4 redelivery one file and one attachment → both files; AC5 signed link, karigar not_found → `leads/read-lead-review.test.ts` (EP-09 `files` tests) |
| S6 | AC1 photo-only → `unreadable`, "Could not read" flagged, title "A photo we could not read · +91 90037 44120" → `intake-whatsapp.test.ts`; AC2 SLA from arrival, late label → same; AC5 "Unknown sender" + phone → same; AC3, AC4 not applicable (no parser) |
| S7 | AC1 CU-004 linked, Customer "sure" → `intake-whatsapp.test.ts`; AC2 no match, no customer created → same; AC5 erased customer not matched → same; AC3, AC4 not applicable |
| S8 | AC1–AC3 server half (message, received time, fields with sure/check this, photo link) → `leads/read-lead-review.test.ts`; AC1–AC5 screen → `packages/web/src/components/leads/lead-review.test.tsx`; AC5 karigar `forbidden` → `read-lead-review.test.ts` |
| S9 | AC1 fixed date kept, `opened`, `clean`, flags clear, corrected value/by, takenBy → `leads/confirm-lead.test.ts`; AC2 already opened → same; AC3 three sentences → same + web test; AC4 convert guard → `packages/shared/test/leads.test.ts`; AC5 two keeps at once → `confirm-lead.test.ts` |
| S10 | AC1 lost "Not an order", timer cancelled → `leads/not-an-order.test.ts`; AC2 glance count −1 → same (listLeads counts); AC3 converted refused → same; AC4 second call unchanged, one entry → same; AC5 message, files, inbound row kept → same |
| S11 | AC1 Priya's reply → broadcastId, CU-002, title → `leads/intake-broadcast-reply.test.ts`; AC2 "What they want" = reply flagged, `unsure` → same; AC3 no replied-to id → ordinary lead → same; AC4 STOP no lead → same; AC5 live `lead.alert` → same |
| S12 | AC1 email twice same Message-ID → `email-intake-job.test.ts`; AC2 same text 3 min apart linked, no timer; AC3 other sender / outside window new lead; AC5 two workers one lead, same caption on two different files is two leads → `leads/intake-duplicates.test.ts`; AC4 "Sent 2 times" → `read-lead-review.test.ts` + web test |
| S14 | AC1, AC2 `lead_confirmed` before/after date and units → `confirm-lead.test.ts`; AC3 `lead_not_an_order` → `not-an-order.test.ts`; AC4 `lead_created` System (WhatsApp intake) → `intake-whatsapp.test.ts`; AC5 rollback writes nothing and the "Leads" group → `confirm-lead.test.ts`, `audit/audit-log-reads.test.ts`, `packages/shared/test/audit-log.test.ts` |
| S5, S13 | Deferred (no AI parser) |
## EP-30 lead conversion
A lead is converted when every line has a route: a link to an in-stock piece (a reference only, no hold) or a make job from an order copy. Billing stays EP-26 `stockOut`, unchanged. No story creates or links a customer at conversion (the customer is linked at intake by phone, G7), and nothing is sent to the customer. Contract: `packages/shared/src/contract/lead-routing-contract.ts`; shared rules `packages/shared/src/domain/lead-routing.ts`; handlers `packages/api/src/leads/`; screens `LeadConvert.tsx` (route `lead-convert`) and `packages/web/src/components/jobs/OrderCopyPage.tsx` (route `order-copy` with a lead line). Migration: `packages/api/migrations/20261203T0459_ep30_lead_routes.sql`.
### Operations
All four use the rule `shopFloor` (a karigar is refused `forbidden` and gets no lead or piece data). The make route is not a separate operation: `createOrderCopyAndJob` takes an optional `leadId` and `lineNo`.
| Operation | Kind | Input → answer |
| --- | --- | --- |
| `readLeadRouting` | read | `{ leadId }` → title, customerName, neededBy (shop date), state, version, lineCount, routedCount and `lines`: `{ lineNo, name, style, qty, approxWeightG (four decimals), route }`. A route is `null`, a stock route `{ routedAt, routedByName, piece: { tagNo, name, kind, grossG, pureGoldG, status, gone } }` (`gone` is `sold` for a billed piece, `scrapped` for a scrapped one, else null; a stopped piece is not gone) or a make route `{ routedAt, routedByName, job: { jobId, status, karigarName } }`. A lost lead still reads. |
| `listLeadLineMatches` | read, paged | `{ leadId, lineNo, cursor?, pageSize? }` → `{ tagNo, name, kind, purity, grossG, pureGoldG }`, closest to the line weight first, then by tag; no value field. |
| `linkLeadLineToStock` | command | `{ leadId, lineNo, tagNo }` → `{ ok, lead: { leadId, state, version, routedCount, lineCount } }`. Records the piece on the line; the piece row is read, never locked or written. |
| `unlinkLeadLine` | command | `{ leadId, lineNo }` → the same answer. Clears the route of a stock line; no piece row is written. |
| `createOrderCopyAndJob` | command (create) | With `leadId` (lead code) and `lineNo`, the same transaction routes the line to make with the new job (details in [api.md](api.md#lead-conversion-ep-30) and [order-copy.md](order-copy.md)). |
### Line id
A line is addressed by the lead code and `lineNo`, the zero-based `lead_items.position` (unique per lead; `confirmLead` rewrites lines only for a `needs_glance` lead, so the position holds once a lead is opened). `lead_items.code` is null for real leads, so it cannot be the id. The order copy route carries it as `{ leadId, lineNo }` with `lineNo` as a string.
### Rules
- One server function, `settleLeadState` (`packages/api/src/leads/settle-lead-state.ts`), runs in every link, unlink and make send, under the lead row lock, through the shared `settledLeadState`. `opened` becomes `being_worked` on the first routed line (`takenBy` set to the caller only when empty, `takenAt` the server time, the SLA timer cancelled on the move out of `opened`); every line routed makes `converted`; an unlink of a converted lead gives `being_worked`; a lead with no lines never converts. It writes and emits nothing when the state does not change, and refuses a stale lead version.
- `assertCanRoute`: `needs_glance` is refused with "Check and keep this lead before converting it." (EP-29-S9 guard) and `lost` with "This lead is closed.".
- Link: the line must be unrouted ("That line has already been routed."), quantity 1 and the piece `in_stock`. Link and unlink take no lead version from the screen and no `Idempotency-Key`: the loser of two calls gets the already-routed sentence from the row lock (FU-EP30-02).
- Matching is computed on the server: `pieces.status = 'in_stock'`, the integer window `5 × |weight − approx| ≤ approx` against pure gold or gross (a line with no weight matches on kind alone), and the shared kind rule `lineKindMatches` (case-insensitive containment either way, or every word of three letters or more of the line name found in the piece kind). A piece with no kind matches nothing. A piece linked to another lead's line is still listed.
- Lock order of a make send: lead row, then metal pool, then karigar. Any refusal rolls back the order copy, job, pool entry and line. The karigar's job payload carries no lead id, customer name or phone.
- A stock line's gone mark is derived on the server at read time, so a reload or reconnect shows it, not only a missed event.
### Sentences
| Case | Sentence |
| --- | --- |
| Line already routed | "That line has already been routed." |
| Lead lost (proposed) | "This lead is closed." |
| Piece not in stock | "TAG-8841 is not in stock." |
| Line already holds its quantity | "This line asks for 2. 2 pieces are already linked." |
| The same tag twice on one lead | "TAG-8841 is already linked to this lead." |
| Make a stock lead / link a make lead | "This lead is already being sold from stock. Start a new lead to make it." / "This lead is already being made. Start a new lead to sell it from stock." |
| Unlink a piece sold for the lead | "TAG-8841 has been sold, so it cannot be unlinked." |
| Unlink on a line of several pieces with no tag | "This line has several pieces. Say which one to unlink." |
| A linked tag sold on another lead | "TAG-8841 was sold on another lead. Unlink it and link a new tag." |
| Mark lost after a sale | "A lead with a sale cannot be marked lost." |
| Unlink, line not routed | "That line is not linked to stock." |
| Unlink, make line (proposed) | "Only a line linked to stock can be unlinked." |
| After a link (proposed) | "Not reserved. Anyone can still sell TAG-8841." |
| Piece sold, scrapped, stopped (proposed) | "TAG-8841 has been sold. Pick another piece or make it." / "… has been scrapped. Pick another piece or make it." / "TAG-8841 is stopped and cannot be sold right now." |
| Make send with one of lead and line (proposed) | "Say which line of the lead this is." |
The convert screen shows the heading "{title before the first ·} · what happens to this lead?" and the subtitle "{customer} · 2 Temple Harams and 1 Kundan Choker · needed by 20 Nov". The plural rule is plain: a line name gets an "s" when its quantity is above 1 and it does not already end in "s". The wording the stories mark "proposed", the plural rule and the screen texts not in the stories are listed for owner review in FU-EP30-02.
### The five open questions
Epic section 17 is not decided. The interim behaviour the stories give is built and no answer is chosen (FU-EP30-03):
| Question | Built now |
| --- | --- |
| Is the customer told when a made piece is ready (D8)? | Nothing is sent to the customer; no notification rule, no WhatsApp call. |
| Does a line whose piece was sold stay routed? | It keeps its route and counts toward converted (`settledLeadState` counts any line with a route). |
| Can a quantity 2 line be split? | Decided (sell from stock): a lead is sold from stock or made, not both. A line takes up to its quantity in pieces and can be sold in part. |
| Can one line link several pieces? | Decided: yes, up to its quantity, in `lead_item_pieces`; `route_piece_id` stays as the first piece. |
| A4: a piece with an open edit proposal? | No check: matching and linking read `status = 'in_stock'` only, so it can be listed and linked. |
### Sell a lead from stock
Owner decisions are in `.agents/tasks/lead-sell-from-stock/report.md` §9. A lead is fulfilled from stock or made, not both: a stock lead (stock lines, no make line) refuses a make send, a make lead refuses a link, and a legacy lead that already mixes both keeps the old rules. There is no `leads.fulfilment` column; `readLeadRouting` derives `fulfilment` (`stock`, `make`, `mixed` or null) and `soldLineCount` from the lines.
- A line links several pieces, up to its quantity (null counts as 1), in `lead_item_pieces` (migration `20261212T1326_lead_sell_from_stock.sql`). Unlink takes an optional `tagNo`; a piece sold for the lead cannot be unlinked, and the route is cleared with the last piece.
- A stock lead is `being_worked` once linked and `converted` when every line has sold pieces at or above its quantity (`settledStockLeadState`). Linking alone never converts it.
- The sale is the EP-26 `stockOut` with `leadId` (and an optional `customerId`); see [stock-out.md](stock-out.md#a-sale-for-a-lead). A lead with a sale cannot be marked lost. No hold, no reversal, no amount, no message to the customer.
- Web: the convert screen lists each linked piece with its own Unlink, offers another match and a free stock search (`listPieces`, `can_sell`) until the line is full, hides "Make it" on a stock lead and the link controls on a make lead with the server sentence, and the foot reads "N of M lines sold" with "Sell these pieces", which opens `stock-out` with the lead and its unsold linked tags.
### Audit kinds
`lead_sold_from_stock` (written by `stockOut` for a lead sale: entity the lead code, reference the stock-out code, after `{ state, stockOutId, tags }`, no name or phone) joins the "Leads" group.

`line_linked_stock`, `line_unlinked` and `line_routed_make` (the "Leads" group of the security log). Each entry has entity `lead` and the lead code as entity id, the reference is the tag (the job code for a make route), `detail` is `{"lineNo":n}`, and before and after hold `{ state, pieceId }` (or `jobId`) with ids as codes, never a name or phone. The make send also keeps `order_copy_job_created` (the story's `order_copy_sent`), whose `after.leadId` is now the lead code. A refused call writes no entry. `routeLeadItemToStock` in `TRANSITION_AUDIT_KINDS` points at `line_linked_stock`; the older kind `lead_item_routed_to_stock` stays in the list.
### Live behaviour
No new topic. A change of lead state emits `lead.alert` (staff and owner, never a karigar) once, and nothing when the state stays the same. A link or unlink emits no piece event. The convert screen refetches `readLeadRouting` and `listLeadLineMatches` on `piece.billed`, `piece.scrapped`, `problem.raised`, `problem.cleared`, `parcel.released`, `lead.alert` and `karigar_job.status_changed` (routing only), and on `edit.applied` (matches only); see [live.md](live.md).
### Acceptance map (EP-30)
Paths are under `packages/api/test/` unless named.
| Story | AC → test |
| --- | --- |
| S1 route columns | AC1, AC2, AC3, AC5 `db/lead-tables.test.ts`; AC4 `db/seed.test.ts` |
| S2 derive state | AC1, AC2 (last line), AC4, AC5 `leads/link-line.test.ts`; AC2 (make) `karigar-jobs/create-order-copy-lead.test.ts`; AC3 `leads/unlink-line.test.ts`; rules `packages/shared/test/lead-routing.test.ts`; one event per change `leads/lead-routing-live.test.ts`; two staff on the last two lines `leads/link-line-concurrency.test.ts` |
| S3 matches | AC1, AC2 data `leads/lead-routing-reads.test.ts`, texts `packages/web/src/components/leads/lead-convert.test.tsx`; AC3, AC4 `lead-routing-reads.test.ts`, window `shared/test/lead-routing.test.ts`; AC5 `lead-routing-reads.test.ts`; load under 2 s on the seed `lead-routing-reads.test.ts` |
| S4 link | AC1-AC5 `leads/link-line.test.ts`; web button states and sentences `lead-convert.test.tsx`; the race with `stockOut` `leads/link-line-concurrency.test.ts`. Partial: no `Idempotency-Key` (FU-EP30-02) |
| S5 make | AC2, AC4, AC5 and the lock order `karigar-jobs/create-order-copy-lead.test.ts`; AC1, AC4, AC5 web and the refetch after a send `packages/web/src/components/jobs/order-copy.test.tsx`; AC3 notice and line texts `lead-convert.test.tsx`. Partial: the return to `lead-convert` with `sent` after a send runs on a button click and is not covered by the static-markup web tests |
| S6 convert view | AC1, AC2, AC4, AC5 `lead-convert.test.tsx` (AC4 server half `services/mark-lead-lost.test.ts`); AC3 `lead.alert` on the state change `leads/lead-routing-live.test.ts`, refetch of the screen `packages/web/src/query/event-query-map.test.ts`, inbox rows EP-28-S13 (`lead-live.test.ts`); the 1 s figure is the EP-07 channel timing, not measured here |
| S7 unlink | AC1-AC5 `leads/unlink-line.test.ts`; web `lead-convert.test.tsx` |
| S8 sold piece | AC1 sale succeeds `leads/link-line-concurrency.test.ts`, refetch `event-query-map.test.ts`, sentence `lead-convert.test.tsx`; AC2, AC3, AC5 `lead-convert.test.tsx`; AC4, AC5 server `leads/lead-routing-reads.test.ts` |
| S9 audit | AC1, AC4, AC5 `leads/link-line.test.ts`; AC2 `karigar-jobs/create-order-copy-lead.test.ts`; AC3 `leads/unlink-line.test.ts`; kinds `packages/shared/test/audit-log.test.ts`, `audit/every-operation-audits.test.ts` |
## Gmail lead intake
A poller in the api reads one Gmail mailbox every `GMAIL_INTAKE_POLL_MINUTES` minutes (default 15) and turns order-inquiry emails into leads. It is a second email path next to the SES one above and does not replace it. WhatsApp follows later. Off unless `GMAIL_INTAKE_MODE=gmail`.
### What it does
- The `gmail-lead-poll` job ([jobs.md](jobs.md)) asks Gmail for the inbox mail added since the last run. The position (the Gmail history id) is kept in `mailbox_cursors` and written in the same transaction as the leads, so a crash, a retry or a second api instance never skips a message or makes a lead twice. The first run only stores the current position and reads no old mail.
- A message is ignored, and leaves no row anywhere, when it was sent by the mailbox owner, is labelled SENT, DRAFT, SPAM, TRASH or a promotions, social, forums or updates category, has no usable From address, or looks automated (`Auto-Submitted`, `Precedence: bulk`, `List-Id`, `List-Unsubscribe`, `X-Autoreply`, or a no-reply, mailer-daemon or postmaster sender).
- A message that passes is a lead when its subject or its new text (quoted reply text removed) contains an order-inquiry keyword as a whole word. The built-in list is `DEFAULT_LEAD_KEYWORDS` in `packages/api/src/gmail-intake/lead-classifier.ts`; `GMAIL_INTAKE_KEYWORDS` replaces it. The classifier is an interface (`LeadClassifier`), so an LLM version can replace the rules later without a change elsewhere.
- A lead is made through `intakeInboundMessage`: source `email`, state `needs_glance`, customer name from the From name (else the address), title = subject, message = the new text, phone = the first Indian mobile number in the text, and a `thread_id` of `gmail:<Gmail thread id>`. Staff get one `lead_new` in-app notification for each new lead, as for every other lead.
- One lead for each Gmail thread. A later message in a thread that has a lead makes no lead and no notification: its new text is added to the lead's message under a dated heading, an `inbound_messages` row links it to the lead, the audit entry `lead_follow_up_added` ("Lead: customer wrote again") is written, and open screens refresh. A follow-up skips the keyword check. Follow-ups on a closed lead are stored and do not reopen it.
- Attachments are not imported; the lead shows a note that the email had attachments.
- The OAuth scope is `gmail.readonly` and the client sends only GET requests to Gmail, so the app cannot label, move, read-mark or delete mail.
### Variables
All are in `.env.example` (names only). Put the two secrets in the secret store, never in a file in git. These are separate from `GMAIL_USER` and `GMAIL_APP_PASSWORD`, which send outgoing mail.
| Variable | Required | Default | Meaning |
| --- | --- | --- | --- |
| `GMAIL_INTAKE_MODE` | no | unset = off | `gmail` registers the `gmail-lead-poll` job. Any other value stops the api at start. |
| `GMAIL_INTAKE_ADDRESS` | with `gmail` | none | The mailbox address. The token must belong to this account, else a run fails and reads nothing. Also used to recognise the owner's own mail. |
| `GMAIL_INTAKE_CLIENT_ID` | with `gmail` | none | Google OAuth client ID. |
| `GMAIL_INTAKE_CLIENT_SECRET` | with `gmail` | none | Google OAuth client secret. Secret store only. |
| `GMAIL_INTAKE_REFRESH_TOKEN` | with `gmail` | none | OAuth refresh token for `gmail.readonly`. Secret store only. |
| `GMAIL_INTAKE_POLL_MINUTES` | no | 15 | Integer, 1 to 1440. |
| `GMAIL_INTAKE_MAX_MESSAGES` | no | 50 | Integer, 1 to 200. Messages read in one page. |
| `GMAIL_INTAKE_KEYWORDS` | no | built-in list | Comma list of words or phrases; at least one if set. |
With `gmail` and a variable missing or out of range, the api refuses to start and names every such variable, never a value.
### One-time Google set-up
Done once by the owner or a developer, not by code.
1. In the Google Cloud console, create a project and enable the Gmail API.
2. Configure the OAuth consent screen, then create an OAuth client (type Web application). For Google's OAuth Playground add `https://developers.google.com/oauthplayground` as an authorised redirect URI.
3. Authorise the mailbox account once with the single scope `https://www.googleapis.com/auth/gmail.readonly`. Google's OAuth Playground with "Use your own OAuth credentials" works: enter the client ID and secret, authorise the scope, and exchange the code for tokens.
4. Copy the refresh token into the secret store (SSM, then `/opt/goldsmith/api.env`), together with the client ID and secret.
5. Publishing status decides how long the refresh token lives. An app left in "Testing" has refresh tokens that expire after 7 days, and the poller then fails with `invalid_grant`. Set the consent screen to "In production" (an unverified app works for one's own account and shows a warning screen when authorising), or use a Google Workspace account with an "Internal" app.
6. Rotation: authorise again, replace `GMAIL_INTAKE_REFRESH_TOKEN` (and the client secret when it changes), restart the api instances one at a time, and record it with `npm run secret:record` ([secrets-rotation.md](secrets-rotation.md)).
### How to run it
1. Set `GMAIL_INTAKE_MODE=gmail` and the four required variables (and any optional ones) in the api's environment.
2. Start the api (`npm run dev` locally, or the deployed service). The log shows `[gmail] lead intake mode gmail, every 15 minutes`; with the mode unset it shows `[gmail] lead intake mode off`. `JOBS_ENABLED` must not be `false`.
3. The first run, within about a minute, stores the current position and prints `[gmail] run <code> started a cursor; no mail read`. From then on a run happens every `GMAIL_INTAKE_POLL_MINUTES` minutes; to change the interval, change the variable and restart.
4. See the runs in `job_runs` (owner operation `listJobRuns`, [jobs.md](jobs.md)). A run that fails all 3 attempts raises a `job_failed` alert (`npm run alerts:list`). The log holds run codes, message ids and error codes only, never an address, subject or text.
5. Failures: `invalid_grant` means the refresh token was revoked or expired, so authorise again (step 6 above). A run that says the Gmail account does not match means the token belongs to another account than `GMAIL_INTAKE_ADDRESS`. Gmail answering 5xx or 429 is retried by the scheduler, and the cursor does not move until a run succeeds. An expired cursor (Gmail history is kept about a week) triggers one bounded re-read of the last sync window; messages already handled are not made into leads again.
### Manual go-live check
No test calls Google, so run this once with a test mailbox before go-live.
1. Start the api with the test mailbox's variables and wait for the first run (`started a cursor`).
2. From another account, send an email with a keyword ("I want to order two bangles, my number is 98401 55504"). After the next run a lead appears in the staff glance inbox with the sender as customer, the subject as title, and the phone filled. Staff see one new-lead notification.
3. Reply in the same thread: no second lead and no notification, the text is added to the lead, and the lead's history shows "Lead: customer wrote again".
4. Send an email without a keyword, and one from the mailbox itself: nothing is created.
5. Revoke the token in the Google account: the next runs fail with `invalid_grant`, and after the third attempt an alert exists.
6. Before real customers: FU-EP29-03 (erasing email senders' data, deleting `inbound_messages` older than 12 months) applies to Gmail leads too. It is not built. Decide whether Gmail intake waits for it or goes live with a tracked exception ([../followups.md](../followups.md)).
### Tests
`packages/api/test/gmail-intake/` (fake `MailboxSource` for the lead path, fake `fetch` for the Gmail client: `gmail-source.test.ts`, `gmail-message.test.ts`), `test/leads/thread-follow-up.test.ts`, `test/db/gmail-lead-intake-migration.test.ts`, and the Gmail block of `test/config.test.ts`.
## Open items
FU-EP28-01 to FU-EP28-07 (FU-EP28-04 closed by EP-29), FU-EP29-01, FU-EP29-03 and FU-EP29-04 (FU-EP29-02 closed) in [../followups.md](../followups.md). EP-30: FU-EP30-01 to FU-EP30-03. Reading choices without a product rule: the drawer "Open" replaces the prototype `lead-review` link and "Convert this lead" replaces the `lead-convert` one; an unsure `needs_glance` row shows "Fields to confirm"; the form allows one photo; phone match fires on blur with 10+ digits and fills only an empty name.

## Memo on a lead (EP-46)
A memo can carry `lead_id`. The lead drawer and convert screen list the lead's memos with their steps and a "Send on approval" button. A memo sale does not convert the lead and does not link the piece to a lead line. See [on-approval.md](on-approval.md).
