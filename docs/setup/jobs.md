# Background jobs (EP-10)

The api runs its own job scheduler (`packages/api/src/jobs/`). It starts after the api listens, polls PostgreSQL every `JOBS_POLL_INTERVAL_MS`, and stops on SIGTERM/SIGINT. Nothing else is needed: no Redis, no managed platform (D1). All times are stored in UTC; days and wall-clock hours are Asia/Kolkata (shared `shop-time.ts`).

## Runner choice: small in-house scheduler on the existing `pg` pool

Requirements: survives restarts, no duplicate execution with two API processes, retries with backoff, run history, catch-up for missed runs, testable with a controllable clock, no new infrastructure.

| Option | Verdict |
| --- | --- |
| pg-boss (PostgreSQL queue library) | Rejected. It creates and migrates its own `pgboss` schema outside our migrator (`src/db/migrator.ts`, `npm run db:new`), so its tables skip our conventions (every table has `shop_id`) and the rule "migrations only via db:new". Due times come from the database `now()`, so tests could not drive a fake server clock (S1 "5 minutes pass", S11 downtime, S10 9 am IST). Handlers run outside our `runInTransaction`, but S4 needs the idempotency claim in the same transaction as the change, and S2/S13 need our own `job_runs` shape anyway. |
| graphile-worker | Rejected for the same reasons (own `graphile_worker` schema and migrations, database clock, own run tables). |
| **In-house scheduler** (chosen) | Tables in `public` through one `db:new` migration with `shop_id` on every row. Claims with `select … for update skip locked`, so two API processes never run the same row. A lease (`locked_until`) plus a `locked_by` check at commit stops a stolen run from committing twice. Every time comes from the injected `Clock` (`src/pipeline/server-clock.ts`) and is passed to SQL as a parameter, so tests move time. Uses the existing `pg` ^8 pool and `runInTransaction`. **No new dependency.** |

## How it works

- Tables (migration `20261121T1845_ep10_background_jobs.sql`): `job_definitions` (one row per shop and job), `pending_jobs` (one row per occurrence, unique `(shop_id, job_name, run_key)`), `job_runs` (run history, code `RUN-<year>-NNNNN`), `job_keys` (claimed idempotency keys), `outbox_events`.
- Each tick: create the next occurrence of every recurring job, then claim due rows one at a time (`for update skip locked`, lease 2 minutes), run the handler in one transaction with its idempotency key claim, and mark the row done in that same transaction.
- Failure: the handler transaction rolls back (no change, no audit, key not claimed). The row is retried after `min(30 s × 2^(attempt-1), 15 min)` and the run shows `retrying`; after the last attempt the run is `failed` with a redacted error text (max 500 characters) and the `onJobFailed` hook is called (in the api it raises a `job_failed` alert through the EP-37 alert route, except for `notify-deliver`, whose final failure is a `send_failed` alert; see [observability.md](observability.md)). The scheduler never picks up a failed row again; only the Owner's retry does. If a worker stops during a run's last attempt, the run is marked `failed` once its lease expires (no extra attempt) and handed to `onJobFailed`.
- Catch-up: a past-due row runs on the first tick after start. A daily occurrence left from an earlier Asia/Kolkata day that never started is marked `skipped` (it has no JobRun), so old days are not replayed; today's occurrence still runs. An occurrence that already has a JobRun (a backoff retry or an Owner retry) is never skipped, so a failed 9 am run retried the next morning runs under its own date and key.
- Audit: a job's change is written to `audit_entries` in its transaction with `actor_role = 'system'`, no user id, and actor name `System (<job label>)`. This is the same System model EP-04 uses for its sign-in entries (`audit_entries_actor_present`: no actor id exactly when the role is `system` or `setup`); the migration's kind check lists the base kinds, EP-04's sign-in kinds and the EP-10 kinds.

## Jobs

