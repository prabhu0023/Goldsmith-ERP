# Notifications engine (EP-11)

The engine turns committed events into notices for the right people, on the channels they chose, and delivers them. Code: `packages/api/src/notifications/`, the shared rules in `packages/shared/src/domain/notification-rules.ts` and the operations in `packages/shared/src/contract/notifications-contract.ts`. Migration: `packages/api/migrations/20261201T1226_ep11_notifications.sql`.

## Answers the user gave (epic section 17)

| Question | Answer | Where it shows |
| --- | --- | --- |
| Escalation wait from staff to owner | 4 hours | `settings.lead_escalation_minutes`, default 240, read when the timer is scheduled. No edit screen yet (FU-051). |
| A3: staff warned before the owner? | Yes by default; the owner can switch to "Only me" | `late_lead_audience` (`staff_then_owner` or `owner_only`) |
| D8: WhatsApp provider | Meta WhatsApp Cloud API directly | Built in EP-12 ([whatsapp.md](whatsapp.md)). Template references are Meta template names. |
| Which notices go by WhatsApp | Not answered; current reading kept | Every owner notice except the info group, when its kind has a template reference |
| Quiet hours | Hold 21:00 to 09:00 Asia/Kolkata, send in the morning | WhatsApp only. App and email are not held; escalation timing is not shifted. |
| G21: notification centre screen | Current reading: EP-11 builds the API only | Screen and route wait for a screen epic (FU-051) |
| G12: may staff change the notify settings? | No, only the owner | `setSetting` stays owner only |
| Channels for staff and karigars | The owner sets them per role | `staffNotifyChannels`, `karigarNotifyChannels` (app only by default), audited as `setting_changed`; set on the `shop-settings` page (EP-13), where all three off is refused |
| D4a: email provider | Gmail | `ACCOUNT_EMAIL_MODE=gmail` (below) |

## Tables

- `notification_templates`: one row per shop and kind: group, `text` with `{variables}`, optional `subject` and second line `body` (email), and `whatsapp_template_ref` (null: never sent by WhatsApp). Seeded by `seed_notification_templates(shop)` for every shop and by the trigger `notification_templates_for_new_shop` for new ones. No operation edits templates.
- `notifications`: one row per recipient per channel. `code` (`NT-2026-00042`) is the id callers see. `dedupe_key` = `<source key>:<recipient>:<channel>`, unique per shop, so a redelivered event or a second worker creates nothing. The source key is the outbox row id, `escalate:<lead id>` or `link:<password link id>`. Status: `queued`, `sent`, `delivered`, `read`, `failed`, forward only (`canAdvanceStatus`). `attempts`, `last_error` (redacted), `provider_message_id`. No phone, email address, link or token is stored.
- `lead_escalations`: one per lead: `escalate_at`, `escalated`.
- `settings`: `lead_escalation_minutes`, `staff_notify_whatsapp/app/email`, `karigar_notify_whatsapp/app/email`.
- `outbox_events.notified_at` and `notify_attempts`: the consumer's marker. Rows that existed before the migration were marked at once.

Notifications are not audited (epic section 13); `markNotificationRead` is in `AUDIT_EXEMPT_OPERATIONS`.

## Consumer

`createNotificationConsumer` (`event-consumer.ts`) runs in the api process next to the live channel (`src/index.ts`). It takes one row with `notified_at is null` at a time, in insert order, with `for update skip locked`, runs the topic's rule and stamps the row in one transaction. It wakes on every live commit in the process and polls every 500 ms, so an in-app notice arrives within about a second. A rule that throws is retried on the next pass; after 5 failures the row is stamped and logged. A topic with no rule is stamped, and logged as `[notify] no rule for <topic>` unless it is in `NOT_NOTIFIED_TOPICS`.

## Rules per topic (`event-rules.ts`)

Recipients are users whose status is not `deactivated`, by role. A karigar is reached only through the job in the event (`karigarUserIdOf`). The actor named in the payload (`actorUserId`) is left out.

