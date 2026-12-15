# EP-46: On approval
## 1. Summary
Staff sometimes hand jewellery to a customer to look at, with a printed memo, before the customer decides. Each piece
then comes back to the store or is sold. This epic tracks that process. Staff pick pieces that are in stock, pick an
existing customer and a due date, and send them out on a memo with a code such as `APR-2026-001`. While a piece is
out it is blocked: it cannot be sold, edited, stopped, scrapped or linked to a lead. When a piece comes back, staff
weigh it and the system compares the weight with the tag. A match puts the piece back in stock. A different weight
holds the piece and asks the owner. A piece the customer keeps is sold through the existing stock-out screen, which
records the invoice. The memo closes when no piece is left out. The owner is told about a held return, once more an
hour later, and about an overdue memo. A memo can belong to a lead or stand alone.
It is numbered EP-46 so that no existing epic or story is renumbered. It belongs to Layer C (Core gold pipeline) and
builds on EP-22 (piece lifecycle), EP-26 (stock-out), EP-28 to EP-31 (leads), EP-14 (scales) and EP-11 (notifications).
## 2. Layer, milestone, status
- Layer: C · Core gold pipeline
- Milestone: None (added after M7 planning)
- Status: Partial. Built on the `feature-on-approval` branch; the follow-ups in section 17 and `docs/followups.md` remain.
## 3. Roles involved
- Staff: send pieces on approval, weigh returns, sell from a memo, print the memo.
- Owner: all of the staff actions, and decides on a piece that came back with a different weight. Receives the notices.
- Karigar: not involved. Every approval operation is refused for a karigar.
- System: blocks the pieces, compares the weights, sends the notices and runs the overdue job.
## 4. In scope
- A memo (`approvals`) with one line per piece (`approval_pieces`), for an existing customer, with a due date, an optional note and an optional lead.
- A seventh piece state, `on_approval`. A piece is on one open memo at most (database guarantee).
- Return weighing against the tag weight with a tolerance (BR-46-4); a match returns the piece, a gap holds it.
- Owner decision on a held line: accept into stock, or do not accept (the customer keeps it, staff weigh again).
- Sale of the pieces the customer keeps through `stockOut` with `approvalId`; the invoice is the existing stock invoice.
- Memo closes by itself when no line is out or held.
- Owner notices: a held return, one reminder after 60 minutes, and one overdue notice per memo; Decisions cards for both.
- Memo on the lead drawer and convert screen; "Send on approval" from a lead.
- A4 or A5 print page for the memo.
- Eight audit kinds and one live topic, `approval.moved`.
## 5. Out of scope
- No gold limit: the user said there is none.
- Prices and money on the memo (pricing is off in v1, EP-42).
- WhatsApp or other notices to the customer.
- Gold on approval in the custody summary and gold-locations reads (FU-EP46-01).
- A rail badge for approvals beyond the Decisions counts (FU-EP46-02).
- Editing shop phone and details (EP-45 owns shop details).
- A browser end-to-end test of the memo flow.
## 6. Current state in the prototype
Not in the prototype. Built in the production code only.
## 7. Functional requirements
- FR-46-1: Create a memo for an existing customer with a due date and pieces that are in stock.
- FR-46-2: Block every piece on a memo from other paths.
- FR-46-3: Print the memo with shop details, customer, due date, pieces and weights.
- FR-46-4: List and open memos, with state words and days left.
- FR-46-5: Return a piece with a weight and a scale; compare with the tag.
- FR-46-6: Owner accepts or does not accept a held return.
- FR-46-7: Sell pieces from a memo through stock-out.
- FR-46-8: Close the memo when settled.
- FR-46-9: Notify the owner of a held return, once more after one hour, and of an overdue memo.
- FR-46-10: Show the memo on the lead.
- FR-46-11: Audit every state change.
## 8. Business rules
- BR-46-1: Pieces in stock only; the customer must exist; any valid due date is accepted.
- BR-46-2: A memo and a lead are independent. A memo sale does not convert a lead.
- BR-46-3: A memo sale takes its customer from the memo; `approvalId` and `leadId` together are refused.
- BR-46-4: A return matches when the weight gap is within half the readability of the return scale plus half that of the scale the piece was tagged on. A gap of zero always matches.
- BR-46-5: A held piece stays `on_approval`; the memo line is `held`.
- BR-46-6: Only the owner decides on a held line, with a note of 3 or more characters.
- BR-46-7: Overdue means the shop date is after the due date and a line is out or held.
## 9. Data
Tables `approvals` and `approval_pieces`; piece state `on_approval`; three notification templates. Details in `docs/setup/on-approval.md`.
## 10. API surface
`createApproval`, `listApprovals`, `readApproval`, `returnApprovalPiece`, `ownerDecideApprovalReturn`; `stockOut` takes `approvalId`.
## 11. Live events
`approval.moved` (entity piece, staff and owner), emitted per piece the memo moves or holds.
## 12. Screens and UX references
`on-approval` (list), `approval-new`, `approval-memo`, `approval-print`; Decisions cards; lead drawer and convert sections. No mockups; follow the parcel screens.
## 13. Non-functional requirements
Weights are integer units in the database. Every state change and its audit entry share one transaction. Memo and line locks prevent two staff settling the same piece.
## 14. Dependencies
EP-11, EP-14, EP-22, EP-26, EP-28, EP-30, EP-31, EP-32.
## 15. Epic acceptance criteria
1. A memo sends in-stock pieces to an existing customer and blocks them.
2. A matching return puts the piece back in stock; a gap holds it and the owner is told.
3. A sold piece leaves through stock-out with the memo's customer and the memo closes when settled.
4. An overdue memo reaches the owner once and shows red on Decisions.
## 16. Risks
- Risk: staff weigh on a coarser scale than the tag scale, so honest returns are held. Mitigation: the tolerance uses both readabilities.
- Risk: the memo is out for a long time and nobody acts. Mitigation: overdue notice and a red card every day.
## 17. Open decisions and questions
See OQ-EP46-01 to OQ-EP46-10 in `docs/OPEN-QUESTIONS.md`. Follow-ups: FU-EP46-01 to FU-EP46-06.
## 18. Candidate stories
1. EP-46-S1: Staff can send pieces on approval to a customer
2. EP-46-S2: System can block a piece while it is on approval
3. EP-46-S3: Staff can print the approval memo
4. EP-46-S4: Staff can see all memos on the On approval screen
5. EP-46-S5: Staff can return a piece and the system checks its weight
6. EP-46-S6: Owner can decide on a piece that came back with a different weight
7. EP-46-S7: Staff can sell a piece from its memo
8. EP-46-S8: System can close a memo when every piece is settled
9. EP-46-S9: Owner is told when a memo is overdue
10. EP-46-S10: Staff can send a lead's pieces on approval and see the memo on the lead
11. EP-46-S11: System can audit every memo change
12. EP-46-S12: Customer is told on WhatsApp about the memo
13. EP-46-S13: Owner can see gold on approval in custody reads
