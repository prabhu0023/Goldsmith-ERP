# Edit proposals (EP-25)

Staff propose a change to one field of an in-stock piece with a reason. The owner reads it, gets a 6-digit token on his own WhatsApp, and applies it with the token, or refuses it. Nobody writes the field directly. A sale or scrap voids an open proposal in the same transaction.

Code: `packages/shared/src/domain/edits.ts` (fields, sentences, value rules), `packages/shared/src/contract/edits-contract.ts` (operations), `packages/api/src/edits/` (handlers, tokens, rate limit, sender), migration `packages/api/migrations/20261202T2151_ep25_edit_proposals.sql` (`piece_edits` columns, `edit_tokens`), web `packages/web/src/components/stock/EditPropose.tsx`, `EditApply.tsx`, `PieceDrawer.tsx`, `edit-queries.ts`.

## Operations

| Operation | Kind | Who | Input → answer | Audit kind |
| --- | --- | --- | --- | --- |
| `proposeEdit` | create | staff, owner | `{ tagNo, field, to, reason }` → `{ ok, id }` (the ED code) | `edit_proposed` |
| `listEditProposals` | list | owner ("Only the owner can see the edits waiting for him.") | `{ cursor?, pageSize? }` → open proposals, oldest first | none |
| `readEditProposal` | read | owner, or the proposer (anyone else `not_found`) | `{ editId }` → `{ ok, edit }` | none |
| `listPieceEditHistory` | list | staff, owner | `{ tagNo, cursor?, pageSize? }` → applied, refused and void proposals, newest decision first, plus `open: { editId, field, proposedBy, status } \| null` | none |
| `ownerAgreeEdit` | command | owner ("Only the owner can approve a tag edit.") | `{ editId, version? }` → `{ ok, sent, message, expiresAt }` | `edit_token_sent` |
| `applyEdit` | command | owner | `{ editId, version?, token? }` ("480 913" or "480913") → `{ ok }` | `edit_applied` |
| `refuseEdit` | command | owner ("Only the owner can refuse an edit.") | `{ editId, version?, reason? }` → `{ ok }` | `edit_refused` |

`field` is one of `grossG`, `stoneG`, `stoneCount`, `purity` (a purity list code such as `PUR-002`), `huid`, `name`. An item carries `editId, version, status, tagNo, pieceName, pieceStatus, field, from, to` (display strings: grams to four decimals, a count, a purity label, text), `deltaG`, `netBeforeG`, `netAfterG` (weights only, worked out on integer units), `proposedBy, reason, proposedAt, decidedBy, decidedAt, voidReason, refuseReason` and `token: { issuedAt, expiresAt, sent } | null`. The token digits are never returned, stored or logged.

`voidOpenEdits(tx, ctx, { pieceId, tagNo, reason, actor })` is internal. `updatePieceState` calls it whenever a piece moves to `billed` (reason `sold`) or `scrapped`, so the EP-26 sale, the EP-27 scrap, the fixture `sellPiece` and the dev stock route all void in the same transaction. Each voided row burns its open token (`voided`) and writes one `edit_voided` entry.

## Sentences

All in `EDIT_MESSAGES`: "Say why. The owner will read this." (reason under 3 characters after trimming), "That is already the {words}.", "{tag} is not in stock, so it cannot be edited.", "An edit is already waiting for the owner on {tag}.", "Stones cannot weigh more than the piece.", "Stone count must be a whole number.", "Type the new weight in grams, up to four decimals.", "Type the new value.", "This proposal has already been decided.", "Ask for a token first.", "That token has expired. Ask for a new one.", "That token is not right. Check the code on your WhatsApp.", "Too many wrong tokens. Ask for a new one.", "Too many codes sent. Wait a few minutes and try again.", "The code could not be sent. Try again.", "Only the owner can approve a tag edit.". A stopped piece gets EP-24-S2's "This piece is stopped. Only the owner can start it again."; applying on a billed piece gets "{tag} is billed. Its weights are locked." (EP-22 `PIECE_MESSAGES`; the story texts now say "locked", and "locked" or "frozen" is for the owner, FU-EP22-02).

## Decisions

