# On approval (EP-46)
Epic: [docs/epics/EP-46-on-approval.md](../epics/EP-46-on-approval.md). Stories: [docs/stories/EP-46-stories.md](../stories/EP-46-stories.md). Open questions: OQ-EP46-01 to OQ-EP46-10 in [OPEN-QUESTIONS.md](../OPEN-QUESTIONS.md). Follow-ups: FU-EP46-01 to FU-EP46-06.
Staff send in-stock pieces to an existing customer on a memo (`APR-YYYY-NNN`). The pieces are blocked while out. Each piece comes back (weighed against the tag) or is sold through `stockOut`. There is no gold limit and no money on the memo.
## States
- Piece state `on_approval`, between `in_stock` and `billed`. Transitions: `in_stock -> on_approval`, `on_approval -> in_stock | billed`. Nothing else.
- Memo status: `open` or `closed`. Closed when no line is `out` or `held` (`closeIfSettled`).
- Line status: `out`, `held` (came back at a different weight, piece stays on approval), `returned`, `sold`.
- Shown state (`approvalState`): out, 'Out · due today' on the due date, overdue after it, closed. Dates are shop dates (`YYYY-MM-DD`).
## Tables (migration `20261214T1000_on_approval.sql`)
- `approvals`: code, customer, optional lead, `due_date`, note, status, `created_by`, `closed_at`, `overdue_notified_at`, version.
- `approval_pieces`: one line per piece, weights at send-out, hold fields (`held_*`), `reminded_at`, return fields, decision fields, `stock_out_id`, `sold_at`. A partial unique index on `(shop_id, piece_id)` where status is `out` or `held` allows a piece on one open memo only.
- Check constraints on piece status, transitions, audit kinds and entity types are widened.
## Operations
All staff and owner (`shopFloor`) except the decision, which is owner only. A karigar is refused.
- `createApproval` `{ customerId, leadId?, dueDate, note?, tagNos[] }`: in-stock pieces only, existing customer, any valid date.
- `listApprovals` `{ status: open|closed|all, leadId?, customerId?, cursor?, pageSize? }`: ordered by due date then code.
- `readApproval` `{ approvalId }`: memo, shop name, address and GSTIN (from the `shops` row), lines and totals. Feeds the print page.
- `returnApprovalPiece` `{ approvalId, tagNo, grossG, scaleId }` returns `returned` or `held`.
- `ownerDecideApprovalReturn` `{ approvalId, tagNo, decision: accept|reject, note }`. Accept: piece back in stock, line `returned`. Reject: line back to `out`; staff weigh again.
- `stockOut` takes `approvalId`: the customer is the memo's, every tag must be an `out` line, the lines become `sold`, the memo closes when settled. `approvalId` with `leadId` is refused. An on-approval piece without `approvalId` is refused.
## Return weighing
`compareReturnWeight`: the gap is the absolute difference between the weighed and tag gross. It matches when the gap is within half the readability of the return scale plus half that of the scale the piece was tagged on (the same ceiling rule as the parcel gate, `docs/setup/scales.md`). A gap of zero always matches.
## Jobs
`approval-return-reminder` (delayed, 60 minutes after a hold) and `approval-overdue` (daily 09:05 Asia/Kolkata). See `docs/setup/jobs.md`.
## Notifications
Three templates, app only (no WhatsApp reference): `approval_return_mismatch`, `approval_return_reminder`, `approval_overdue`. The owner is the only recipient. Customers are not notified.
## Decisions and badges
One red card per held memo and one red overdue card. Rail badge counts: `approvalReturns` (held memos) and `overdueApprovals`.
## Print
Page `approval-print`, A4 or A5, browser print. Shop name, address and GSTIN from the shop row; no shop phone line (none stored). HUID prints under the item name when the piece has one.
## Screens
`on-approval`, `approval-new`, `approval-memo`, `approval-print`; stock-out opens with `approvalId`; the lead drawer and convert screen show the memos of the lead.
## Audit kinds
`approval_created`, `approval_piece_returned`, `approval_return_mismatch`, `approval_return_decided`, `approval_piece_sold`, `approval_closed`, `approval_return_reminded`, `approval_overdue`. Entity type `approval`, group 'On approval'.
## Live
`approval.moved` (entity piece, staff and owner).
## Permissions
Owner and staff for all operations except `ownerDecideApprovalReturn` (owner only). Karigar: none.
