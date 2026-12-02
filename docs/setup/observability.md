# Observability (EP-37)

Structured logs with one request id across services, redaction, error reports, client timings, operational alerts to the developer, an outside-app watcher (uptime, missed job runs, live-delivery median), an acknowledge command, a text dashboard and retention. The local half is built and tested; the cloud half (CloudWatch in ap-south-1) is in [AWS mapping](#aws-mapping) and built at deployment (EP-01-S12). Stories: [EP-37 stories](../stories/EP-37-stories.md). Code: `packages/api/src/observability/` (alerts in `alerts/`), `packages/shared/src/domain/{log-redaction,alert-rules,client-routes}.ts`, `packages/shared/src/contract/observability-contract.ts`, `packages/web/src/observability/`. Tests: `packages/api/test/observability/`.

## Answered questions

The owner accepted every recommendation. Each number is the default of a variable below.

| # | Question | Answer |
| --- | --- | --- |
| 1 | D1a: built-in logs and metrics or a separate tool | CloudWatch only (Logs, Metrics, Alarms, Dashboards), no extra vendor. Client error reports come in through our own operation and are written to the log. Locally, logs are JSON lines on stdout. |
| 2 | D10: must monitoring data stay in India | Yes: CloudWatch in ap-south-1. |
| 3 | Alert route | The developer gets every alert by email, at any hour, at `ALERT_EMAIL`, through the EP-11 email sender. The owner also gets an in-app notice (`ops_alert`) for a failed edit-token send and a missed 9 am wishes run. In the cloud, uptime alerts go by SNS email from outside the app. |
| 4 | Log retention | 30 days (`LOG_RETENTION_DAYS`). |
| 5 | Failed uptime checks before an alert | 3 in a row (`UPTIME_FAILURES_BEFORE_ALERT`), one check a minute. |
| 6 | Owner status line when WhatsApp is down | Not in v1 (FU-EP37-06). |
| 7 | Grace for a missed scheduled run | 30 minutes (`JOB_MISSED_GRACE_MINUTES`). |
| 8 | Live-event median window | Rolling 15 minutes with at least 20 samples (`LIVE_LATENCY_WINDOW_MINUTES`, `LIVE_LATENCY_MIN_SAMPLES`). |
| 9 | Resend of an unacknowledged alert | After 1 hour for high severity, never for the rest (`ALERT_RESEND_MINUTES`). |
| 10 | Slow screen alert | Dashboard only: the route is marked `over target`. |
| 11 | Alert storage and who the operator is | Table `ops_alerts`, read and acknowledged by command (`alerts:list`, `alerts:ack`). No contract operation and no new role. |
| 12 | Alert grouping | 60 minutes, by kind and error code (`ALERT_GROUP_MINUTES`). |
| 13 | Client timing sample rates | 10% of live-event arrivals, 25% of screen loads (`VITE_LIVE_TIMING_SAMPLE_RATE`, `VITE_SCREEN_TIMING_SAMPLE_RATE`). |
| 14 | Logging overhead | Under 5 ms per request, checked by `logger.test.ts`. |

## Commands

Run from the repository root. They read `DATABASE_URL`, `APP_ENV` and `LANE` like the database commands (lane e reads `goldsmith_dev_e`) and run apart from the api, so an api or scheduler outage is still reported. Exit code 0 on success; on failure one line `Error: ...` on stderr and exit code 1. Their own log lines go to stderr.

| Command | What it does |
| --- | --- |
| `npm run uptime:check` | One Read Health check of `UPTIME_TARGET_URL`. Appends the result to `uptime.jsonl`; after `UPTIME_FAILURES_BEFORE_ALERT` failures in a row raises one `uptime_down` alert; the first pass after it sends a recovery email and resolves the alert. Exit 1 when the check failed. |
| `npm run ops:watch` | Every minute: the uptime check, the missed-run check (`job_missed`), the live-delivery median (`live_latency`), the resend of unacknowledged high-severity alerts, and pruning `uptime.jsonl` to `LOG_RETENTION_DAYS`. Exit 1 only when a step could not run. |
| `npm run alerts:list [-- --all]` | Open alerts (or every alert), newest first: time in UTC and Asia/Kolkata, code, kind, severity, status, count, subject, message. |
| `npm run alerts:ack -- AL-2026-00001 --by <name>` | Acknowledges an open alert once. A second acknowledgement is refused and names the first. |
| `npm run ops:dashboard [-- --window 24h\|7d\|30d] [--json]` | The dashboard panels for the window (default 24 h), every time in Asia/Kolkata. |

The ops-retention job and the request-metrics flush run inside the api; see [jobs.md](jobs.md).

## Variables

Every variable is optional and listed in `.env.example` with an empty value. Gmail credentials stay in env vars only and are never logged.

| Variable | Read by | Default | Meaning |
| --- | --- | --- | --- |
| `RELEASE_VERSION` | api | `dev` | The release named in every error report; set by the deploy (FU-EP37-02). |
| `ALERT_EMAIL` | api, watcher | unset | Where every alert is emailed. Unset: alerts are stored and logged, not emailed (one warning line). |
| `ALERT_GROUP_MINUTES` | api, watcher | 60 | Repeats of an alert of the same kind and error inside this window are one alert with a count. |
| `LOG_RETENTION_DAYS` | api, watcher | 30 | Days client timings, request metrics, closed alerts and uptime results are kept. |
| `ALERT_RESEND_MINUTES` | watcher | 60 | An open high-severity alert is emailed again after this long. |
| `UPTIME_TARGET_URL` | watcher | `http://localhost:<lane api port>/health` | The Read Health URL. |
| `UPTIME_FAILURES_BEFORE_ALERT` | watcher | 3 | Failed checks in a row before the alert. |
| `UPTIME_TIMEOUT_MS` | watcher | 5000 | A slower answer is a failure. |
| `JOB_MISSED_GRACE_MINUTES` | watcher | 30 | Minutes after a scheduled time before a missing run is an alert. |
| `LIVE_LATENCY_WINDOW_MINUTES` | watcher | 15 | Window of the live-delivery median. |
| `LIVE_LATENCY_MIN_SAMPLES` | watcher | 20 | Fewest samples before a median over 1 s raises an alert. |
| `OBSERVABILITY_DIR` | watcher | `.observability` in the repository | Folder of `uptime.jsonl` and `uptime-state.json`, with a lane subfolder. Git-ignored. |
| `VITE_LIVE_TIMING_SAMPLE_RATE` | web build | 0.1 | Share of live-event arrivals reported, 0 to 1. |
| `VITE_SCREEN_TIMING_SAMPLE_RATE` | web build | 0.25 | Share of screen loads reported, 0 to 1. |

The watcher also reads `ACCOUNT_EMAIL_MODE`, `GMAIL_USER` and `GMAIL_APP_PASSWORD` to send its emails.

## Log lines

One JSON object per line on stdout (`src/observability/logger.ts`), after redaction:

```json
{"time":"2026-11-21T10:00:00.012Z","requestId":"5f0c…","service":"api","operation":"markLeadLost","actorId":"…","role":"staff","outcome":"ok","durationMs":7}
```

- `time` is UTC. `outcome` is `ok`, `refused` (4xx, with `code`, for example `rule_refused`; not an error) or `error` (5xx).
- Request id: the api makes one per request (a browser `X-Request-Id` header is ignored) and answers it in the `X-Request-Id` response header. It is stored on `outbox_events.request_id` and `pending_jobs.request_id`, so the notification consumer (`service notifications`, operation = topic), the job run (`service jobs`, operation = job name, `detail { runCode, attempt }`), the send (`service whatsapp` or `email`, operation `send`) and the live publish (`service live`, operation `publish`, `detail { topic, seq }`) lines carry the same id. A scheduled run with no request gets its own id.
- Error reports: an unhandled api error writes one line with `kind: "error_report"`, `release`, `message` and `stack` and the request's id. `createClientErrorReport` writes the same kind with service `web`, or `portal` for a karigar, and the session's role and route id.
- Redaction (`packages/shared/src/domain/log-redaction.ts`): values of keys like password, link, token, secret, phone, email, customerName, name, cookie and authorization become `[redacted]` (keys ending `Id`, `Ref`, `Reference` or `Code` are kept); URLs, emails, Indian mobile numbers, bearer values and `token=` values in free text are redacted too.

## Client reports

Two contract operations, both `command`, open to every signed-in role, no audit entry (operational telemetry, epic section 9). Without a session they answer 401.

- `createClientErrorReport { routeId, message, stack?, source: 'error' | 'unhandledrejection' }`. The browser sends a repeated error (same source, route and message) once per minute and at most 10 reports a minute.
- `createClientTiming { timing }`, where `timing` is `{ type: 'live_event', eventName, seq, receivedAt, sentAt, catchUp }` or `{ type: 'screen_load', routeId, loadMs, deviceType }`. A live event's delivery time is computed on the server against `outbox_events.published_at`, correcting the client clock by `server now − sentAt`. Rows go to `client_timings` with no content, entity id or user id. A delivery longer than the live replay window (5 minutes) is answered ok and not stored. A screen load counts from the page load only for the first screen of a session restored on page load; after a sign-in or link screen it counts from the route change.
- Trust: `receivedAt`, `sentAt` and `loadMs` come from the signed-in browser, so any signed-in staff or karigar session can send crafted figures within those bounds and move the live-delivery and screen-load panels, or raise `live_latency`. For a single-shop install with known users that is accepted. Neither operation has a server-side rate limit yet (FU-EP37-07).

## Alert route

`createAlertRoute` (`src/observability/alerts/alert-route.ts`) records each alert in `ops_alerts` (code `AL-<year>-NNNNN`) and, for a new alert, emails `ALERT_EMAIL` with subject `[JGD alert] <severity> <kind> <subject>` and the time in UTC and Asia/Kolkata. A repeat inside its group window adds to the count and is not re-sent, also after the alert was acknowledged: an acknowledgement holds until the group window ends (for `job_missed`, the end of the IST day). With `ALERT_EMAIL` unset nothing is emailed and nothing is resent. A bad alert setting (`ALERT_EMAIL`, `ALERT_GROUP_MINUTES`, the email sender) does not stop the EP-38 backup commands: only the alert-route sink fails, with a warning line, and `alerts.jsonl` and the outbox still record the backup failure. Every text is redacted. Producers:

| Kind | Raised by | Severity |
| --- | --- | --- |
| `send_failed` | `reportDeliveryFailure` on a notice's last failed attempt, named by message kind (edit token, wish, broadcast, alert) | high for edit token (plus an owner notice), else normal |
| `email_failed` | a failed activation or reset email | normal |
| `job_failed` | the scheduler's `onJobFailed` (not `notify-deliver`, whose failure is a send alert); a daily job groups for its IST day | normal |
| `job_missed` | `ops:watch` missed-run check, grouped per job and IST day | normal (owner notice for `wishes-9am`) |
| `uptime_down` | `uptime:check` / `ops:watch` | high |
| `live_latency` | `ops:watch`, median over 1 s | normal |
| `backup_failed` | EP-38 backup commands (FU-018) | normal |

## Dashboard

`npm run ops:dashboard` reads the product database: requests per operation from `request_metrics` (count, ok, refused, errors, average duration, plus an hourly or daily series and the count of client error reports), job runs and failures per job from `job_runs`, sends per channel and message kind from `notifications` (notices, attempts, sent, final failures, queued), live delivery median and p90 against 1 s (catch-up left out) and screen-load median and p90 per route against 2 s with `over target`. The api counts requests in memory per UTC minute and writes them once a minute and on shutdown. No contract operation serves the dashboard, so no shop session can open it.

## Schedule on one machine

`ops:watch` must run every minute from outside the api. A cron line:

```cron
* * * * * cd /path/to/repo && npm run ops:watch >> .observability/cron.log 2>&1
```

On macOS use launchd (`~/Library/LaunchAgents/com.goldsmith.ops-watch.plist`, load it with `launchctl load`):

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.goldsmith.ops-watch</string>
  <key>WorkingDirectory</key><string>/path/to/repo</string>
  <key>ProgramArguments</key><array>
    <string>/bin/sh</string><string>-lc</string>
    <string>npm run ops:watch</string>
  </array>
  <key>StartInterval</key><integer>60</integer>
  <key>StandardErrorPath</key><string>/path/to/repo/.observability/launchd.log</string>
</dict></plist>
```

## Acceptance map (S1 to S11)

Class: **L** built local and tested, **C** cloud, documented only (see AWS mapping, to build at deployment, EP-01-S12), **N** not possible yet because a story it needs does not exist. Tests are in `packages/api/test/observability/` unless named otherwise.

| Story | Criterion | Class | How |
| --- | --- | --- | --- |
| S1 | 1 one api line with every field | L (N for Propose edit) | `request-log.test.ts` with `markLeadLost`; Propose edit is EP-25 (FU-EP37-05) |
| S1 | 2 one request id across api, notification, send and publish lines | L (N for the edit token and EP-12 send) | `request-id-flow.test.ts` through the late-lead WhatsApp notice and the stub sender (FU-EP37-05) |
| S1 | 3 a refusal is `refused` with its code | L | `request-log.test.ts` |
| S1 | 4 an error line shares the error report's request id | L | `request-log.test.ts` |
| S1 | 5 a job run gets its own id and service `jobs` | L | `request-id-flow.test.ts` |
| S1 | logs searchable in the cloud | C | CloudWatch Logs (FU-EP37-01) |
| S1 | under 5 ms per request | L | `logger.test.ts` |
| S2 | 1 no password or link in sign-in and reset lines | L | `redaction-flows.test.ts` |
| S2 | 2 no edit-token value | N | agree and apply are EP-25 (FU-EP37-05) |
| S2 | 3 and 4 fields and free-text mobiles redacted | L | `packages/shared/test/log-redaction.test.ts` |
| S2 | 5 the suite fails on a leak | L | the tests above and `test/security/no-secrets-in-logs.test.ts` (FU-027 S11 AC3) |
| S3 | 1 api error report with release, request id, message, stack | L | `request-log.test.ts`; the CloudWatch alarm is C (FU-EP37-02) |
| S3 | 2 web report: service, release, route, role, no name or phone | L | `client-reports.test.ts`, `packages/web/src/observability/error-reporter.test.ts` |
| S3 | 3 portal report for a karigar | L | `client-reports.test.ts` |
| S3 | 4 no report for a refusal | L | `request-log.test.ts` |
| S3 | 5 no session is refused | L | `client-reports.test.ts` |
| S4 | 1 result stored | L (C for production) | `alerts/uptime.test.ts`; the production checker is a canary (FU-EP37-03) |
| S4 | 2 one alert after 3 failures, first failure time | L | `alerts/uptime.test.ts` |
| S4 | 3 database `down` is a failure | L | `alerts/uptime.test.ts` |
| S4 | 4 recovery notice and resolved | L | `alerts/uptime.test.ts` |
| S4 | 5 alert arrives with the app host down | L + C | the watcher emails without the api or database; in the cloud it runs on other infrastructure (FU-EP37-03) |
| S5 | 1 and 2 edit-token alert, template, error code, high, no phone or token | L (N for the real producer) | `alerts/send-failed.test.ts` with a test edit_token template; the producer is EP-25, the EP-12 report EP-12-S12 (FU-EP37-05) |
| S5 | 3 30 wish failures give one alert of 30 | L (N for wishes) | `alerts/send-failed.test.ts`; wish sends are EP-33 (FU-EP37-05) |
| S5 | 4 a retry that succeeds gives no alert | L | `alerts/send-failed.test.ts` |
| S5 | 5 broadcast receipt failure | L (N for receipts) | the `broadcast` mapping is tested; receipts are EP-12-S9, broadcasts EP-34 (FU-EP37-05) |
| S5 | owner status line | N | not in v1 (FU-EP37-06) |
| S6 | 1 job and error text | L | `alerts/job-alerts.test.ts` |
| S6 | 2 missed 9 am wishes run | L | `alerts/job-alerts.test.ts` |
| S6 | 3 late run inside the grace | L | `alerts/job-alerts.test.ts` |
| S6 | 4 one alert per day, same-day repeats grouped | L | `alerts/job-alerts.test.ts` |
| S6 | 5 the check runs outside the job runner | L + C | no scheduler started in the test; EventBridge in the cloud (FU-EP37-03) |
| S7 | 1 delivery time with the clock corrected | L | `client-timings.test.ts` |
| S7 | 2 sampled and deferred | L | `packages/web/src/observability/timing-reporter.test.ts` |
| S7 | 3 alert when the median passes 1 s | L | `live-latency.test.ts`; the metric series is C (FU-EP37-04) |
| S7 | 4 catch-up stored and left out | L | `client-timings.test.ts`, `packages/shared/test/live-client.test.ts` |
| S7 | 5 no content stored | L | `client-timings.test.ts` |
| S8 | 1 and 2 route, load time, device, portal | L | `client-timings.test.ts`, `packages/web/src/observability/signed-in-reporters.test.ts` |
| S8 | 3 and 4 median, p90 per route, `over target` | L | `dashboard.test.ts`; real-device figures are C (FU-EP37-04) |
| S8 | 5 sent after the screen shows | L | `packages/web/src/observability/timing-reporter.test.ts` |
| S9 | 1 requests and errors per operation, refusals apart | L | `dashboard.test.ts`, `request-metrics.test.ts` |
| S9 | 2 jobs per name for 24 h and 30 d | L | `dashboard.test.ts` |
| S9 | 3 sends per message kind | L | `dashboard.test.ts` |
| S9 | 4 Asia/Kolkata times | L | `dashboard.test.ts` |
| S9 | 5 shop accounts refused | L + C | no contract operation (`dashboard.test.ts`); operator-only IAM on CloudWatch (FU-EP37-04) |
| S9 | 6 staging and production dashboards | C | CloudWatch dashboards (FU-EP37-04) |
| S10 | 1 newest first | L | `alerts/acknowledge.test.ts` |
| S10 | 2 acknowledged by and at, leaves the open list | L | `alerts/acknowledge.test.ts` |
| S10 | 3 second acknowledgement refused | L | `alerts/acknowledge.test.ts` |
| S10 | 4 resend after the agreed time | L | `alerts/acknowledge.test.ts` |
| S10 | 5 non-operators refused | L | `alerts/acknowledge.test.ts` (no contract operation) |
| S11 | 1 and 2 older rows deleted and not found | L + C | `retention.test.ts` (client timings, request metrics, closed alerts, `uptime.jsonl`); the CloudWatch Logs retention policy is C (FU-EP37-01) |
| S11 | 3 newer rows kept | L | `retention.test.ts` |
| S11 | 4 audit log untouched | L | `retention.test.ts` (row count and checksum) |

## AWS mapping

Region ap-south-1 (Mumbai). Each item is to build at deployment (EP-01-S12); none exists locally.

| Local | AWS | Follow-up |
| --- | --- | --- |
| JSON lines on stdout | CloudWatch Logs, one log group per environment, Logs Insights queries by request id, retention policy equal to `LOG_RETENTION_DAYS` | FU-EP37-01 |
| `error_report` lines | A metric filter on `kind = error_report` with an alarm; `RELEASE_VERSION` set by the deploy | FU-EP37-02 |
| `uptime:check` and `ops:watch` on the developer machine | A CloudWatch Synthetics canary (or Route 53 health check) on `/health` every minute, an alarm after 3 failures to SNS email; `ops:watch` scheduled by EventBridge on infrastructure apart from the api | FU-EP37-03 |
| `ops:dashboard`, `request_metrics`, `client_timings` | CloudWatch dashboards and metrics for staging and production (requests, errors, jobs, sends, live delivery, screen loads) with operator-only IAM access | FU-EP37-04 |
| `ALERT_EMAIL` through the EP-11 email sender | The same route from the api; SNS email for the alarms above | FU-EP37-03 |

## Open items

Listed in [followups.md](../followups.md): FU-EP37-01 to FU-EP37-04 (cloud), FU-EP37-05 (acceptance criteria that wait on EP-25, EP-12, EP-33 and EP-34) and FU-EP37-06 (the owner's status line, not in v1).
