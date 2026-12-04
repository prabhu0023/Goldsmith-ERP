# Security and data protection (EP-39)

Rate limits, the consent ledger, deletion requests, the access review, the audit secret guard, secret rotation and the pen-test records. The parts that need staging or production (D1a) are follow-ups, listed under Open items. Epic: [EP-39](../epics/EP-39-security-and-data-protection.md). Stories and their status: [EP-39-stories.md](../stories/EP-39-stories.md). Legal duties under the Digital Personal Data Protection Act, 2023 must be checked with a professional; this branch builds the mechanisms only.

Code:
- Rate limits: `packages/api/src/security/` (`rate-counter-store.ts`, `general-rate-limiter.ts`, `rate-counter-cleanup.ts`), `packages/api/src/auth/auth-rate-limits.ts`.
- Consent: `packages/shared/src/domain/consent-rules.ts`, `packages/api/src/customers/list-consent-history.ts`, `opt-out-reply.ts`, `consent-at-send.ts`.
- Deletion: `packages/shared/src/contract/deletion-requests-contract.ts`, `packages/api/src/privacy/`, `packages/web/src/components/people/DeletionRequestPanel.tsx`.
- Access review: `packages/shared/src/contract/access-review-contract.ts`, `packages/api/src/users/read-access-review.ts`, `record-access-review.ts`, `access-review-reminder.ts`, the section in `packages/web/src/components/people/StaffDirectory.tsx`.
- Audit secret guard: `holdSecrets` in `packages/api/src/audit/audit-writer.ts`.
- Operator records: `packages/api/src/ops/secret-record.ts`, `pentest-record.ts` (commands in `src/ops/cli.ts`).
- Migrations: `20261201T1857_ep39_rate_limit_counters.sql`, `20261201T1905_ep39_consent_ledger.sql`, `20261201T1918_ep39_deletion_requests.sql`, `20261201T1933_ep39_access_reviews.sql`.

## Rate limits (S2, S3)

All counters live in one table, `rate_limit_counters (shop_id, bucket, window_start, hits, expires_at)`, so every api instance sees the same counts. One request's counts are one `insert … on conflict do update … returning` statement. The `rate-counter-cleanup` job deletes expired rows every 60 minutes. The old `auth_rate_counters` table is left in place, unused (FU-109).

| Limit | Buckets | Default | Variables |
| --- | --- | --- | --- |
| Sign-in | `sign_in:phone:<hmac>`, `sign_in:device:<hmac>` | 10 per phone, 30 per address, per 15 min | `AUTH_RATE_WINDOW_MINUTES`, `AUTH_SIGN_IN_PER_PHONE`, `AUTH_SIGN_IN_PER_DEVICE` |
| Password reset | `reset:phone:<hmac>`, `reset:device:<hmac>` | 3 per phone, 10 per address, per 15 min | `AUTH_RESET_PER_PHONE`, `AUTH_RESET_PER_DEVICE` |
| Edit-token requests (EP-25-S9) | `edit_token:proposal:<edit uuid>`, `edit_token:owner:<user uuid>` | 3 per proposal, 10 per owner, per 15 min | `EDIT_TOKEN_WINDOW_MINUTES`, `EDIT_TOKEN_PER_PROPOSAL`, `EDIT_TOKEN_PER_OWNER` |
| Edit-token wrong codes (EP-25-S9) | `edit_tokens.attempts` on the token row (not a window) | 3 per token, then it is burnt | `EDIT_TOKEN_MAX_ATTEMPTS` |
| General API | `general:user:<userId>`, `general:address:<hmac>` | 300 per user, 1,200 per address, per 60 s (provisional) | `API_RATE_WINDOW_SECONDS`, `API_RATE_PER_USER`, `API_RATE_PER_ADDRESS` |

The general limit counts every call of the rate-limit hook, `GET /api/contract-version` (`readContractVersion`) and unknown operations (`unknownOperation`) included, and never `/health` (`readHealth`). A refusal is 429 `rate_limited` with `Retry-After: <seconds>` and "Too many requests. Try again in N seconds.". The HMACs are keyed on `SESSION_SECRET`. The edit-token limits are EP-25's ([edits.md](edits.md), FU-100); the api behind a proxy needs `trust proxy` (FU-006). Until it is set, every caller behind the proxy (signed file reads included) shares one per-address bucket of 1,200 per minute, so one client can get the whole shop refused: FU-006 and FU-108 block production.

## Consent (S1, S4, S5, S6)

