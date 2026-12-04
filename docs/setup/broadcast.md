# Broadcast and catalogue share (EP-34)
Staff and the owner send an approved WhatsApp message to opted-in customers (everyone or one of the four stored groups), with in-stock pieces attached as a link; schedule it; see delivered, opened and replied; build a showcase of pieces and send it to one person or an audience; and copy a public link to a showcase. A reply becomes a lead (EP-29). Epic: [EP-34](../epics/EP-34-broadcast-and-catalogue-share.md). Stories and their status: [EP-34-stories.md](../stories/EP-34-stories.md).
Code:
- Shared rules: `packages/shared/src/domain/broadcast-rules.ts` (statuses, audiences, `SHOWCASE_LINK_DAYS`, the sentences in `BROADCAST_MESSAGES`, `checkBroadcastText`, `fillBroadcastName`, `shopLocalToUtc`).
- Operations: `packages/shared/src/contract/broadcast-contract.ts` (also `publicShowcaseResult`, the schema of the public read, which is not an operation).
- Server: `packages/api/src/broadcast/`: `audience.ts` (`resolveAudience`), `broadcast-store.ts`, `broadcast-draft.ts`, `start-broadcast.ts` (the one start path), `send-broadcast.ts`, `schedule-broadcast.ts`, `broadcast-send-job.ts`, `broadcast-schedule-job.ts`, `broadcast-receipts.ts`, `read-broadcast-status.ts`, `drop-sold-pieces.ts`, `create-broadcast-from-ageing.ts`, `showcase-draft.ts`, `send-showcase.ts`, `showcase-send-job.ts`, `showcase-store.ts`, `showcase-link-token.ts`, `showcase-link.ts` (create and revoke the public link), `public-showcase-router.ts` (the page's read), `index.ts`.
- Migrations: `packages/api/migrations/20261203T1635_ep34_broadcasts_showcases.sql` (tables, seeded templates, audit kinds), `20261203T1655_ep34_broadcast_draft_no_audience.sql` (a draft from the ageing alert has no audience yet).
- Web: `packages/web/src/components/marketing/Broadcast.tsx`, `broadcast-queries.ts`, `AudienceChips.tsx` (route `broadcast`), `CatalogueShare.tsx`, `catalogue-queries.ts` (route `catalogue`, the drawer's "Share"), `packages/web/src/showcase/PublicShowcase.tsx` and `public-showcase-api.ts` (the public page at `/showcase`).
No test calls Meta. The tests use `FakeWhatsAppProvider` (`packages/api/test/whatsapp/fake-provider.ts`); the helpers are in `packages/api/test/broadcast/broadcast-test-helpers.ts`. No price, rupee or currency appears anywhere: the value columns stay unused sockets.
## Answers and readings
Decisions the owner made:
| Question | Answer | Where it shows |
| --- | --- | --- |
| G9 public link | It exists, lasts a fixed 14 days, and staff or the owner can revoke it. The page shows photo, name, purity, style and pure gold. Never a price, tag number, HUID, maker, supplier, date, customer or staff data. | `SHOWCASE_LINK_DAYS = 14` (a constant, not a setting); `createShowcaseLink`, `revokeShowcaseLink`; `POST /api/showcase/read` |
| G17 | Scheduling is built; delivered, opened and replied are counted per recipient. | `scheduleBroadcast`, `readBroadcastStatus` |
| D8 edited text | Option A: the text is fixed per approved template and `{name}` is the only variable. The message box is read-only. "Blank" is listed and cannot be sent. | S4 and S6 are Partial (FU-EP34-01) |
| D8 pieces | The message carries a link to the public showcase; no photos inside WhatsApp. | S7 and S13 are Partial (FU-EP34-03) |
| Festive text | Option b: "Namaste {name}, our Deepavali bridal collection is now in the showroom. A few antique Kundan pieces this year. Come and see them whenever you are free." | Seeded in `broadcast_templates`; waiting for approval (FU-EP34-10) |
| Quiet hours | 21:00 to 09:00 Asia/Kolkata (EP-11). A send from 21:00 is refused with "WhatsApp quiet hours run from 21:00 to 09:00, so no broadcast was sent."; before 09:00 the jobs are due at 09:00 (`whatsappSendAt`). | `startBroadcast`, `sendShowcase` |
| Who may send | Staff and owner (`shopFloor`). Not asked; built as the stories read. | `OPERATION_RULES` (FU-EP34-06) |
Readings where the stories leave a gap:
1. **Template with pieces.** Each picker template (`festive`, `new`) has two Meta templates: `broadcast_<id>` (body = the text, `{{1}}` = first name) and `broadcast_<id>_pieces` (the text, a line break, "See the pieces: {{2}}"). A draft with pieces attached sends the `_pieces` variant. A fifth seeded row `showcase` (not in the picker) holds the catalogue message "Namaste {name}, here are a few pieces we thought you would like to see. Come and see them at the showroom." and sends `broadcast_showcase_pieces`. The owner registers all five with `createWhatsAppTemplate`; each `_pieces` template is registered with `secretVariables: [2]` because the link is a secret parameter, so a stored message holds only `{ ref: <SC code> }` (FU-EP34-02). Approval on screen comes from `whatsapp_templates.status`; a name with no row is `not_registered`.
2. **Link token.** The link is `${APP_URL}/showcase#t=<token>`. The token is `base64url(HMAC-SHA256(key, showcase uuid + ":" + link_seq))`, 256 bits, where the key is `HMAC(SESSION_SECRET, "goldsmith-showcase-links")`. It is never stored: `showcases.public_link_token_hash` holds its SHA-256, so a send job rebuilds the link per message without a raw token in a column, a job payload or an audit entry. Each new link adds one to `link_seq`, so a revoked or expired showcase gets a new link and the old one stays dead. **Changing `SESSION_SECRET` ends every link** (FU-EP34-08).
3. **A broadcast with pieces creates a showcase** in the send transaction (pieces copied, audience group, expiry `now + 14 days`); `broadcasts.showcase_id` points to it. A broadcast with no pieces has no showcase and uses the plain template.
4. **`sendBroadcast` is a create** (`Idempotency-Key`, answers `{ ok, id }` with the `BC-<year>-NNNN` code). The provider key `broadcast:<BC code>:<CU code>` also stops a double send.
5. **Send job.** One `broadcast-send` job per batch of 50 recipients. `consentAtSend` runs again per row: a customer who opted out becomes `skipped` with reason "opted out". A refusal marks the row `skipped` or `failed` and the batch goes on. A provider failure marks the row `failed`; after the batch the job throws so EP-10 retries the `queued` and `failed` rows. When every row is final the broadcast is `sent`.
6. **A scheduled time inside quiet hours** is held to 09:00 by `whatsappSendAt`; no new error.
7. **The public read is a no-session router**, not an operation, because the operation router needs a session. The token is in the JSON body, so no URL or log line holds it. Photos are `signLink` URLs (`display` size, `FILE_LINK_TTL_SECONDS`). The same answer comes for unknown, malformed, expired and revoked tokens.
8. **Reply linking.** `leads.showcase_id` is added; `broadcastReplyOf` also handles outbound `source_kind = 'catalogue'` (source id = showcase code).
9. **Create a link twice.** While a link is open, "Copy a link" answers the same address and expiry again (the token is rebuilt from `link_seq`; nothing changes and nothing is audited), so a second press never ends a link already shared. An expired or revoked link gets a new one. Sending a showcase (`sendShowcase`, or a broadcast with pieces) issues a new link, which replaces one copied earlier (FU-EP34-11).
10. **`createShowcaseLink` is a command, not a create.** A create replay would answer only `{ ok, id }` and lose the address. It takes the showcase's version (a stale one is 409); each new link moves the version on, so the screen reads the showcase again.
## Operations
All are staff and owner (`shopFloor`); a karigar is refused ("A karigar can only work on their own jobs.").
| Operation | Kind | Audit kinds | Notes |
| --- | --- | --- | --- |
| `countAudience` | read | none | Per audience: opted-in reachable and skipped (not opted in). Numbers only. |
| `listBroadcastTemplates` | read | none | The fixed texts with `{name}`, approval and "Waiting for WhatsApp approval". |
| `listShareablePieces` | list | none | In-stock pieces with filters (name, style, collection, tag, weight range). |
| `createBroadcastDraft`, `updateBroadcastDraft`, `readBroadcastDraft` | command, command, read | none (draft edits are not audited) | An older version is 409. A sold piece is shown by its state now. |
| `readBroadcastPreview` | read | none | The message for one real recipient with `{name}` filled in. |
| `sendBroadcast` | create | `broadcast_sent` | Checks in order before any write: audience, message, approved template, every piece in stock ("TAG-8841 is not in stock, so it cannot be shown."), at least one opted-in customer ("Nobody opted-in is in that audience."). |
| `scheduleBroadcast`, `cancelScheduledBroadcast` | command | `broadcast_scheduled` | `sendAt` is shop-local `YYYY-MM-DDTHH:mm`; "Pick a time in the future." |
| `readLatestBroadcast` | read | none | The code of the shop's newest broadcast that is not a draft (scheduled, sending, sent or failed), or `id: null`. The Broadcast screen opens on it, so a scheduled one shows its Asia/Kolkata time (`scheduledFor` on `readBroadcastDraft`) and Cancel, and a sent one shows its counts and replies. "Start another broadcast" opens a new draft. An unsent draft is not restored. |
| `readBroadcastStatus` | read | none | Sent, delivered, opened, replied, failed (with reasons) and the replies. |
| `createBroadcastFromAgeingAlert` | command | none | Owner only ("Only the owner can start a broadcast from the ageing alert."); a draft of the aged pieces with no audience. |
| `createShowcaseDraft`, `updateShowcaseDraft`, `readShowcaseDraft` | command, command, read | none | In-stock pieces only; the pure-gold total is an integer sum; the read also answers `linkExpiresAt` and `linkRevokedAt` (never the address). |
| `sendShowcase` | create | `showcase_sent`, `broadcast_sent` | To one opted-in customer, or to an audience through `startBroadcast`. |
| `listOptedInCustomers` | list | none | Name and group only; no phone. |
| `createShowcaseLink` | command | `showcase_link_created` | `{ showcaseId, version }` → `{ ok, id, url, expiresAt }`; `url` is in this answer only. "None of these pieces are in stock now." when no piece is in stock. |
| `revokeShowcaseLink` | command | `showcase_link_revoked` | `{ showcaseId }` → `{ ok }`. "This showcase has no link to revoke." / "This link was already revoked." |
The two link audit entries name the showcase code and the link sequence as the token reference (`SC-2026-0001#1`), with the piece tags and the expiry (create) or `revokedAt` (revoke). `holdSecrets` holds the token and address before the audit write, so an entry that carried one would be refused. An entry has no phone, message text or token.
## Jobs
`broadcast-send` (one per batch of 50), `broadcast-schedule` (at the scheduled time) and `showcase-send` (a showcase sent to one person). Details and run keys: [jobs.md](jobs.md).
## The public showcase page
- `POST /api/showcase/read` with `{ "token": "<token>" }`, mounted in `app.ts` after the WhatsApp webhook. It has no session. Order: the rate-limit hook (operation `readPublicShowcase`, no user, counted per client address; a refusal is 429 with `Retry-After`), then the SHA-256 of the token is looked up for the installation shop and the stored hash is compared in constant time.
- An unknown, malformed (not a string, empty, too long), expired (`link_expires_at <= now`) or revoked token all answer the same `404 { ok: false, code: 'not_found', message: 'This showcase is no longer available.' }`, with nothing to say whether the token ever existed.
- Otherwise `{ ok: true, pieces: [{ name, purity, style, pureGoldG, photoUrl }] }` for the pieces that are `in_stock` at read time, in showcase order. A sold or scrapped piece is gone on the next read. `pureGoldG` is a four-decimal string from integers. `photoUrl` is a signed, expiring `display` address, or null with no photo or no file storage. The answer has no id, tag number, HUID, maker, supplier, date, customer, staff, price or value field. `Cache-Control: no-store`.
- The page is `/showcase#t=<token>`: `App.tsx` shows `PublicShowcase` before the sign-in gate, so it never calls Read Current Session and never starts the live stream or the client reports. It reads the token once from `window.location.hash` and `history.replaceState` drops the hash. It shows the shop name, one card per piece, the sentence above for a dead link, and "Try again" after a network failure. The web server must answer `/showcase` with the app (the Vite dev server does; a production static host needs the same fallback as `/activate`).
- The request log holds the path only: the token is in the body, never in the URL.
## Acceptance criteria map
| Story | Where | Tests |
| --- | --- | --- |
| S1 store broadcasts, recipients, showcases | tables, seeds, audit kinds | `packages/api/test/db/broadcast-schema.test.ts`, `broadcasts-settings.test.ts` |
| S2 resolve an audience | `resolveAudience`, `countAudience` | `test/broadcast/audience.test.ts` |
| S3 audience chips | `AudienceChips` | `packages/web/src/components/marketing/broadcast.test.tsx` |
| S4 templates and `{name}` (Partial: FU-EP34-01) | `listBroadcastTemplates` | `test/broadcast/templates.test.ts`, `broadcast.test.tsx` |
| S5 attach in-stock pieces | `listShareablePieces`, drafts | `test/broadcast/drafts.test.ts`, `broadcast.test.tsx` |
| S6 preview (Partial: FU-EP34-01) | `readBroadcastPreview` | `test/broadcast/preview.test.ts`, `broadcast.test.tsx` |
| S7 send (Partial: FU-EP34-03) | `sendBroadcast`, `broadcast-send` | `test/broadcast/send-broadcast.test.ts` |
| S8 drop sold pieces from drafts | `drop-sold-pieces.ts` | `test/broadcast/drop-sold-pieces.test.ts`, `broadcast.test.tsx` |
| S9 a reply becomes a lead | `broadcastReplyOf` | `packages/api/test/leads/intake-broadcast-reply.test.ts` |
| S10 schedule | `scheduleBroadcast`, `broadcast-schedule` | `test/broadcast/schedule-broadcast.test.ts` |
| S11 delivered, opened, replied (Partial: FU-EP34-07) | `readBroadcastStatus`, receipts | `test/broadcast/broadcast-status.test.ts` |
| S12 build a showcase | showcase draft operations, `CatalogueShare` | `test/broadcast/showcase.test.ts`, `catalogue.test.tsx` |
| S13 send a showcase (Partial: FU-EP34-03) | `sendShowcase`, `showcase-send` | `test/broadcast/showcase.test.ts`, `catalogue.test.tsx` |
| S14a create and revoke a link (Partial: FU-EP34-09) | `showcase-link.ts`; AC1 and AC2 no token stored, AC3 revoke, AC4 nothing in stock, AC5 rate limit | `test/broadcast/showcase-link.test.ts`, `test/broadcast/showcase-link-token.test.ts`, `test/security/showcase-rate-limit.test.ts`, `catalogue.test.tsx` "copy and revoke a public link" |
| S14b the public page (Partial: FU-EP34-09) | `public-showcase-router.ts`, `PublicShowcase`; AC1 fields, AC2 sold piece vanishes (epic AC5), AC3 expired and revoked, AC4 altered token, AC5 server part under 2 s for 36 pieces | `test/broadcast/public-showcase.test.ts`, `test/security/showcase-rate-limit.test.ts`, `packages/web/src/showcase/public-showcase.test.tsx` |
| S15 owner pushes aged pieces | `createBroadcastFromAgeingAlert` | `test/broadcast/ageing-broadcast.test.ts`, `broadcast.test.tsx` |
Every operation is also in `test/manifest/operation-coverage.test.ts`, the role matrix, the shop-scoping test and (those that write) `test/audit/every-operation-audits.test.ts`.
## Follow-ups
Listed in [followups.md](../followups.md): FU-EP34-01 to FU-EP34-11 (edited text, templates to register, photos in WhatsApp, frequency limit, extra groups and filters, who may send, "opened" understates, `SESSION_SECRET` rotation, the EP-39-S14 sign-off and pen test, the festive wording, a new link replacing a copied one). Closed here: FU-035, FU-EP32-02, and the broadcast part of FU-102, FU-105 and FU-108.