| Topic | Payload the rule reads | Recipients | Kind (group) |
| --- | --- | --- | --- |
| `parcel.stopped` | none: `parcels.verdict = 'mismatch'` | owners | `parcel_mismatch` (signature) |
| `parcel.stopped` | `{ problemId }` (problem code) | owners | `parcel_problem` (stopped) |
| `edit.proposed` | `{ actorUserId? }`; never the token | owners | `edit_proposed` (signature) |
| `lead.alert` | `{ phase: 'arrived' }`; without it ignored | staff | `lead_new` (info) |
| `lead.sla_passed` | `{ leadId }` | staff (and an escalation timer) when `staff_then_owner`, else owners | `lead_late` (late) |
| `karigar_job.status_changed` | `{ actorUserId? }` | the job's karigar, staff, owners | `job_status_changed` (info) |
| `karigar_job.status_changed` | `{ reason: 'stopped', problemId }` | owners | `job_stopped` (stopped) |
| `karigar_job.status_changed` | `{ reason: 'overdue' }` (from the overdue job) | skipped: the overdue notices cover it | |
| `karigar_job.status_changed` | `{ reason: 'cleared' }` (EP-24 clear) | skipped: no notice for a clear | |
| `karigar_job.overdue` | `{ jobId }` | staff, owners | `job_overdue` (late) |
| `notify.karigar_job_overdue_reminder` | `{ jobId, overdueDays }` | the job's karigar | `job_overdue_reminder` (late) |

The mismatch `parcel.stopped` (no `problemId`) is produced by EP-23 when a tag save stops a parcel, and again when a re-check save still mismatches ([match-gate.md](match-gate.md)). The `problemId` producers are EP-24's `raiseProblem` (`parcel.stopped` for a parcel, `karigar_job.status_changed` with `reason: 'stopped'` for a job; [problems.md](problems.md)); a piece stop (`problem.raised`) and every clear (`parcel.problem_cleared`, `problem.cleared`, `reason: 'cleared'`) send no notice. The producers of `actorUserId` and the scrap request are later epics (FU-050). The tests emit those events with `emitLiveEvent` and `emitOutboxEvent`.

## Templates

`{x}` names a variable. A variable ending in `G` holds integer units of 0.0001 g and is shown as grams with 4 decimals; one ending in `Mg` is shown as milligrams (`unitsToMg`). Rendering (`renderTemplate`) throws "missing variable" for an absent one: the notice is stored `failed` with that error and nothing is sent. Email values are HTML-escaped. Karigar kinds use only `KARIGAR_SAFE_VARIABLES`; no template has a money variable.

| Kind | Group | WhatsApp template | Text |
| --- | --- | --- | --- |
| `parcel_mismatch` | signature | `jgd_parcel_mismatch` | `{batchId} will not weigh up · {shortMg} mg short` / `{karigarName} · {actualG} g vs {expectedG} g expected` |
| `parcel_problem` | stopped | `jgd_parcel_problem` | `{raisedByName} stopped {batchId}: {note}` |
| `job_stopped` | stopped | `jgd_job_stopped` | `{karigarName} stopped job {jobId}: {note}` |
| `edit_proposed` | signature | `jgd_edit_proposed` | `{proposerName} proposed changing {field} on {tagNo}: {before} → {after}` |
| `scrap_requested` | signature | `jgd_scrap_requested` | `{requestedByName} asks to scrap {tagNo}` |
| `lead_late` | late | `jgd_lead_late` | `{leadTitle} ({leadId}) passed its {slaHours}-hour timer` |
| `lead_new` | info | none | `New lead: {leadTitle} ({leadId})` |
| `job_status_changed` | info | none | `Job {jobId} ({pieceName}) is now {status}` |
| `job_overdue_reminder` | late | `jgd_job_overdue` | `Job {jobId} ({pieceName}) was due {dueDate} · {overdueDays} days over` |
| `job_overdue` | late | `jgd_job_overdue_owner` | `{karigarName}: job {jobId} {overdueDays} days over · reminded automatically` |
| `account_activation` | info | none | subject `Set your JGD password` |
| `password_reset` | info | none | subject `Reset your JGD password` |