`consent_events` gained `channel` (always `whatsapp` today) and `evidence_ref` (the WhatsApp message id of a reply, unique per shop). `listConsentHistory` shows the ledger newest first. The add-customer form records source `form`; the drawer records `counter`. Functions for other epics, from `packages/api/src/customers/index.ts`:

- `recordOptOutReply(client, shop, { fromPhone, text, messageId, at, words })` (S5): for the EP-12 WhatsApp webhook (FU-101). The reply must be one of `WHATSAPP_OPT_OUT_WORDS` (default `STOP`), as the whole message, trimmed, any case. It answers `not_opt_out`, `duplicate`, `no_customer`, `already_opted_out` or `opted_out`, and writes the opt-out with a System actor and the message id as evidence.
- `consentAtSend(client, shop, customerCode)` (S6): for the EP-12, EP-33 and EP-34 send paths (FU-102). It reads the latest committed ledger entry at send time and answers `{ allowed, reason }`.

## Deletion requests (S7, S8, S9)

1. Staff or the owner record a request in the customer drawer (`createDeletionRequest`, received at the counter). One open request per customer. The owners get a `deletion_request_open` notice.
2. The owner approves or refuses it with a reason (`decideDeletionRequest`). Approval stores the targets (the customer, the leads whose phone matches on the last 10 digits, their files; ids only) and schedules the `deletion-run` job.
3. The job erases the customer's five personal fields (as `eraseCustomer`), clears the name and phone on the linked leads, deletes their files from storage (and retries when a delete fails), replaces the customer's name in the request's notices with "Erased customer", then marks the request `done` with the scope counts and writes `deletion_run_done`. Each step can run again safely.

Audit entries of the flow hold codes and counts, never the customer's name or phone. Earlier audit entries are not touched (G22 plan default, FU-107).

## Access review (S12)

`readAccessReview` lists every user who is not deactivated, with role, created date and last sign-in (from the `signed_in` audit entries; "Never" when none). The owner deactivates people from the list (`deactivateUser`, which ends their sessions at once and keeps the last-owner rule) and presses "Mark review done" (`recordAccessReview`). That closes the review, writes `access_review_done` and opens the next one `ACCESS_REVIEW_INTERVAL_DAYS` later (default 90). The `access-review-reminder` job (daily 09:00 Asia/Kolkata) opens the first review 90 days after its first run and tells the owners once when a review is overdue.

## Audit secret guard (S10)

