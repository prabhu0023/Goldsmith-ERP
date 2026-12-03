# Wishes (EP-33)
Birthday and anniversary WhatsApp wishes: today's and tomorrow's queue, "Send now", the 9 am auto-send, the two sender identities, the wish message versions, the preview and the sent list. Epic: [EP-33](../epics/EP-33-wishes.md). Stories and their status: [EP-33-stories.md](../stories/EP-33-stories.md).

Code:
- Shared rules: `packages/shared/src/domain/wish-rules.ts` (occasions, statuses, the sentences in `WISH_MESSAGES`, `checkWishText`, `wishFirstName`, `wishMetaBody`, `wishProviderTemplateName`, `wishStatusOfReceipt`, `canAdvanceWishStatus`, `wishConsentLine`, `wishGroupLine`).
- Operations: `packages/shared/src/contract/wishes-contract.ts`.
- Server: `packages/api/src/wishes/` (`wish-store.ts`, `queue-wish.ts`, `list-wishes-queue.ts`, `send-wishes.ts`, `wish-send-job.ts`, `wish-setup.ts`, `update-wish-senders.ts`, `update-wish-template.ts`, `read-wish-preview.ts`, `list-sent-wishes.ts`, `wish-receipts.ts`, `index.ts`). The 9 am job is `packages/api/src/jobs/handlers/wishes-9am.ts`.
- Migrations: `packages/api/migrations/20261202T1826_ep33_wishes.sql`, `20261202T1918_ep33_wish_resent.sql` (audit kind `wish_resent`).
- Web: `packages/web/src/components/marketing/Wishes.tsx` and `wishes-queries.ts` (route `wishes`, off the prototype store).

No test calls Meta. The tests use `FakeWhatsAppProvider` (`packages/api/test/whatsapp/fake-provider.ts`); the helpers are in `packages/api/test/wishes/wish-test-helpers.ts`.

## Answers and readings
Decisions the owner made:
| Question | Answer | Where it shows |
| --- | --- | --- |
| Send time | Fixed at 9 am (EP-13) | `wishes-9am` runs daily 09:00 Asia/Kolkata; no `wishSendTime` key |
| Quiet hours | 21:00 to 09:00 IST (EP-11); for wishes the user decided on 2026-12-03: hold before 09:00, refuse from 21:00 | `queueWish` refuses from 21:00 ("WhatsApp quiet hours run from 21:00 to 09:00, so no wish was sent."); before 09:00 the `wish-send` job is due at `whatsappSendAt` (09:00) |
| Provider | Meta Cloud API through EP-12 | Every send goes through `sendTemplateMessage` |
| Consent and opt-out | EP-17 / EP-39 ledger; `STOP` only | `consentAtSend` in `queueWish`, and EP-12-S5's check again at the send |
| Who changes settings, messages and senders | The owner only | `updateWishTemplate`, `updateWishSenders` are `ownerOnly`; the switch is EP-13's `setSetting` |

Readings where the stories leave a gap:
1. **Sending is a job.** No provider call runs in a request. `queueWish` (used by "Send now" and the 9 am run) locks the customer row, checks the occasion is today, checks consent with `consentAtSend`, finds the latest approved message version, inserts the `wishes` row (one per customer, occasion and year), writes `wish_sent` (or `wish_resent` when a failed row is queued again) and schedules one `wish-send` job.
2. **`kind` is the occasion column.** The existing `wishes.kind` column is kept (renaming breaks EP-02 tests, the seed and `ops/sends-after.ts`); the contract calls it `occasion`.
3. **"Send now" is a command, not a create.** A create replay answers only `{ ok, id }` and would lose the per-customer outcomes. A retry is safe: the one-per-year rule answers "already wished this year" and sends nothing.
4. **Sender fallback.** With no wish slot set, a wish goes from EP-12's default sender. With slots set and none switched on, `queueWish` refuses the wish ("No wish sender is switched on, so no wish was sent.") and the 9 am run logs the customer code (user decision 2026-12-03). `active` applies to wish slots only.
5. **Wish display name.** `syncSenderIdentities` overwrites `display_name` from `WHATSAPP_SENDERS` on every start, so the owner's name for a slot is the separate `wish_display_name`. The screen and preview show it; the customer's phone shows the sending number's WhatsApp profile.
6. **Message version names.** Version 1 is registered as `wish_birthday` / `wish_anniversary`; later versions as `wish_<occasion>_v<n>`. A send uses the latest version whose Meta template is `approved`.
7. **`{name}`** must appear exactly once and is filled with the first word of the customer's name (`{{1}}` in the Meta body).
8. **Group line.** One piece in the customer's history: "<group> · last took home <name>"; two or more: "<group> · <n> pieces with us"; none: "<group>". The mockup's article "a" is dropped, and its "Festive collector" is not one of the four customer groups, so a row shows the stored group.
9. **29 February** matches only in leap years. One message per occasion. A failed wish retries by EP-10's backoff (5 attempts). These are the stories' defaults; the owner's open questions are FU-EP33-02.
10. The EP-31-S9 "SAY HAPPY BIRTHDAY" card is built on `today` (`listWishesDueToday`, [today.md](today.md)); the EP-32-S7 "N wishes sent" card is not built, the server part is (FU-EP33-01).