## Routing (`routeChannels`)

Every recipient gets an app row, even with every channel off, so the notice shows in the list. Info notices go to the app only. Otherwise the recipient's role's setting decides: the owner's `notifyChannels`, staff `staffNotifyChannels`, karigars `karigarNotifyChannels`. WhatsApp needs a template reference; email needs an address. A new app row is pushed on the recipient's user channel as "Notification changed"; the web refetches `listMyNotifications`.

## Delivery (`notify-deliver.ts`)

Each whatsapp or email row gets a `notify-deliver` delay job in the same transaction: run key the notification uuid, idempotency key `notify:<code>`, 5 attempts, EP-10 backoff (30 s, doubling, at most 15 minutes). Email is due at once; WhatsApp made between 21:00 and 09:00 shop time is due at the next 09:00 (`whatsappSendAt`). The job reads the address or phone from the user record at send time and acts only on a row still `queued`. A success is committed at once in its own transaction (status `sent`, `sent_at`, `attempts`, provider id), so a retry that took the run over sends nothing. A failure records `attempts` and the redacted error and rethrows; on the last attempt the row becomes `failed` and goes to `reportDeliveryFailure` with the notification code, channel and error only. In the api the hook raises a `send_failed` alert through the EP-37 alert route, named by message kind (edit token, wish, broadcast, alert), with the template and error code; an edit-token failure is high severity and also gives the owner an in-app notice ([observability.md](observability.md)).

Receipts: `recordDeliveryReceipt(client, shop, { providerMessageId, status, at })` moves a row forward only and sets `read_at` on read. It is internal; EP-12's receipt handler (`src/whatsapp/receipts.ts`) calls it for every receipt of a WhatsApp message sent for a notice.

## Email: Gmail

`ACCOUNT_EMAIL_MODE`:

- `stub` (development, staging): emails are kept in memory; account emails show at `/dev/mailbox`.
- `gmail`: sends through `smtp.gmail.com` with `nodemailer`. Needs `GMAIL_USER` (the account, which is also the from address) and `GMAIL_APP_PASSWORD`. Missing either stops the api with a problem that names the variable, never its value.
- unset in production: no email is sent; every email notice ends `failed`.

To set up Gmail: turn on 2-Step Verification on the account, create an app password (Google account > Security > App passwords), and put both values in the environment's secret store, never in a file. A personal Gmail account sends about 500 messages a day and a Workspace account about 2,000; the owner is to confirm the account before go-live (FU-052).

Account emails (EP-04 activation and reset) use the same sender. Each one is recorded as an email notification (`account_activation` or `password_reset`), whatever `notifyChannels` says, with no link in any column. The email still goes out after the commit and is not awaited; `recordingAccountMailer` then marks the row `sent` or `failed`. It is not retried, because the link exists only in memory (FU-048).

## WhatsApp

`WhatsAppSender` (`whatsapp-sender.ts`) is the seam to EP-12, chosen by `WHATSAPP_DELIVERY_MODE` ([whatsapp.md](whatsapp.md)):

