# WhatsApp integration (EP-12)

The api sends and receives WhatsApp messages through the Meta WhatsApp Cloud API (decision D8). Code: `packages/api/src/whatsapp/`, the shared rules in `packages/shared/src/domain/whatsapp-rules.ts` and the operations in `packages/shared/src/contract/whatsapp-contract.ts`. Migration: `packages/api/migrations/20261201T1851_ep12_whatsapp.sql`.

No test calls Meta. The tests use `FakeWhatsAppProvider` (`packages/api/test/whatsapp/fake-provider.ts`), and the Meta client's own test points it at a local `node:http` server.

## Answers and readings

Decisions the user made (EP-11 planning):

| Question | Answer | Where it shows |
| --- | --- | --- |
| D8: WhatsApp provider | Meta WhatsApp Cloud API directly | `MetaCloudProvider` (`meta-cloud-provider.ts`). Template references are Meta template names. |
| Quiet hours | 21:00 to 09:00 Asia/Kolkata | Built in EP-11 (`whatsappSendAt`); EP-12 does not change it |
| Which notices go by WhatsApp | Not answered; EP-11's reading kept | Every owner notice except the info group, when its kind has a template reference |

Open questions from the epic's section 17. None blocks a story; each is listed for the owner in FU-EP12-04.

| Question | What is built until it is answered |
| --- | --- |
| D8 template approval lead time | Nothing in code; registration and approval are FU-EP12-01 |
| D10: does Meta store message data in India? | Nothing depends on it |
| G20: how many sender numbers; can "Priya (Manager)" send? | `WHATSAPP_SENDERS` takes any number of senders; no role rule is added |
| UX-SPEC §7 Q5: approve an edit by WhatsApp reply | Not built (epic section 5, EP-25) |
| Opt-out keywords and languages | `WHATSAPP_OPT_OUT_KEYWORDS`, default `STOP` |
| G17: broadcast counts here or in EP-34 | Per-message status only |
| Retention of message bodies | Bodies are kept; no purge job |
| May operations staff register templates? | Owner only |

Readings where the stories leave a gap:

1. `WHATSAPP_DELIVERY_MODE` is `stub` or `whatsapp`. Unset means `stub` outside production and no WhatsApp in production (the EP-11 `disabledWhatsAppSender`). `stub` is refused in production.
2. In `stub` mode, notices still go through EP-11's `StubWhatsAppSender`: no OutboundMessage and no approval check. Only `whatsapp` mode sends notices through the EP-12 outbound service, so there the `jgd_*` templates must be registered and approved first (FU-EP12-01).
3. Every provider call goes through one interface, `WhatsAppProvider` (`provider.ts`). It has three implementations: `MetaCloudProvider`, `StubWhatsAppProvider` (development; registration answers pending) and the test-only `FakeWhatsAppProvider`.
4. Sends are internal functions, not contract operations. `POST /api/ops/sendWhatsAppTemplate` and `/sendWhatsAppSession` answer `not_found`.
5. A refused send stores nothing and makes no provider call. The refusal reasons are `template_not_approved`, `variables_missing`, `sender_unknown`, `no_phone`, `consent_off`, `window_closed` and `price_in_text`. A provider error stores the OutboundMessage as `failed` with its reason.
6. The idempotency key is unique per shop among messages that are not `failed`. Repeating a key that was sent returns the first result without a provider call. A retry after a failure creates a new message. The EP-11 adapter uses the key `notify:<NT code>`.
7. Meta template bodies use positional variables `{{1}}…{{n}}`; see [the variable-order rule](#variable-order-for-jgd_-templates).
8. Secret variables are template positions (1-based) set at registration from `secretVariables`. For purpose `edit_token`, an omitted list makes the last variable secret. A send passes a secret value as `{ secret, reference }`, and the stored variables hold `{ ref: reference }` only. A plain string at a secret position is refused (`variables_missing`).
9. The webhook verifies the call, then schedules one `whatsapp-webhook` job and answers 200. The job does the processing.
10. Until EP-29 exists, inbound media is stored without a lead: `storeInboundFile` takes an optional `leadCode`, and without it the file is kept but not attached or audited. The file ids go in the intake handoff.
11. Lead intake is the `LeadIntake` interface. EP-29 implements it (`whatsappLeadIntake`): each message makes a `needs_glance` lead through `intakeInboundMessage`, its media is attached and `handed_to_lead_code` is set; the `whatsapp-lead-backfill` job hands over messages stored before EP-29 (FU-EP12-03 closed). See [leads.md](leads.md#ep-29-automatic-intake).
12. A webhook call belongs to the installation's shop (`installationShop`). With no shop yet the webhook answers 500, so Meta retries.
13. `/health` gets a `whatsapp: 'up' | 'down'` key only when a provider is configured. The 200 or 503 status still depends on the database and the shared rules only.
14. The conversation window is Meta's customer-service window: 24 hours from the customer's message (`WHATSAPP_WINDOW_HOURS`).

## Environment variables

Names and comments are in `.env.example`; values go in the environment's secret store, never in a file. The api reads them in `packages/api/src/config.ts`.

| Variable | Needed | Meaning |
| --- | --- | --- |
| `WHATSAPP_DELIVERY_MODE` | optional | `stub`, `whatsapp` or unset (above) |
| `WHATSAPP_BUSINESS_ACCOUNT_ID` | `whatsapp` mode | Meta WhatsApp Business Account id |
| `WHATSAPP_PHONE_NUMBER_ID` | `whatsapp` mode | Phone number id of the default sender; must be one entry of `WHATSAPP_SENDERS` |
| `WHATSAPP_ACCESS_TOKEN` | `whatsapp` mode, secret | Meta system-user access token |
| `WHATSAPP_APP_SECRET` | `whatsapp` mode, secret | Meta app secret; checks `X-Hub-Signature-256` on webhook calls |
| `WHATSAPP_VERIFY_TOKEN` | `whatsapp` mode, secret | The verify token entered in Meta's webhook setup |
| `WHATSAPP_SENDERS` | `whatsapp` mode | `Display Name\|+919800000000\|<phone number id>` entries separated by `;` |
| `WHATSAPP_API_BASE_URL` | optional | Default `https://graph.facebook.com/v21.0` |
| `WHATSAPP_OPT_OUT_KEYWORDS` | optional | Comma-separated whole-message replies that switch consent off; default `STOP` |

In `whatsapp` mode a missing variable stops the api with a problem that names the variable and no value of any variable. A malformed sender list, a default sender that is not in the list, or a base URL that is not absolute also stops it. The CI secret scan (gitleaks' default rules, which include Meta access tokens) fails a commit that holds a token (S1 AC3).

## Meta setup

1. In Meta Business Manager, create a WhatsApp Business Account and add the shop's sender numbers. Note each number's phone number id.
2. Create a system user with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions and generate its access token (`WHATSAPP_ACCESS_TOKEN`).
3. In the Meta app's settings, copy the app secret (`WHATSAPP_APP_SECRET`).
4. Under WhatsApp > Configuration, set the callback URL to `https://<api host>/api/whatsapp/webhook`, enter a verify token of your choice (`WHATSAPP_VERIFY_TOKEN`) and subscribe to the `messages` and `message_template_status_update` fields.
5. Set `WHATSAPP_SENDERS`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_BUSINESS_ACCOUNT_ID` and `WHATSAPP_DELIVERY_MODE=whatsapp`, then start the api. Each sender becomes a `whatsapp_sender_identities` row (refreshed on every start). When no shop exists yet, the sync is logged and skipped.
6. As the owner, register the templates with `createWhatsAppTemplate` and wait for Meta's approval (FU-EP12-01).

## Tables

All tables carry `shop_id`. Phone and text columns are marked `personal data (DPDP)`.

- `whatsapp_sender_identities`: display name, phone, provider account reference (the phone number id), filled from `WHATSAPP_SENDERS`. Unique per shop by reference and by display name.
- `whatsapp_templates`: name (`^[a-z0-9_]+$`, unique per shop), purpose (`edit_token`, `alert`, `wish`, `broadcast`, `catalogue`), language, body, `secret_variables`, provider template id, status `pending`, `approved` or `rejected`, rejection reason, `updated_at`.
- `whatsapp_outbound_messages`: code (`WA-2026-00042`), recipient type `user` or `customer` and id, recipient phone, sender identity, template or session flag (`session = (template_id is null)`), `session_text`, variables (secrets as `{ ref }`), provider message id (unique), status (`queued`, `sent`, `delivered`, `read`, `failed`, forward only), failure reason, `created_at`, `sent_at`, `delivered_at`, `read_at`, source (`notification`, `broadcast`, `wish`, `edit_token`, `catalogue`, `reply`) and source id, requested by, idempotency key.
- `whatsapp_inbound_messages`: provider message id (unique per shop), sender phone, text, media file ids, `received_at`, `window_ends_at`, replied-to outbound message, handed-to lead code, `opt_out`, `processed_at`, dedupe key `whatsapp:<wamid>`.

## Sends (`outbound.ts`)

`sendTemplateMessage(deps, shop, { templateName, recipient, sender?, params, idempotencyKey?, source?, finalAttempt })` checks, in order:

1. The template exists and is `approved`. Otherwise it answers "The WhatsApp template <name> is not approved yet, so this message was not sent.".
2. The number of values matches the body, with secrets at the secret positions.
3. The sender is known. Otherwise it answers "The WhatsApp sender <name> is not set up.". No sender means the default sender.
4. The recipient's phone is read at send time. For a customer, `customers.opted_in` is read at that moment too; false, erased or missing answers `consent_off`, "This customer has not agreed to WhatsApp messages, so nothing was sent.". A user recipient has no consent check.

It then claims a `queued` message in its own transaction, calls the provider with the plain values, and records `sent` with the provider id or `failed` with the reason. A row still `queued` 60 s after its claim (`STALE_QUEUED_MS`, the 10 s provider timeout plus a margin) was left by a process that died or could not record the outcome. The next claim with the same key marks it `failed` ("No outcome was recorded for this send in time, so it was given up and sent again.") and sends again. If the first call did reach Meta, the recipient gets the message twice. A timed-out call that Meta accepted has the same risk, because the Cloud API takes no request idempotency key. The reason is `timeout` for a timeout. A rejected send reads "The WhatsApp template <name> was refused by the provider (provider error <code>): …". When `finalAttempt` is set, a failure goes to `reportFailure` with the message code, template name and error code only. That hook logs today; EP-37 fills it in (FU-EP12-05).

`sendSessionMessage` sends free text only while the latest `window_ends_at` for the phone is after the server clock. Otherwise it answers "The conversation with this number has closed, so only an approved template can be sent.". Text with a price is refused ("WhatsApp messages in v1 carry no price."). The consent check applies as above.

Every provider log line and stored failure reason goes through `redactWhatsAppText`. It replaces each secret value and its digit-spaced forms (`480913`, `480 913`) with `[redacted]`, then applies `redactErrorText`. Log lines name the message code and the masked phone, never the token, body or values.

EP-11 notices: in `whatsapp` mode, `whatsAppNotificationSender` is EP-11's `WhatsAppSender`. A notice becomes an OutboundMessage with source `notification` and the NT code, under the key `notify:<NT code>`. A refused or failed send throws, so `notify-deliver` records the attempt and retries (see [notifications.md](notifications.md#whatsapp)).

## Variable order for `jgd_*` templates

A Meta body uses positional variables. For an EP-11 notice, `notify-deliver.ts` passes the values in order of the first appearance of each `{name}` in the notice template's `text`, then its `body`. Register each `jgd_*` Meta template with its `{{n}}` in that same order. For example, `lead_late` is `{leadTitle} ({leadId}) passed its {slaHours}-hour timer`, so `jgd_lead_late` is `{{1}} ({{2}}) passed its {{3}}-hour timer`.

## Webhook (`webhook-router.ts`)

The webhook is mounted only in `whatsapp` mode. It has no session.

- `GET /api/whatsapp/webhook` answers `hub.challenge` as text only when `hub.mode=subscribe` and `hub.verify_token` equals `WHATSAPP_VERIFY_TOKEN`. Otherwise it answers 403.
- `POST /api/whatsapp/webhook` runs the rate-limit hook (operation `whatsappWebhook`, no user). It then checks `X-Hub-Signature-256` (HMAC-SHA256 of the raw body with the app secret, compared in constant time) before parsing. A missing or wrong signature answers 401 `unauthenticated` and logs `[whatsapp] webhook refused: <reason> from <address> at <ISO time>`, with no body or phone. A signed body of the wrong shape answers 400 `validation` (`webhook-payload.ts`; fields we do not use are ignored, and a receipt status other than `sent`, `delivered`, `read` or `failed` is accepted and skipped by the job). A good call schedules one `whatsapp-webhook` job (run key the SHA-256 of the body, due now, 5 attempts) and answers 200 `{ ok: true }`.

## Webhook job (`inbound.ts`)

`whatsapp-webhook` (label `WhatsApp intake`) processes one verified body. The checked body, which holds phones and text, is the job's payload; there is no purge (FU-EP12-04).

- **Messages.** Each message is inserted once by provider message id. `received_at` comes from the server clock. `window_ends_at` is 24 hours after the message's Meta `timestamp` (the server clock when it is missing), so a late or retried job does not stretch the window past Meta's. The row is locked and skipped when it was already processed.
  - An opt-out keyword (the whole text, trimmed, any case) sets `opt_out`. When the phone matches a customer, the job calls `recordConsentEvent` with source `whatsapp_reply` and actor `System (WhatsApp intake)`, reason "Opt-out keyword received in WhatsApp message <wamid>". A customer already off writes nothing. The message is not handed to lead intake.
  - Otherwise each image or document is downloaded and stored through `storeInboundFile` (class `po`, key `whatsapp:<wamid>:<media id>`, in its own transaction, so a retry reuses the file). A file EP-09 refuses, a download Meta refuses ("The attachment was not kept: it could not be downloaded from WhatsApp.") or storage that is off ("The attachment was not kept: file storage is not configured.") becomes a note in the handoff. A download stops as soon as the file passes EP-09's size limit (declared length or bytes read), with EP-09's too-large note. A timeout or outage makes the job retry. No provider media URL is stored. The downloads run inside the job's transaction while the message row is locked; each Meta call is capped at 10 s.
  - The message is then handed to `LeadIntake` with the sender phone, text, file ids, notes and the replied-to OutboundMessage code (from `context.id`). The returned lead code and `processed_at` are set in the job's transaction.
- **Receipts** (`receipts.ts`). `applyReceipt` matches the OutboundMessage by provider id and moves it forward only. Delivered and read times use Meta's timestamp, falling back to the server clock. A read receipt also fills an empty `delivered_at`. A failed receipt stores "The WhatsApp template <name> was not delivered (provider error <code>): …" and is reported once, after the job commits. A message with source `notification` is passed on to EP-11's `recordDeliveryReceipt`. An unknown id is logged as `[whatsapp] receipt for an unknown message ignored`.
- **Template status.** `APPROVED` and `REJECTED` events, matched by Meta's template id, set the status (and the reason). `updated_at` comes from the server clock, and the change is audited as `whatsapp_template_status_changed` by `System (WhatsApp intake)`. Other events are ignored.

## Operations

| Operation | Kind | Who | Input → answer |
| --- | --- | --- | --- |
| `createWhatsAppTemplate` | create | owner ("Only the owner can register and list WhatsApp templates.") | `{ name, purpose, language, body, secretVariables?, examples? }` → `{ ok, id }` (the name). English only, no price ("WhatsApp templates in v1 are English only and carry no price."). Submitted to Meta (`edit_token` as `AUTHENTICATION`, `alert` as `UTILITY`, others `MARKETING`) and stored `pending`. Audit `whatsapp_template_registered`. Two registrations of one name at once take a transaction lock on the shop and name, so the second waits, finds the name taken and never reaches Meta. Without a provider: `rule_refused` "WhatsApp is not connected, so the template was not registered." |
| `listWhatsAppTemplates` | list | owner | page → `{ name, purpose, language, status, rejectionReason, updatedAt }` |
| `readWhatsAppMessageStatus` | read | owner any message; staff only a broadcast message they requested ("Only the owner can see this message's status.") | `{ id }` (WA code) → `{ id, templateName, session, recipientType, status, sentAt, deliveredAt, readAt, failureReason }`; no phone or values |

## Acceptance criteria map (S1–S12)

Test files are under `packages/api/test/whatsapp/` unless named otherwise; shared tests are `packages/shared/test/whatsapp-rules.test.ts`.

| Story | AC | Code | Test |
| --- | --- | --- | --- |
| S1 | 1 provider used, stub not loaded | `whatsAppFromConfig`, `config.ts` | `whatsapp-config.test.ts` "AC1: staging in whatsapp mode uses the Meta provider…", `config.test.ts` "AC1: whatsapp mode reads every provider variable…" |
| S1 | 2 missing token, no value logged | `config.ts` | `config.test.ts` "AC2: production without the access token refuses to start…" |
| S1 | 3 secret scan | `.gitleaks.toml` (CI) | CI secret scan |
| S1 | 4 health up and down | `/health` `whatsapp` key, `ping` | `health.test.ts` "GET /health with a WhatsApp provider (EP-12-S1 AC4)", `meta-cloud-provider.test.ts` "S1 AC4" |
| S1 | 5 sender identities, unknown refused | `syncSenderIdentities`, `resolveSender` | `sender-identities.test.ts`, `outbound.test.ts` "S1 AC5 sender identities", `config.test.ts` "AC5", `db/whatsapp-schema.test.ts` "S1 AC5" |
| S2 | 1 register, pending | `templates.ts` | `templates.test.ts` "AC1", `meta-cloud-provider.test.ts` "S2: registers a template…" |
| S2 | 2, 3 approved, rejected with reason | `applyTemplateStatus` | `templates.test.ts` "AC2", "AC3"; `receipts.test.ts` "S2 AC2, AC3: provider template status updates" |
| S2 | 4 list, staff forbidden | `listWhatsAppTemplates` | `templates.test.ts` "AC4" |
| S2 | 5 English only, no price | `checkTemplateText` | `templates.test.ts` "AC5", shared tests |
| S3 | 1, 2 edit token to Sanjay, reference stored | `sendTemplateMessage` | `outbound.test.ts` "AC1, AC2, S11 AC1" (at the send function); EP-25 sends the edit token through it: `packages/api/test/edits/owner-agree-edit.test.ts` "holds a reference to the token record and no digits; the phone got the digits" |
| S3 | 3 pending refused | approval check | `outbound.test.ts` "AC3" |
| S3 | 4 too few values | variable count | `outbound.test.ts` "AC4" |
| S3 | 5 one provider call per key | partial unique index | `outbound.test.ts` "AC5", `notify-handoff.test.ts` "S3 AC5, S12 AC1, AC2" |
| S3, S4 | 6, 4 no browser session | not in the contract → `not_found` | `outbound.test.ts` "S3 AC6, S4 AC4: no browser session can send" |
| S4 | 1 inside the window | `sendSessionMessage` | `outbound.test.ts` "S4 session messages" "AC1" |
| S4 | 2 window closed | window check | `outbound.test.ts` "AC2: after the window ended…" |
| S4 | 3 consent off | consent check | `outbound.test.ts` "AC3: a customer with optedIn false…" |
| S5 | 1, 2, 4 consent at send time | consent check | `outbound.test.ts` "S5 consent at send time" "AC1", "AC2", "AC4" |
| S5 | 3 85 of 86 sent | consent read per send | `outbound.test.ts` "AC3: of 86 VIP Bridal customers queued…" (the wishes send is EP-33, [wishes.md](wishes.md); the broadcast and showcase sends are EP-34, [broadcast.md](broadcast.md)) |
| S6 | 1 accepted and handed to the job | `webhook-router.ts` | `webhook.test.ts` "AC1: a signed call is accepted and handed to the webhook job" |
| S6 | 2, 3 wrong or no signature | signature check before parsing | `webhook.test.ts` "AC2", "AC3" |
| S6 | 4 subscription check | GET handler | `webhook.test.ts` "AC4: the subscription check" |
| S6 | 5 refusal log | log line | `webhook.test.ts` "AC5" |
| S6 | rules: contract, rate limit | `webhook-payload.ts`, rate-limit hook | `webhook.test.ts` "a signed body of the wrong shape…", "the rate-limit hook applies…" |
| S7 | 1, 5 stored once, handed over, lead kept | `whatsappWebhookJob` | `inbound.test.ts` "AC1, AC5" |
| S7 | 2 redelivery | unique provider id, `processed_at` | `inbound.test.ts` "AC2" |
| S7 | 3 two workers | row lock, unique index | `inbound.test.ts` "AC3" |
| S7 | 4 broadcast reply | `context.id` → outbound code | `inbound.test.ts` "AC4" |
| S7 | 6 opt-out not handed over | keyword check | `inbound.test.ts` "AC1, S7 AC6" |
| S8 | 1 image stored and handed over | `storeInboundFile` without a lead | `inbound-media.test.ts` "AC1" |
| S8 | 2 open the image on `leads` | EP-29 `test/leads/intake-whatsapp.test.ts`, `lead-review` (FU-EP12-03 closed) | |
| S8 | 3 refused file noted | `inboundNotKeptNote` | `inbound-media.test.ts` "AC3" |
| S8 | 4 one file on redelivery | inbound key `whatsapp:<wamid>:<media id>` | `inbound-media.test.ts` "AC4" |
| S8 | 5 no provider URL | | `inbound-media.test.ts` "AC5" |
| S9 | 1 delivered then read; epic AC6 | `applyReceipt` | `receipts.test.ts` "AC1, epic AC6" |
| S9 | 2 out of order | `canAdvanceStatus` | `receipts.test.ts` "AC2" |
| S9 | 3 failed, reported | `receiptFailureReason`, `reportFailure` | `receipts.test.ts` "AC3, S12 AC4" |
| S9 | 4 EP-11 told | `recordDeliveryReceipt` | `receipts.test.ts` "AC4" |
| S9 | 5 Read Message status | `read-message-status.ts` | `receipts.test.ts` "EP-12-S9 AC5 Read Message status after signed receipts", `message-status.test.ts` |
| S9 | 6 unknown id | `UNKNOWN_RECEIPT` | `receipts.test.ts` "AC6" |
| S10 | 1 STOP switches consent off, audited | `recordConsentEvent` from the job | `inbound.test.ts` "AC1, S7 AC6" |
| S10 | 2 wish refused after STOP | consent check | `inbound.test.ts` "AC2" (at the send function); the 9 am run: `wishes/wishes-auto-send.test.ts` "EP-12-S10 AC2" |
| S10 | 3, 4, 5 keyword match, unknown phone, second STOP | `isOptOutKeyword` | `inbound.test.ts` "AC3", "AC4", "AC5", "the keyword list comes from configuration" |
| S11 | 1 reference stored | secret positions | `outbound.test.ts` "AC1, AC2, S11 AC1", `templates.test.ts` "secret positions (EP-12-S11)" |
| S11 | 2 no digits in logs | `redactWhatsAppText` | `outbound.test.ts` "S11" "AC2" |
| S11 | 3 echoed error redacted | `redactWhatsAppText` | `outbound.test.ts` "S11" "AC3", `meta-cloud-provider.test.ts` "S11 AC3" |
| S11 | 4 EP-25 audit holds the reference | EP-25 `edit_token_sent` entry with the token record id (`tokenReference`) | `packages/api/test/edits/owner-agree-edit.test.ts` "S5 AC1, S14 AC2", `edits/edit-audit.test.ts` "S14 AC1, AC2, AC5"; stored messages: `security/no-secrets-in-logs.test.ts` "S11 AC4, AC5" |
| S12 | 1, 2 timeout, retry with the same key | `outbound.ts`, `notify-deliver.ts` | `outbound.test.ts` "S12" "AC1, AC2", `notify-handoff.test.ts` "S3 AC5, S12 AC1, AC2" |
| S12 | 3 last attempt to the hook, no personal data | `reportFailure` | `outbound.test.ts` "AC3", `notify-handoff.test.ts` "S12 AC3" |
| S12 | 4 failed receipt reported | `applyReceipt` | `receipts.test.ts` "AC3, S12 AC4" |
| S12 | 5 rejected template named | failure reason | `outbound.test.ts` "AC5" |

## Open items

Broadcast templates (EP-34, [broadcast.md](broadcast.md)): the broadcast send and the showcase send are callers of `sendTemplateMessage` (source kinds `broadcast` and `catalogue`). The owner registers `broadcast_festive`, `broadcast_festive_pieces`, `broadcast_new`, `broadcast_new_pieces` and `broadcast_showcase_pieces` with `createWhatsAppTemplate` and waits for approval (FU-EP12-01, FU-EP34-02). Each `_pieces` template is registered with `secretVariables: [2]`, because the showcase link is variable 2 and goes out as a secret parameter: the stored message holds only `{ ref: <SC code> }`.

Listed in [followups.md](../followups.md): Meta account setup and template approval (FU-EP12-01), EP-25's edit-token send and its audit entry (FU-EP12-02, closed by EP-25; the copy-code button is FU-EP25-04), EP-29's lead intake and media attachment (FU-EP12-03, closed by EP-29), the owner's open questions (FU-EP12-04), and the EP-37 failure and health alerts (FU-EP12-05). The wishes send is EP-33 ([wishes.md](wishes.md)); a receipt for a message with source `wish` also updates the wish (`applyWishReceipt`). The broadcast queue that calls the send is EP-34 (FU-035).