## Tables
- `wishes` (extended): `occasion_year`, `sender_identity_id`, `template_id`, `template_version`, `queued_at`, `sent_at`, `provider_message_id` (unique when set), `delivery_status` (`queued`, `sent`, `delivered`, `failed`), `failure_reason`, `sent_by_user_id` (null for the 9 am run). Constraint `wishes_one_per_year unique (shop_id, customer_id, kind, occasion_year)`. Codes `WS-<year>-NNNNN`.
- `wish_templates`: one row per occasion and version (`text`, `version`, `provider_template_name`, `edited_by`, `edited_at`). Seeded with version 1 of each occasion for every shop (`seed_wish_templates`, trigger `wish_templates_for_new_shop`).
- `whatsapp_sender_identities` (EP-12, extended): `wish_sender_slot` (1 or 2, unique per shop), `wish_display_name`, `wish_default` (one per shop, needs a slot), `active`, `linked_user_id` (nullable, not settable: G20 open), `version` (bumped on update).
- `customers`: indexes `customers_dob_month_day` and `customers_anniversary_month_day`.
- Audit kinds `wish_sent` (written when a wish is queued; whether it went out is the row's `delivery_status`), `wish_resent` (a failed wish queued again, so each wish has one `wish_sent`), `wish_template_changed`, `wish_sender_changed`; entity types `wish`, `wish_template`, `wish_sender`. No phone, date of birth or message text in an entry beyond the owner's template text.

## Operations
| Operation | Who | Input | Answer | Sentences |
| --- | --- | --- | --- | --- |
| `listWishesQueue` (read) | owner, staff | `{}` | `{ ok, today, tomorrow, autoSend, count, items }`; each item has `groupLine`, `consentLine`, `action` (`send_now`, `preview`, `call_instead`, `sent`), `phone` (only on `call_instead`), `wish` | "not opted in to WhatsApp · will not auto-send", "opted in · auto-send is off", "opted in · will auto-send at 9 am unless you send now", "opted in · scheduled for 9 am tomorrow" |
| `sendWishes` (command) | owner, staff | `{ items: [{ customerId, occasion }] (1–200), senderSlot? }` | `{ ok, results: [{ customerId, occasion, outcome, message, wishId }] }`, outcome `queued`, `already_wished`, `skipped_not_opted_in`, `refused` | "already wished this year", "<name> is not opted in to WhatsApp, so no wish was sent.", "This occasion is tomorrow. It can be sent on the day.", "<name> has no <occasion> today, so no wish was sent.", "Sender <n> is not switched on for wishes." |
| `readWishSetup` (read) | owner, staff | `{}` | `{ ok, senders: { version, identities }, templates }`; each template has `approval`, `rejectionReason`, `sendingVersion`, `sendingText` | "Waiting for WhatsApp approval" |
| `updateWishSenders` (command) | owner | `{ version, slots: [{ slot, identity, displayName, active }], defaultSlot }` | `{ ok, version }` | 409 "The senders were changed a moment ago. Check and save again."; "Choose a default sender that is switched on." |
| `updateWishTemplate` (command) | owner | `{ occasion, text }` | `{ ok, version }` | "The message must contain {name} once."; no price, English only; without a provider EP-12's not-connected sentence and nothing stored |
| `readWishPreview` (read) | owner, staff | `{ customerId, occasion, senderSlot? }` | `{ ok, text, firstName, senderName, templateVersion, waitingForApproval }` | occasion not today or tomorrow: 400 on `occasion` |
| `listSentWishes` (read) | owner, staff | `{}` | `{ ok, date, todayCount, items }` | |

Staff are refused the two updates with "Only the owner can change the shop rules.". A karigar is refused all seven.

## The wish-send job
`wish-send` (delay job, 5 attempts, run key = the wish code, `<code>:<n>` for a re-queue) acts only on a wish that is `queued` or `failed`. It calls `sendTemplateMessage` with the provider idempotency key `wish:<CU code>:<occasion>:<year>`, source `{ kind: 'wish', id: <WS code> }` and the slot's EP-12 display name as sender. `sent` sets the status, `sent_at`, provider message id and sender. `refused` marks the wish failed with the sentence and does not retry. A provider failure marks it failed, then throws so EP-10 backs off; the queue then offers "Send now" on that row. Without WhatsApp (not `whatsapp` mode) a queued wish is marked failed with "WhatsApp is not connected, so the wish was not sent.".

The 9 am job (`wishes-9am`) keeps its outbox handover `wishes.run_requested` and calls `queueWish` for each item inside a savepoint, so one customer's error does not stop the others. Its audit actor is System "Scheduler".

## Receipts
`applyReceipt` (`whatsapp/receipts.ts`) calls `applyWishReceipt` for an outbound message with source `wish`. `read` counts as `delivered`; the status only moves forward (nothing leaves `delivered`); a failure stores the provider's error text, redacted.

## Acceptance criteria map
api tests are in `packages/api/test/wishes/` unless named; web tests in `packages/web/src/components/marketing/wishes.test.tsx`.
| Story | Tests |
| --- | --- |
| S1 | `test/db/wishes-schema.test.ts` "EP-33-S1 AC1" to "AC5"; shared `wish-rules.test.ts` |
| S2 | `wishes-queue.test.ts` "EP-33-S2 AC1" to "AC5" (AC5: 5,000 customers under 2 s, plan uses the month-day indexes); `wishes-schema.test.ts` "EP-33-S2" |
| S3 | `wishes-queue.test.ts` "EP-33-S3 AC1, AC2, AC4", "AC3"; shared "S3: the four consent lines", "S3 AC1, AC2: the group line"; web "EP-33-S3 AC1-AC4", "EP-33-S3 AC5" |
| S4 | `send-wishes.test.ts` "EP-33-S4 AC1" to "AC5"; web "EP-33-S4" |
| S5 | `send-wishes.test.ts` "EP-33-S5 AC1", "S5 AC3", "S5 AC4"; `wishes-auto-send.test.ts` "EP-33-S5 AC2" |
| S6 | `wishes-queue.test.ts` "EP-33-S6 AC1, AC4"; web "EP-33-S6 AC1, AC3, AC4" (`tel:` link, AC2: nothing written) |
| S7 | `wish-senders.test.ts` "EP-33-S7 AC1" to "AC5" and the stale-version 409; `send-wishes.test.ts` "EP-33-S7 AC5"; web "EP-33-S7 AC5" |
| S8 | `wish-templates.test.ts` "EP-33-S8 AC1" to "AC5"; shared "S8 AC4", "BR-33-7"; web "EP-33-S8 AC3" |
| S9 | `wishes-auto-send.test.ts` "EP-33-S9 AC1" to "AC5"; `test/jobs/wishes.test.ts` (EP-10-S9) |
| S10 | `send-wishes.test.ts` "EP-33-S10 AC1" to "AC5"; shared "S10: occasion year" |
| S11 | `wish-preview.test.ts` "EP-33-S11 AC1" to "AC4"; web "EP-33-S11 AC1" |
| S12 | `sent-wishes.test.ts` "EP-33-S12 AC1" to "AC3", "AC4 (server half)", "AC5"; `send-wishes.test.ts` "EP-33-S12 AC3"; web "EP-33-S12 AC1, AC2". AC4's home cards: FU-EP33-01 |
| S13 | `send-wishes.test.ts` "EP-33-S13 AC1", "AC5"; `wishes-auto-send.test.ts` "EP-33-S13 AC2"; `wish-templates.test.ts` "EP-33-S13 AC3"; `wish-audit.test.ts` "EP-33-S13 AC4" |

Also closed here: EP-17-S6 AC3, EP-17-S7 AC1 and AC5, EP-13-S7 AC1, EP-12-S10 AC2 (`wishes-auto-send.test.ts`, `wishes-queue.test.ts` "EP-17-S7 AC5").

## Follow-ups
Listed in [followups.md](../followups.md): the home cards (FU-EP33-01), the owner's open questions (FU-EP33-02), Meta approval of the `wish_*` templates (FU-EP12-01), and the EP-34 broadcast queue (FU-035, FU-102).