A flow that holds a plain secret calls `holdSecrets(client, values)` on its transaction client. `appendAudit` on that client then refuses, before the insert, any entry whose summary, detail, reason, reference, token reference or stored before or after value contains one of them: it throws "An audit entry must not hold a secret" and the transaction rolls back. Values shorter than 6 characters are not held. `withTransaction` forgets the held values when the transaction ends, so a pooled connection never carries them into the next one. Activation and reset hold the link token, and issuing a link holds its token. Passwords are not held: sign-in entries carry the user's name and the caller's device label, and a password that happens to be part of either would make the guard roll back the failure count and the `sign_in_failed` entry (or refuse a new password that is part of the user's name). The entries never take a password by construction, and `token-references.test.ts` scans the stored rows for one (AC3). The edit-token flow of EP-25 holds its 6 digits on agree and apply (FU-103, [edits.md](edits.md)).

## Owner-only settings (S11)

Every key of `SETTING_KEYS` is owner-only (`setSetting: ownerOnly`), the G12 plan default. `test/security/owner-only-settings.test.ts` builds a valid value from each key's schema, so a new key is covered without a change to the test.

## Secrets and the pen test (S13, S15)

- Rotation procedure: [secrets-rotation.md](secrets-rotation.md). Record each rotation with `npm run secret:record -- --secret <NAME> --date <YYYY-MM-DD>`; rows go to [secret-rotations.md](secret-rotations.md) and never hold a value.
- Pen test: [pen-test.md](pen-test.md). `npm run pentest:scope`, `pentest:finding`, `pentest:decide` and `pentest:check` keep the scope approval and findings in a JSON file outside the repository; `pentest:check` exits 1 while the scope is unapproved or a finding is open.

## Plan defaults

These were sent to the owner "unless you say otherwise" and no objection came. They are not decisions: each stays open in the epic and in the named follow-up.

- General API limit (S3): 300 per user and 1,200 per address per minute, `readHealth` exempt (answered by the owner; tune in staging, FU-108). Access review every 90 days (answered by the owner).
- Sign-in and reset limits (S2): the EP-04 values above. The edit-token limits are EP-25's: 3 wrong codes per token, 3 requests per proposal and 10 per owner per 15 minutes (FU-100, FU-EP25-02).
- Opt-out words (S5): `STOP` only (FU-101).
- The consent box stays unticked by default (S4, EP-17 decision 6); the server records only the value submitted.
- G22 (S9): earlier audit entries are never touched; new entries hold no personal values (FU-107).
- G12 (S11): every setting is owner-only.
- Deletion deadline and who may request on a customer's behalf (S7, S8): no rule; the server records `received_via` and `recorded_by` only.
- Staff and karigar phones (S7, S9): out of scope; deletion requests are for customers only (FU-107).
- D10 outside tools (S9): recorded in docs only (FU-107).
- Who runs the pen test and when (S15): recorded in `pen-test.md` once known (FU-106).
- G9 (S14): answered by the owner: the public showcase link exists, lasts a fixed 14 days, and staff or the owner can revoke it; the page shows photo, name, purity, style and pure gold and never a price, tag number, HUID, maker, supplier, date, customer or staff data. Built by EP-34-S14a and S14b ([broadcast.md](broadcast.md)). The EP-39-S14 security sign-off and the external pen test stay human tasks (FU-EP34-09).

## Acceptance map

| Story | AC | Where it is met | Test |
| --- | --- | --- | --- |
| S1 | 1 to 5 | consent ledger migration, `listConsentHistory` | `packages/api/test/customers/consent-ledger.test.ts` |
| S2 | 1 to 5 (6 local part; edit-token limit FU-100) | `checkAuthLimits` on `rate_limit_counters` | `packages/api/test/auth/rate-limits.test.ts`, `lockout.test.ts`; `packages/api/test/security/auth-limits-shared.test.ts` (AC5); `d4-review.test.ts` (AC6, local) |
| S3 | 1 to 5 (the values are tuned in staging, FU-108) | `createGeneralRateLimiter`, `Retry-After`; the public showcase read is counted as `readPublicShowcase` per address | `packages/api/test/security/general-rate-limit.test.ts`, `showcase-rate-limit.test.ts` (AC5) |
| S4 | 1 to 5 | `OnboardCustomer.tsx` (`form`), `recordConsent` (`counter`) | `consent-ledger.test.ts`; `packages/web/src/components/people/customers-screens.test.tsx` |
| S5 | 1 to 5 at function level (webhook FU-101) | `recordOptOutReply`, `isOptOutReply` | `packages/api/test/customers/opt-out-reply.test.ts`; `packages/shared/test/consent-rules.test.ts` |
| S6 | 1 to 3 at function level (send paths FU-102) | `consentAtSend` | `opt-out-reply.test.ts` |
| S7 | 1 to 5 | `createDeletionRequest`, `DeletionRequestPanel.tsx` | `packages/api/test/privacy/deletion-requests.test.ts`; `customers-screens.test.tsx` |
| S8 | 1 to 5 | `decideDeletionRequest` | `deletion-requests.test.ts` |
| S9 | 1 to 6 (G22, D10, restores FU-107) | `deletion-run` job | `packages/api/test/privacy/deletion-run.test.ts` |
| S10 | 1, 2, 4; 3 for sign-in, activation, reset and links (edit apply, WhatsApp store, log redaction FU-103) | `holdSecrets`, `appendAudit` | `packages/api/test/security/token-references.test.ts`; `packages/api/test/audit/no-secrets.test.ts`; `packages/api/test/security/no-secrets-in-logs.test.ts` |
| S11 | 1 to 5 | `OPERATION_RULES.setSetting` | `packages/api/test/security/owner-only-settings.test.ts`; `packages/api/test/audit/settings-audit.test.ts` |
| S12 | 1 to 6 | access review operations and job, `StaffDirectory.tsx` | `packages/api/test/users/access-review.test.ts`; `packages/web/src/components/people/people-screens.test.tsx` |
| S13 | 1, 4 (2, 3 on staging FU-104; 5 by the CI secret scan) | `secrets-rotation.md`, `secret:record` | `packages/api/test/ops/secret-record.test.ts` |
| S14 | the link exists (EP-34-S14a, S14b: hash only stored, 14 days, revoke, the same answer for a dead token, no price or customer data); the sign-off record is not built (FU-EP34-09) | `showcase-link.ts`, `public-showcase-router.ts` | `packages/api/test/broadcast/showcase-link.test.ts`, `public-showcase.test.ts` |
| S15 | 1 to 5 locally, 6 in the suite (external test FU-106) | `pen-test.md`, `pentest:*` | `packages/api/test/ops/pentest-record.test.ts`; `packages/api/test/permissions/shop-scoping.test.ts` |

## Open items

FU-100 to FU-109 in [followups.md](../followups.md).