- `whatsapp`: `whatsAppNotificationSender` sends each notice as a Meta template message (`whatsapp_template_ref`, values in the order of [the variable-order rule](whatsapp.md#variable-order-for-jgd_-templates)) with idempotency key `notify:<NT code>`. The template must be registered and approved (FU-EP12-01); a refused or failed send throws, so the attempt is recorded and retried. Meta's delivered and read receipts reach `recordDeliveryReceipt` through the EP-12 webhook.
- `stub` (the default outside production): the stub records each send and logs the masked phone.
- unset in production: the sender fails every send, so WhatsApp notices are retried, end `failed` and are reported.

## Operations

`listMyNotifications`, `markNotificationRead` and `readNotificationDelivery`: see [api.md](api.md#notifications-ep-11).

## Acceptance criteria map (S1–S14)

Test files are under `packages/api/test/notifications/` unless named otherwise; shared tests are `packages/shared/test/notification-rules.test.ts`.

| Story | AC | Code | Test |
| --- | --- | --- | --- |
| S1 | 1, 4 rows per channel, queued, UTC | `createNotifications` | `notification-store.test.ts` "AC1 and AC4" |
| S1 | 2 redelivered event | `dedupe_key` unique, `on conflict do nothing` | `notification-store.test.ts` "AC2", `event-rules.test.ts` "a redelivered event, and two consumers" |
| S1 | 3 two workers | unique `(shop_id, dedupe_key)` | `notification-store.test.ts` "AC3" |
| S1 | 5 no browser create | not in the contract → `not_found` | `notification-store.test.ts` "AC5", shared "S1 AC5" |
| S2 | 1, 2 render, grams | `renderTemplate`, `unitsToMg`, `unitsToGrams` | shared "S2 AC1", "S2 AC2" |
| S2 | 3 same text, WhatsApp reference | one template per kind | `notification-store.test.ts` "S2 AC3", `delivery.test.ts` "AC1 and S2 AC3" |
| S2 | 4 missing variable | `MissingVariableError`, row `failed` | shared "S2 AC4", `notification-store.test.ts` "S2 AC4" |
| S2 | 5 no money variable | seeded templates | `notification-store.test.ts` "S2 AC5" |
| S2 | rule: HTML escape | `renderTemplate({ html })` | shared "S2 rule", `delivery.test.ts` "S2 rule" |
| S3 | 1 rule per event, unknown logged | `EVENT_RULES`, consumer | `event-rules.test.ts` "S3 AC1" |
| S3 | 2 own karigar only | `karigarUserIdOf` | `event-rules.test.ts` "S3 AC2" |
| S3 | 3, 4 no karigar, no deactivated | `usersWithRoles` | `event-rules.test.ts` "S3 AC3 and AC4" |
| S3 | 5 setting read per event | rule reads `settings` | `event-rules.test.ts` "S3 AC5" |
| S4 | 1 mismatch notice | `parcel.stopped` rule | `event-rules.test.ts` "S4 AC1" |
| S4 | 2 problem notice | `parcel.stopped` with `problemId` | `event-rules.test.ts` "S4 AC2" |
| S4 | 3, 5 matched parcels, nobody else | verdict check, owners only | `event-rules.test.ts` "S4 AC3 and AC5" |
| S4 | 4 within 1 s | consumer wake-up, `notification.changed` | `event-rules.test.ts` "S4 AC4 (live)" |
| S5 | 1, 2, 3, 5 | `edit.proposed` rule | `event-rules.test.ts` "S5" |
| S5 | 4 link to edit-apply | `routeOf` | `notification-list.test.ts` "S11 AC1 to AC4" (route check) |
| S6 | 1, 5 staff first | `lead.sla_passed` rule | `event-rules.test.ts` "S6 AC1 and AC5" |
| S6 | 2 timer scheduled | `lead_escalations`, `scheduleJob` | `lead-escalation.test.ts` "S6 AC2" |
| S6 | 3 owner only | `late_lead_audience` | `event-rules.test.ts` "S6 AC3" |
| S6 | 4 new lead | `lead.alert` with `phase: 'arrived'` | `event-rules.test.ts` "S6 AC4" (producer EP-28, FU-050) |
| S7 | 1 fires after the wait | `leadEscalationJob` | `lead-escalation.test.ts` "AC1" (default 4 h and 90 min) |
| S7 | 2 being_worked | state check under row lock | `lead-escalation.test.ts` "AC2" |
| S7 | 3 two workers | idempotency key, `escalate:` dedupe | `lead-escalation.test.ts` "AC3" |
| S7 | 4 catch-up | EP-10 scheduler | `lead-escalation.test.ts` "AC4" |
| S7 | 5 no timer for owner_only | `lead.sla_passed` rule | `lead-escalation.test.ts` "AC5" |
| S8 | 1, 4 status change, safe variables | `karigar_job.status_changed` rule | `event-rules.test.ts` "S8 AC1 and AC4" |
| S8 | 2 daily reminder | `notify.karigar_job_overdue_reminder` rule with the real overdue job | `event-rules.test.ts` "S8 AC2" |
| S8 | 3 other karigar | `karigarUserIdOf` | `event-rules.test.ts` "S8 AC3" |
| S8 | 5 actor left out | `actorUserId` | `event-rules.test.ts` "S8 AC5" |
| S9 | 1 to 5 | `routeChannels`, per-role settings | `notification-store.test.ts` "S9", shared "S9" |
| S10 | 1 own list, page, unread | `list-my-notifications.ts` | `notification-list.test.ts` "S10 AC1" |
| S10 | 2, 3 live on two devices | `notification.changed` | `notification-list.test.ts` "S10 AC2, AC3 live on two devices", "AC3 (one device)" |
| S10 | 4 another's notice | `mark-notification-read.ts` → `not_found` | `notification-list.test.ts` "S10 AC4" |
| S10 | 5 screen states | not built (G21, FU-051) | |
| S11 | 1 to 4 groups | `groups` of the list | `notification-list.test.ts` "S11 AC1 to AC4" |
| S11 | 5 flat for staff | role check | `notification-list.test.ts` "S11 AC5" |
| S11 | 200 in under 200 ms | | `notification-list.test.ts` "performance" |
| S12 | 1 email sent | `notify-deliver.ts`, `gmailEmailSender` | `delivery.test.ts` "S12 AC1" |
| S12 | 2 rejected | failure transaction, `redactErrorText` | `delivery.test.ts` "S12 AC2" |
| S12 | 3 no address | `routeChannels` | `delivery.test.ts` "S12 AC3" |
| S12 | 4 credentials from env | `config.ts` | `delivery.test.ts` "S12 AC4" (both) |
| S12 | 5 two workers | idempotency key `notify:<code>` | `delivery.test.ts` "S12 AC5" |
| S12 | 6 account email, no link stored | `recordAccountEmail`, `recordingAccountMailer` | `delivery.test.ts` "S12 AC6", `security/no-secrets-in-logs.test.ts` |
| S12 | 7 production sender | `createAccountMailer` | `delivery.test.ts` "S12 AC7" |
| S13 | 1 handed to WhatsApp | `notify-deliver.ts`, `WhatsAppSender`, EP-12 `whatsAppNotificationSender` | `delivery.test.ts` "S13 AC1", `whatsapp/notify-handoff.test.ts` |
| S13 | 2, 3 receipts | `recordDeliveryReceipt`, EP-12 `applyReceipt` | `delivery.test.ts` "S13 AC2 and AC3", "AC3"; `whatsapp/receipts.test.ts` "AC4" |
| S13 | 4 no template | `routeChannels` | `delivery.test.ts` "S13 AC4" |
| S13 | 5 delivery status read | `read-notification-delivery.ts` | `notification-list.test.ts` "S13 AC5" |
| S13 | quiet hours | `whatsappSendAt` | shared "WhatsApp quiet hours", `delivery.test.ts` "quiet hours" |
| S14 | 1 fail then succeed | scheduler retry | `delivery.test.ts` "S14 AC1" |
| S14 | 2, 3, 5 final failure, report, app row, no more retries; growing waits | `reportDeliveryFailure` | `delivery.test.ts` "S14 AC2, AC3, AC5 and the backoff" |
| S14 | 4 retry and late original | success committed at once | `delivery.test.ts` "S14 AC4" |

## On approval templates (EP-46)
Three templates, app only (`whatsapp_template_ref` null): `approval_return_mismatch` ({tagNo} {memoId} {gapMg} {direction}), `approval_return_reminder` ({tagNo} {memoId}) and `approval_overdue` ({memoId} {pieceCount} {dueDate}). The owner is the only recipient; no customer name appears. A new shop now seeds 18 templates. The topic `approval.moved` is not notified.