- **Token rule (G18)**: `requireEditToken` is read with `readShopSettings` inside the apply transaction. On: apply needs a valid token, from `token_sent` only. Off: apply works from `proposed` or `token_sent` without a token; the entry has no token reference and its summary says "No token (rule off)". The web shows the rule from `readSettings`; the server decides.
- **A4**: a piece stays sellable while a proposal is open; the sale voids it.
- **One open proposal per piece** (section 17 interim rule): a second one is refused with "An edit is already waiting for the owner on {tag}." under the piece row lock. "Edit tag" in the drawer is disabled while one is open.
- **Withdraw** is not built. **Refusal reason** is optional, trimmed, stored in `refuse_reason`.
- **Stopped piece (EP-24-S2)**: propose and apply call EP-24's guard `assertPieceNotStopped` (`packages/api/src/parcels/tag-write.ts`) under the piece row lock, before any token work, so a stopped piece never uses up a token. The interim seam (FU-EP25-01) is gone since the EP-24 merge.
- **Token**: `crypto.randomInt` padded to 6 digits, valid 10 minutes. Stored as HMAC-SHA256 keyed by `SESSION_SECRET` over `<token id>:<digits>`, compared with `timingSafeEqual`. The token reference in audit entries and in the WhatsApp message is the `edit_tokens.id` uuid. Agree and apply hold the digits with `holdSecrets` (FU-103). A new token burns the previous one (`reissued`).
- **Wrong attempts** are counted on the token row by one autocommit statement, so the count survives the refused request. The 3rd wrong code burns the token (`too_many_attempts`).

## Rate limits and environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `EDIT_TOKEN_MAX_ATTEMPTS` | 3 | wrong codes per token before it is burnt (A) |
| `EDIT_TOKEN_PER_PROPOSAL` | 3 | token requests per proposal per window (R) |
| `EDIT_TOKEN_PER_OWNER` | 10 | token requests per owner per window, across proposals (O) |
| `EDIT_TOKEN_WINDOW_MINUTES` | 15 | the window of R and O, the same as sign-in |

R and O count in the shared `rate_limit_counters` table (`countHits`) with buckets `edit_token:proposal:<edit uuid>` and `edit_token:owner:<user uuid>`. A refusal says "Too many codes sent. Wait a few minutes and try again." before any token is made or sent. The values are the owner's answer; EP-39 tunes them once staging exists (FU-EP25-02).

## Delivery

`EditTokenSender` (`packages/api/src/edits/edit-token-sender.ts`) is picked from the WhatsApp mode in `src/index.ts`:

- `whatsapp`: `sendTemplateMessage` with template `edit_token` to the signed-in owner's own user record, the digits as a secret parameter `{ secret, reference: tokenId }`, idempotency key `edit_token:<tokenId>`, source `edit_token`.
- `stub` (local and tests): records the send in memory and logs the edit code and a masked phone only.
- disabled (no WhatsApp): every send fails.

A failed or refused send still commits: the proposal stays `token_sent`, the new token is marked used (`send_failed`) so it can never apply, the entry is written, and the answer is `{ sent: false, message: 'The code could not be sent. Try again.' }`. `edit-apply` shows that sentence.

## Web

- `edit-propose` (param `pieceId` = tag): the piece from `readPiece`, the open proposal from `listPieceEditHistory`, the field list (purity through `PurityPicker`), From and To, "taking off 40 mg" and the pure-gold line from integer units, the "You cannot change the weight yourself" panel, and `proposeEdit`.
- `edit-apply` without `editId`: the owner's queue from `listEditProposals`, the notice line and the "STAFF WANTS A CODE" cards with "Send the code" and "Refuse". With `editId`: the "RAJESH ASKS" panel from `readEditProposal`, "Yes, send me a token" / "Send a new token", the six boxes (`OtpPanel` with no bubble: the browser never has the digits), "Apply the change" and "Refuse".
- Piece drawer: "Edit tag" for an in-stock piece when the person may propose, disabled with "An edit is already waiting for the owner"; "Editing a tag needs the owner's WhatsApp code."; "Waiting for the owner" for the open proposal; the Edit history section from `listPieceEditHistory` ("Gross 48.6500 → 48.6100 g · Rajesh Verma · Applied by Sanjay Seth", "The owner refused this edit", "Void · piece sold").
- Live: `edit.proposed`, `edit.applied`, `piece.billed` and `piece.scrapped` refetch `listEditProposals`, `readEditProposal` and `listPieceEditHistory` (`packages/web/src/query/event-query-map.ts`).

