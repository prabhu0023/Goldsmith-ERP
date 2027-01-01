# Secrets rotation (EP-39-S13)

How to replace each secret the product reads, without taking the shop offline, and how to record that it was done. Secrets live only in environment configuration: `.env` (git-ignored) on a developer machine, and the hosting provider's secret store in staging and production (D1a). They are never committed, logged or written to the audit log.

Who may rotate: the operator (the developer who runs the deployment). The owner is told the day it happens. Nobody else gets the values.

## The general method

The api reads its configuration once, at start-up (`packages/api/src/config.ts`). So every rotation has the same shape:

1. Create the new value at its source (the provider console, `openssl rand -hex 32`, or the database), while the old value still works.
2. Put the new value in the environment's secret store (or `.env` locally).
3. Restart the api instances one at a time (a rolling restart), so one instance is always serving. Locally: stop and start `npm run dev`.
4. Check the instance works with the new value (the check is named per secret below).
5. Retire the old value at its source.
6. Record the rotation: `npm run secret:record -- --secret <NAME> --date <YYYY-MM-DD> [--environment staging] [--rotated-by <name>]`. This appends one row (name, day, environment, who) to [secret-rotations.md](secret-rotations.md). It never takes the value: a `--value` argument is refused.

Staging and production steps in the provider's console or key service are marked **D1a, FU-104**: they are written once the cloud provider is chosen, and the staging checks of S13 AC2 and AC3 run then.

## Per secret

| Secret | Where it is stored | How to set the new value | How to retire the old one | Check after the restart |
| --- | --- | --- | --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | Env / secret store. Issued in the WhatsApp Business provider's console. | Create a second access token for the same system user in the provider's console (D1a, FU-104), set it, rolling restart. | Revoke the old token in the console after every instance runs on the new one. | A test message from staging is delivered. Until EP-12 sends messages, nothing reads it. |
| `GMAIL_APP_PASSWORD` | Env / secret store. Created under Google account > Security > App passwords for `GMAIL_USER`. | Create a new app password, set it, rolling restart. | Delete the old app password in the Google account. | A password-reset email for a test user arrives. |
| `GMAIL_INTAKE_CLIENT_SECRET` | Env / secret store (SSM, then `/opt/goldsmith/api.env`). The OAuth client's secret in the Google Cloud console, used by Gmail lead intake. | In the console, add a new secret to the OAuth client, set the new value, rolling restart. | Delete the old secret from the OAuth client in the console. | The next `gmail-lead-poll` run in `job_runs` is ok (no `invalid_client`). |
| `GMAIL_INTAKE_REFRESH_TOKEN` | Env / secret store (SSM, then `/opt/goldsmith/api.env`). Issued when the mailbox account authorises the OAuth client for `gmail.readonly`. | Authorise the mailbox account again (see [leads.md](leads.md#gmail-lead-intake), one-time set-up), set the new refresh token, rolling restart one instance at a time. Needed too when Google revokes or expires the token (`invalid_grant`). | Revoke the old grant under the Google account's security page, Third-party access. | The next `gmail-lead-poll` run is ok and `npm run alerts:list` shows no `job_failed` for it. |
| `EMAIL_IMAP_PASSWORD` | Env / secret store. The order inbox's app password. | As for `GMAIL_APP_PASSWORD`, for `EMAIL_IMAP_USER`. | Delete the old app password. | The inbox reader connects (once it is built). |
| `GEMINI_API_KEY` | Env / secret store. Google AI Studio or the cloud console. | Create a second key, set it, rolling restart. | Delete the old key. | One extraction request succeeds (once it is built). |
| `STORAGE_ACCESS_KEY_ID` and `STORAGE_SECRET_ACCESS_KEY` | Env / secret store. The object storage provider's access keys (local: `docker/seaweedfs/s3.json`, local-only). | Create a second key pair with the same bucket rights (D1a, FU-104), set both, rolling restart. | Deactivate, then delete, the old key pair. | A photo uploads and its signed link opens. |
| `DATABASE_URL` and `APP_DATABASE_URL` | Env / secret store. The password of the login role in each URL (`DATABASE_URL`: the migration owner; `APP_DATABASE_URL`: `goldsmith_app`). | Prefer a second login role with the same grants (`create role goldsmith_app_2 login password '…' in role goldsmith_app`), set the URL to it, rolling restart. A plain `alter role … password` also works: connections already open stay up, and only new connections need the new password, so set the env value and restart straight after. Managed databases: the provider's console (D1a, FU-104). | Drop the old login role (or the old password is already gone). | `GET /health` answers ok, and staff save a tag. |
| `SESSION_SECRET` | Env / secret store. `openssl rand -hex 32`. | Set the new value, rolling restart. | Nothing to retire: the old value is no longer read. | Staff stay signed in; a file link opens. |
| `BACKUP_ENCRYPTION_KEY` | Env / secret store, plus a copy in the operator's vault (backups cannot be read without it). | Set the new key; the next `backup:db` uses it. | Keep the old key in the vault until every backup made with it has passed `BACKUP_RETENTION_DAYS` and been pruned; a restore of an older backup needs it. | `npm run backup:db` and `npm run backup:check` succeed. |

### What `SESSION_SECRET` does, and why rotating it signs nobody out

Sessions are random tokens, stored only as their sha256 (`sessions.token_hash`). They do not depend on `SESSION_SECRET`, so a rotation signs nobody out mid-sale. The secret keys three things, and a rotation resets each of them:

- The HMAC of phones and client addresses in the sign-in, reset and general rate-limit counters (`rate_limit_counters`) and in the lockout rows of phones with no user. Those counts start again from zero. A user's own lockout row (by user id) is kept.
- The key that signs file links (`files/file-links.ts`). Links signed with the old key stop opening; they expire within `FILE_LINK_TTL_SECONDS` anyway (default 15 minutes), and the web app asks for new links when it next shows a file.

## After a rotation

- Record it with `npm run secret:record` (above) and commit `docs/setup/secret-rotations.md`.
- The repository secret scan (EP-01-S10) runs on every pull request; no old or new value may appear in code (S13 AC5).