| Name | Label (actor `System (<label>)`) | Schedule | Run key | Idempotency key | What it does |
| --- | --- | --- | --- | --- | --- |
| `lead-sla-timers` | SLA timers | every 1 minute | slot UTC ISO time | none (idempotent SQL) | Keeps one `lead-sla-breach` timer per lead in `needs_glance`/`opened` that is not yet late, due at `leadSlaDueAt`; moves it when the setting changes; cancels timers of leads no longer running. |
| `lead-sla-breach` | SLA breach job | delay (one row per lead) | lead uuid | `<lead code>:sla-breach` | Sets `leads.sla_breached_at` once if the lead is still running; outbox `lead.sla_passed`; audit `lead_marked_late`. |
| `karigar-overdue` | overdue job | daily 00:05 Asia/Kolkata | IST date | per job `<job code>:overdue:<IST date>` | For jobs not handed over past their agreed date (confirmed date, else due date): sets `overdue_since` once, `last_reminder_at`; outbox reminder daily, `karigar_job.overdue` on the first day; audit `job_marked_overdue` / `job_reminder_sent`. |
| `edit-token-expiry` | token sweep | every 1 minute | slot UTC ISO time | none (idempotent SQL) | `piece_edits` with a token sent more than 10 minutes ago get `expired_at = token_issued_at + 10 min`; audit `edit_token_expired` with the token reference, never its value. |
| `wishes-9am` | wishes job | daily 09:00 Asia/Kolkata | IST date | `wishes:<IST date>` | When `settings.auto_send_wishes` is on, queues each of the day's birthday/anniversary wishes through EP-33 (`queueWish`, one savepoint per customer; consent checked there) and keeps the outbox `wishes.run_requested` row as the day's handover record. |
| `wish-send` | wish send | delay (scheduled by `queueWish`) | — | wish code (`<code>:<n>` on a re-queue) | Sends one wish through EP-12 `sendTemplateMessage`; a provider failure marks the wish failed and retries by EP-10 backoff (5 attempts). See [wishes.md](wishes.md). |
| `broadcast-schedule` | broadcast schedule | delay (scheduled by `scheduleBroadcast`) | broadcast code (`BC-<year>-NNNN`) | none (claims the broadcast by status under its row lock) | EP-34-S10: due at the picked time (held to 09:00 Asia/Kolkata when it falls in quiet hours). Starts the broadcast through `startBroadcast` as System "Scheduler" only if it is still `scheduled`, so a cancel, a second run or a run after downtime sends once. A broadcast that fails a send check (nobody opted in, a piece sold, a template no longer approved) is set to `failed` and sends nothing. Audit `broadcast_sent`. |
| `broadcast-send` | broadcast send | delay (scheduled by `startBroadcast`, one per batch of 50 recipients) | `<broadcast code>:<n>` | provider key `broadcast:<BC code>:<CU code>` | EP-34-S7: checks consent again per recipient (a customer who opted out is skipped with reason "opted out"), then sends through EP-12 `sendTemplateMessage`: the plain template, or the `_pieces` template with the showcase link as a secret parameter (stored message keeps only the showcase code). A provider failure fails that row and the batch goes on; the job then throws so EP-10 retries the queued and failed rows (5 attempts). The broadcast becomes `sent` when no row is queued. The `broadcast_<id>_pieces` Meta templates must be registered with secret variable 2 (`createWhatsAppTemplate`, `secretVariables: [2]`). |
| `showcase-send` | showcase send | delay (scheduled by `sendShowcase` for a showcase sent to one person) | showcase code (`SC-<year>-NNNN`) | provider key `showcase:<SC code>:<CU code>` | EP-34-S13: checks consent again, then sends through EP-12 `sendTemplateMessage` the `showcase` template's `broadcast_showcase_pieces` Meta template: {{1}} the first name, {{2}} the showcase link as a secret parameter (the stored message keeps only the showcase code). A refusal is logged against the code and not retried; a provider failure is rethrown so EP-10 retries (5 attempts). Sending to an audience does not use this job: it goes through `startBroadcast` and `broadcast-send`. `broadcast_showcase_pieces` must be registered with secret variable 2 (`createWhatsAppTemplate`, `secretVariables: [2]`). |
| `file-retention` | retention run | daily 03:00 Asia/Kolkata | IST date | none (removed files are skipped) | Registered only when file storage is configured (`STORAGE_BUCKET`, EP-09-S12, `src/files/file-retention.ts`). Removes files past their class's keep period (`po`: `FILE_RETENTION_PO_DAYS`, default 365; `standard`: `FILE_RETENTION_STANDARD_DAYS`, unset = kept): deletes the three objects, sets `removed_at`, deletes the attachments, audit `file_removed_by_retention` per owner. A file whose object delete fails is retried next run. Logs `[jobs] file-retention removed po=N standard=N failed=N`. |
| `lead-escalation` | escalation job | delay (one row per lead) | lead uuid | `<lead code>:escalate` | EP-11-S7: scheduled by the `lead.sla_passed` notification rule when staff are told first, due `settings.lead_escalation_minutes` (default 240) later. Locks the lead; still `needs_glance`/`opened` and not yet escalated gives the owner one late notice per channel and sets `lead_escalations.escalated`. No audit entry (notifications are not audited). |
| `notify-deliver` | notification delivery | delay (one row per whatsapp or email notification) | notification uuid | `notify:<NT code>` | EP-11-S12 to S14: sends one queued notification by Gmail or the WhatsApp sender (the Meta sender of EP-12 in `whatsapp` mode), 5 attempts with the backoff above; WhatsApp is due at 09:00 Asia/Kolkata when made between 21:00 and 09:00. Registered in `src/index.ts` with the configured senders. See [notifications.md](notifications.md). |
| `rate-counter-cleanup` | rate-limit cleanup | every 60 minutes | slot UTC ISO time | none (idempotent SQL) | EP-39-S2, S3: deletes `rate_limit_counters` rows whose window has ended. No audit entry (request counts are not business records). Registered in `src/index.ts`. See [security.md](security.md). |
| `deletion-run` | deletion run | delay (one row per approved deletion request) | deletion request uuid | none (does nothing unless the request is `approved`) | EP-39-S9: scheduled by `decideDeletionRequest` on approval, 5 attempts. In one transaction erases the customer, clears the linked leads' name, phone and message, sets their title to "Erased customer", their field values and their intake messages' sender, subject, text and hash (EP-29), detaches the linked files (and those kept only on a copy's intake message) from those leads and deletes the objects of each file no other owner still holds (a file also attached to a piece, job, order copy or another lead is kept, FU-107), renames the customer in the owner notices, marks the request `done`; audit `deletion_run_done` with kinds and counts only. A failed object delete rolls the run back for a retry. Registered in `src/index.ts`. See [security.md](security.md). |
| `access-review-reminder` | access review reminder | daily 09:00 Asia/Kolkata | IST date | sourceKey `access_review:<code>` | EP-39-S12: opens the first access review `ACCESS_REVIEW_INTERVAL_DAYS` (default 90) after its first run; when the open review is due, tells every owner once (`access_review_due` notice). No audit entry. Registered in `src/index.ts`. See [security.md](security.md). |
| `whatsapp-webhook` | WhatsApp intake | delay (one row per verified webhook body) | SHA-256 of the body | none (the provider message id is unique) | EP-12-S6 to S10: scheduled by `POST /api/whatsapp/webhook`, due at once, 5 attempts. Stores each inbound message once, handles the opt-out keyword (audit `customer_opted_out`), stores media through EP-09, hands the message to lead intake, applies receipts and template status updates (audit `whatsapp_template_status_changed`). Registered in `src/index.ts` only with `WHATSAPP_DELIVERY_MODE=whatsapp`. See [whatsapp.md](whatsapp.md). |
| `email-intake` | email intake | delay (one row per SES notification) | SES `mail.messageId` | none (the provider message id is unique) | EP-29-S2, S4, S12: scheduled by `POST /api/email/inbound`, due at once, 5 attempts. Reads the raw email from S3, stores attachments through EP-09 and makes the lead through `intakeInboundMessage`. Registered only with `EMAIL_INTAKE_MODE=ses`. See [leads.md](leads.md#ep-29-automatic-intake). |
| `gmail-lead-poll` | Gmail lead intake | every `GMAIL_INTAKE_POLL_MINUTES` minutes (default 15) | slot UTC ISO time | none (the cursor row lock and the unique provider message id) | Gmail lead automation: reads the inbox mail added since the stored Gmail history id, makes one `needs_glance` lead for each new lead thread through `intakeInboundMessage` (notification `lead_new`) and adds later messages of a thread to its lead (audit `lead_follow_up_added`), all with the cursor update in the run's one transaction; 3 attempts, the last skips a message that keeps failing. Registered in `src/index.ts` only with `GMAIL_INTAKE_MODE=gmail`. See [leads.md](leads.md#gmail-lead-intake). |
| `whatsapp-lead-backfill` | WhatsApp lead backfill | delay (one row per api start) | start UTC ISO time | none (idempotent SQL) | EP-29, FU-EP12-03: scheduled once at each start for the installation shop. Hands every `whatsapp_inbound_messages` row that was processed, is not an opt-out and has no `handed_to_lead_code` (`for update skip locked`) to the lead intake (`intakeInboundMessage`) with its text, media and received time, and sets `handed_to_lead_code`; a later run finds nothing. Audit `lead_created` and `po_attachment_stored` as System (WhatsApp intake). In `productionJobs`. |
| `ops-retention` | observability retention | daily 03:30 Asia/Kolkata | IST date | none (idempotent deletes) | EP-37-S11 (`src/observability/ops-retention.ts`): deletes the shop's `client_timings` and `request_metrics` older than `LOG_RETENTION_DAYS` (default 30) and `ops_alerts` that are no longer open with `last_at` older than that; open alerts and `audit_entries` are never touched. Logs one `jobs` line with the counts. |

## Outbox topics

Rows in `outbox_events` are written in the job's transaction. The live channel (EP-07, [live.md](live.md)) publishes the rows whose topic is in its catalogue; EP-11's notification consumer ([notifications.md](notifications.md)) handles `lead.sla_passed`, `karigar_job.overdue`, `notify.karigar_job_overdue_reminder` and the live topics it has rules for, and marks every row it has seen in `outbox_events.notified_at`; `wishes.run_requested` is a record only (EP-33 queues the wishes in the job itself), and the live publisher never touches the non-live rows. Payloads hold human codes only, never phone, name or token.

| Topic | Payload |
| --- | --- |
| `lead.sla_passed` | `{ leadId, slaBreachedAt }` |
| `karigar_job.overdue` | `{ jobId, overdueSince }` |
| `notify.karigar_job_overdue_reminder` | `{ jobId, karigarId, overdueDays, date }` |
| `wishes.run_requested` | `{ date, items: [{ customerId, kind: 'birthday' \| 'anniversary' }] }` |
| `lead.alert` (live) | written by the SLA breach job next to `lead.sla_passed`: "Lead arrived / passed its SLA" to staff and owner |
| `karigar_job.status_changed` (live) | written by the overdue job on the first overdue day next to `karigar_job.overdue`: "Karigar job status changed" to staff, owner and the job's karigar |
| `user.access_changed` (live) | written by EP-05 on deactivate or role change; delivered to that user's streams |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `JOBS_ENABLED` | `true` | `false` keeps the scheduler off (the api still serves requests). |
| `JOBS_POLL_INTERVAL_MS` | `15000` | How often the scheduler looks for due jobs, 1000–60000. |

The lead SLA uses `settings.lead_sla_hours` (default 8) and `settings.lead_sla_counting` (only `clock_hours` for now, see A2).

## Scheduling and cancelling from service code

Schedule, Cancel and Run are TypeScript functions, never contract operations, so no browser session can call them (`POST /api/ops/scheduleJob` answers `not_found`). Call them inside the operation's transaction (`tx.client`) so they commit or roll back with the change:

- `scheduleJob(client, shop, { jobName, runKey, dueAt, maxAttempts, now, payload?, idempotencyKey? })` and `cancelJob(client, shop, jobName, runKey)` in `src/jobs/job-store.ts`.
- Lead transitions: `scheduleLeadSlaTimer(client, shop, leadId, now)` when a lead arrives, `leadSlaTimerAfterTransition(client, shop, { leadId, state })` after a state change (cancels only when the lead leaves `needs_glance`/`opened`), `rescheduleLeadSlaTimers(client, shop, now)` after an SLA setting change (`src/jobs/handlers/lead-sla.ts`). `markLeadLost` already calls `leadSlaTimerAfterTransition`.
- A new job: add a `JobDefinition` (`src/jobs/job-definition.ts`) to `productionJobs` in `src/jobs/production-jobs.ts`.

## Owner view of runs (S13)

- `listJobRuns` (list): `{ cursor?, pageSize?, result?: 'ok' | 'retrying' | 'failed', jobName? }` → newest 50 first with `id` (run code), `jobName`, `scheduledAt`/`startedAt`/`finishedAt` (UTC ISO) and `*Local` (Asia/Kolkata with `+05:30`), `attempts`, `result`, `errorText`, and `nextCursor`.
- `retryJobRun` (command): `{ runId }` puts a failed run back for one more attempt under the same idempotency key; audited `job_run_retried` with the Owner as actor. A run that is not failed answers `rule_refused`.
- Both are Owner only (`ctx.by.role === 'owner'`); Staff and Karigar get `forbidden`. API only: S13 has no mockup, so there is no screen yet.

## Open items

- **A2 (open decision):** does the 8-hour lead SLA count shop hours or clock hours? The due time comes only from shared `leadSlaDueAt(arrivedAt, { leadSlaHours, leadSlaCounting })`. The setting `settings.lead_sla_counting` defaults to `clock_hours` and its check allows only that value; it is a placeholder until EP-13 adds shop opening hours and `shop_hours`. No opening hours are invented.
- **Overdue job hour:** 00:05 Asia/Kolkata is chosen here; the sources do not name an hour.
- **Reminder frequency:** one overdue reminder per job per Asia/Kolkata day.
- **Who may see and retry runs:** Owner only for now; the check reads `ctx.by.role`, so it keeps working when EP-04 sessions replace the EP-03 dev stub.
- **G17 broadcasts:** scheduled broadcasts run as `broadcast-schedule` and `broadcast-send`, and a showcase sent to one person as `showcase-send` (above). All are registered in `src/index.ts` with `wish-send`, not in `productionJobs`, because they need the WhatsApp outbound service and the showcase link key (derived from `SESSION_SECRET`).
- **G26 event names:** fixed by EP-07. The live catalogue names are `lead.alert` and `karigar_job.status_changed` (written by the same jobs in the same transaction); `lead.sla_passed` and `karigar_job.overdue` stay as they are for the notification epics.
- **EP-09 file retention** is scheduled as `file-retention` (above, when storage is configured); **EP-03 idempotency-record cleanup** is not scheduled yet. Run history grows fast: `lead-sla-timers` and `edit-token-expiry` each write a JobRun every minute (about 2,880 rows a day), so the newest 50 cover about 25 minutes and `RUN-<year>` codes pass 99,999 after about 35 days (codes keep working, they get longer). Use `jobName` (e.g. `lead-sla-breach`, `wishes-9am`) to find the runs that matter; retention of sweep runs is not handled by `file-retention` (it removes stored files only) and is still open.
- **29 February wishes:** the wishes queue matches birthday/anniversary month and day exactly, so a 29 February date is only queued in leap years. EP-33 keeps this (the story's default); greeting on 28 February or 1 March in common years is an owner question (FU-EP33-02).
- **Live delivery** of the live topics is EP-07 ([live.md](live.md)); notifications and wishes stay with EP-11 / EP-33. Screen counts updating live (S5 AC4): `lead.alert` is delivered live and the server badge read counts it, but the web rail and the Leads screen keep reading the in-memory store until EP-08 (FU-012).

## Acceptance criteria map (S1–S13)

Test paths are under `packages/api/test/jobs/` unless they start with `shared/` (`packages/shared/test/`) or `services/` (`packages/api/test/services/`).

| Story | AC | Code | Test |
| --- | --- | --- | --- |
| S1 | 1 delay 5 min runs once within 1 min | `scheduleJob`, `scheduler.tick` | `scheduler.test.ts` "S1 AC1: runs a 5-minute delayed job once, within a minute of its due time" |
| S1 | 2 every minute × 10 | recurring `every` slots | `scheduler.test.ts` "S1 AC2: runs an every-minute job 10 times in 10 minutes" |
| S1 | 3 set UTC time, any machine zone | due times as `timestamptz` params from `Clock` | `scheduler.test.ts` (runs under `TZ` `America/New_York` and `Asia/Tokyo`) |
| S1 | 4 browser session cannot Schedule/Cancel/Run | not in contract → `not_found` | `services/job-runs.test.ts` "S1 AC4: no browser session can Schedule, Cancel or Run a job" |
| S1 | 5 cancelled delayed job never runs | `cancelJob` | `scheduler.test.ts` "S1 AC5: never runs a cancelled delayed job and records no JobRun" |
| S1 | rule: unique names | `createJobRegistry`, `unique (shop_id, name)` | `scheduler.test.ts` "refuses two jobs with the same name", `jobs-schema.test.ts` |
| S2 | 1 ok run | handler transaction finish | `run-history.test.ts` "S2 AC1", `lead-sla.test.ts` "S5 AC1 / S2 AC1" |
| S2 | 2 error text redacted | `redact-error-text.ts` | `run-history.test.ts` "S2 AC2" |
| S2 | 3 in progress: no finish time | claim commits before the handler | `run-history.test.ts` "S2 AC3" |
| S2 | 4 retried twice: 3 attempts, original scheduled time | one run row per occurrence | `run-history.test.ts` "S2 AC4" |
| S2 | 5 newest first, cursor paging | `run-history.ts listRuns` | `run-history.test.ts` "S2 AC5", `services/job-runs.test.ts` "S13 AC1 / S2 AC5" |
| S3 | 1, 2, 4, 5 growing delay, failed after 3, left alone, EP-37 hook | `backoffDelayMs`, failure transaction, `onJobFailed` | `retry-backoff.test.ts` "S3 AC1, AC2, AC4, AC5" and "grows from 30 s, doubling, and stops at 15 minutes" |
| S3 | 3 fail then ok: 2 attempts | | `retry-backoff.test.ts` "S3 AC3" |
| S3 | no attempt past the maximum after a worker stops | `failExhaustedLeases` | `retry-backoff.test.ts` "S3: a worker that stops during the last attempt …" |
| S4 | 1 two workers, one change | `skip locked` + `job_keys` claim | `idempotency.test.ts` "S4 AC1", "runs each pending row once when two runner instances tick together"; `lead-sla.test.ts` "S4 AC1" |
| S4 | 2 committed then crashed | lease reclaim + claimed key | `idempotency.test.ts` "S4 AC2" |
| S4 | 3 overdue twice on one day: one reminder | `<code>:overdue:<date>` | `karigar-overdue.test.ts` "S7 AC4 / S4 AC3" |
| S4 | 4 other key not blocked | per-record key | `idempotency.test.ts` "S4 AC4" |
| S4 | 5 rolled back: key free | key claim in the same transaction | `idempotency.test.ts` "S4 AC5" |
| S5 | 1 09:00 lead late at 17:00, once | `leadSlaBreachJob` | `lead-sla.test.ts` "S5 AC1 / S2 AC1" |
| S5 | 2 opened lead also late | `slaRunning` | `lead-sla.test.ts` "S5 AC2" |
| S5 | 3 8 → 6 h within a minute | `leadSlaTimersJob` | `lead-sla.test.ts` "S5 AC3" |
| S5 | 4 event within a minute | outbox row at the due tick | `lead-sla.test.ts` "S5 AC4" (live screens: EP-07) |
| S5 | 5 one replaceable function | `leadSlaDueAt` | `lead-sla.test.ts` "S5 AC5", `shared/job-timers.test.ts` |
| S6 | 1 worked at 12:00: no breach | `leadSlaTimerAfterTransition` | `lead-sla.test.ts` "S6 AC1" |
| S6 | 2 cancel races pickup | `for update` re-check | `lead-sla.test.ts` "S6 AC2" |
| S6 | 3 needs_glance → opened keeps timer | | `lead-sla.test.ts` "S6 AC3" |
| S6 | 4 transition rolls back: timer pending | cancel in caller's transaction | `lead-sla.test.ts` "S6 AC4" |
| S6 | 5 already late keeps breach time | | `lead-sla.test.ts` "S6 AC5", "S6: markLeadLost cancels the timer" |
| S7 | 1 MO-2026-118 overdue on 2 Nov | `karigarOverdueJob` | `karigar-overdue.test.ts` "S7 AC1" |
| S7 | 2 confirmed date wins | `agreedDate` | `karigar-overdue.test.ts` "S7 AC2", `shared/job-timers.test.ts` |
| S7 | 3 handed over never overdue | | `karigar-overdue.test.ts` "S7 AC3" |
| S7 | 4 same day: no second reminder | key | `karigar-overdue.test.ts` "S7 AC4 / S4 AC3" |
| S7 | 5 "passed its agreed date" published | outbox `karigar_job.overdue` once | `karigar-overdue.test.ts` "S7 AC5" |
| S8 | 1 11 min → expired | `editTokenExpiryJob` | `edit-token-expiry.test.ts` "S8 AC1" |
| S8 | 2 ED-101/ED-102 expired and refused | sweep + shared `checkToken` | `edit-token-expiry.test.ts` "S8 AC2" |
| S8 | 3 9 min untouched | | `edit-token-expiry.test.ts` "S8 AC3" |
| S8 | 4 used token unchanged | `status = 'token_sent'` filter | `edit-token-expiry.test.ts` "S8 AC4" |
| S8 | 5 10 min 30 s before sweep: refused | shared `checkToken` | `edit-token-expiry.test.ts` "S8 AC5" |
| S9 | 1 09:00 IST = 03:30 UTC, handed once | `wishesJob` | `wishes.test.ts` "S9 AC1" |
| S9 | 2 off: run ok, nothing handed | | `wishes.test.ts` "S9 AC2" |
| S9 | 3 twice: once | `wishes:<date>` | `wishes.test.ts` "S9 AC3" |
| S9 | 4 UTC machine: still 09:00 IST | `dailyOccurrence` | `wishes.test.ts` "S9 AC4" |
| S9 | 5 consent not applied | no consent filter | `wishes.test.ts` "S9 AC5" |
| S10 | 1 18:45Z → 2 Nov | `shopDate` | `shared/shop-time.test.ts` "S10 AC1" |
| S10 | 2 09:00 IST 1 Nov = 03:30Z | `shopDateTime` | `shared/shop-time.test.ts` "S10 AC2" |
| S10 | 3 1 day overdue | `jobOverdueDays` | `shared/job-timers.test.ts` "S10 AC3" |
| S10 | 4 same with TZ UTC / New York | | `shared/job-timers.test.ts` (TZ `UTC`, `America/New_York`), `shared/shop-time.test.ts` |
| S10 | 5 no browser-local day maths in jobs | | `no-local-time.test.ts` |
| S11 | 1 down 16:30–17:20, late at 17:00 | past-due rows run on start | `catch-up.test.ts` "S11 AC1" |
| S11 | 2 down 08:50–09:40: wishes once | today's daily occurrence | `catch-up.test.ts` "S11 AC2" |
| S11 | 3 down several days: only today | stale daily → `skipped` | `catch-up.test.ts` "S11 AC3" |
| S11 | 4 overdue missed: once for today | | `catch-up.test.ts` "S11 AC4" |
| S11 | 5 worked during downtime: no change | re-check | `catch-up.test.ts` "S11 AC5" |
| S12 | 1 SLA entry as System (SLA breach job) | `writeJobAudit` | `system-audit.test.ts` "S12 AC1" |
| S12 | 2 overdue entry as System (overdue job) | | `system-audit.test.ts` "S12 AC2" |
| S12 | 3 token reference, never value | `detail` = `token ref <token_ref>` | `system-audit.test.ts` "S12 AC3" |
| S12 | 4 rolled back: no entry | audit in the handler transaction | `system-audit.test.ts` "S12 AC4" |
| S12 | 5 filter by System | `actor_role = 'system'` | `system-audit.test.ts` "S12 AC5" (reader screens: EP-06) |
| S13 | 1 Owner: newest 50 with IST times + cursor | `listJobRuns` | `services/job-runs.test.ts` "S13 AC1 / S2 AC5" |
| S13 | 2 filter failed | `result` input | `services/job-runs.test.ts` "S13 AC2"; by job: "S13: filtering by job name …" |
| S13 | 3 retry failed wishes run: same key, at most once | `retryJobRun` | `services/job-runs.test.ts` "S13 AC3 / AC5" and "S13 AC3: retrying a wishes run that failed on an earlier shop day …" |
| S13 | 4 Staff/Karigar → forbidden | owner check | `services/job-runs.test.ts` "S13 AC4" |
| S13 | 5 retry audited with the Owner | `writeUserAudit` | `services/job-runs.test.ts` "S13 AC3 / AC5" |

"Deployed to staging" in every definition of done waits on D1a / EP-01-S12.

## On approval jobs (EP-46)
`approval-overdue` runs daily at 09:05 Asia/Kolkata and sends one notice per overdue memo (guarded by `approvals.overdue_notified_at` and a claim key). `approval-return-reminder` is a delayed job scheduled 60 minutes after a held return; it sends one more notice if the line is still held and does not repeat.