## Acceptance map

Api tests are under `packages/api/test/edits/` unless named otherwise; web tests under `packages/web/src/`.

| Story | Where it is met | Test |
| --- | --- | --- |
| S1 storage and states | migration `20261202T2151_ep25_edit_proposals.sql` | `edit-schema.test.ts`; seed rows in `packages/api/test/db/seed.test.ts`; S1 AC4 in `refuse-edit.test.ts` |
| S2 propose | `propose-edit.ts`, `EditPropose.tsx`, `PieceDrawer.tsx` | `propose-edit.test.ts` (AC1 to AC5 server); `components/stock/edit-screens.test.tsx` (AC1 "taking off 40 mg", AC4, AC5 panel line and disabled "Edit tag"). Stopped piece through the EP-24-S2 guard |
| S3 value checks | `parseEditValue`, `checkEditAgainstPiece`, `validateEditValue` | `propose-edit.test.ts` (S3 AC1 to AC5); `packages/shared/test/edits.test.ts` |
| S4 owner reads | `list-edit-proposals.ts`, `read-edit-proposal.ts`, `EditApply.tsx` | `edit-reads.test.ts` (AC1, AC3 to AC5); `edit-screens.test.tsx` (AC1 to AC3, AC5). The card on `decisions` waits for EP-32 (FU-EP25-03) |
| S5 agree and token | `owner-agree-edit.ts`, `edit-token-sender.ts` | `owner-agree-edit.test.ts` (AC1 to AC5); `edit-screens.test.tsx` (AC1, AC5) |
| S6 token stored hashed, 10 minutes | `edit-tokens.ts`, `jobs/handlers/edit-token-expiry.ts` | `owner-agree-edit.test.ts` (AC1, AC3); `edit-audit.test.ts` (AC2); `token-checks.test.ts` and `packages/api/test/jobs/edit-token-expiry.test.ts` (AC4) |
| S7 apply | `apply-edit.ts` | `apply-edit.test.ts` (AC1 to AC5, rule off, apply against a sale); `edit-screens.test.tsx` (apply flow, rule on and off). Stopped piece through the EP-24-S2 guard |
| S8 wrong, expired, reused token | `checkEnteredToken` | `token-checks.test.ts` (AC1 to AC5, two applies at once) |
| S9 rate limits | `edit-token-rate-limit.ts`, attempts on the token row | `token-checks.test.ts` (AC1); `token-rate-limit.test.ts` (AC2 to AC4); `packages/api/test/config.test.ts` |
| S10 refuse | `refuse-edit.ts` | `refuse-edit.test.ts` (AC1 to AC4); `edit-screens.test.tsx` (AC1 drawer line) |
| S11 void on sale or scrap | `void-open-edits.ts` from `updatePieceState` | `void-open-edits.test.ts` (AC1 to AC5); `packages/api/test/stock/double-sell.test.ts` (A4); through `ownerScrap`: `packages/api/test/scrap/owner-scrap.test.ts` (EP-27-S8) |
| S12 live on stock screens | `edit.applied` and the event map | `edit-screens.test.tsx` (AC1 to AC3 via `queriesForEvent` and the refetch); `query/event-query-map.test.ts`; `live-edits.test.ts` (AC1, AC4, AC5 server side: two signed-in browsers, the karigar left out, catch-up after a cut) |
| S13 edit history | `list-piece-edit-history.ts`, `PieceDrawer.tsx` | `edit-history.test.ts` (AC1 to AC5); `edit-screens.test.tsx` (AC1 to AC3, AC5) |
| S14 audit without the token | `writeEditAudit`, `holdSecrets` | `edit-audit.test.ts` (AC1 to AC5); `packages/api/test/audit/every-operation-audits.test.ts` |
