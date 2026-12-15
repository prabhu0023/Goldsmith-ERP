# EP-46: On approval · stories

Epic document: [EP-46 On approval](../epics/EP-46-on-approval.md)

Role note: stories where the server blocks, closes, notifies or audits on its own use "System". The rest use "Staff" (staff and owner) or "Owner".

---
## EP-46-S1: Staff can send pieces on approval to a customer

- **Story ID:** EP-46-S1
- **Status:** Done
- **Title:** Staff can send pieces on approval to a customer
- **As a:** Staff
- **I want:** pick in-stock pieces, an existing customer and a due date and send them on a memo
- **So that:** the pieces are tracked while the customer has them (FR-46-1, BR-46-1)
- **Acceptance criteria (Given / When / Then):**
  1. Given three in-stock pieces and an existing customer, when Staff sends them with due date 2026-12-01, then memo APR-2026-001 exists with three `out` lines and each piece is `on_approval`.
  2. Given a customer code that does not exist, when the memo is sent, then the server refuses and nothing is stored.
  3. Given no pieces or no due date, when the memo is sent, then the server refuses with the sentence from APPROVAL_MESSAGES.
  4. Given a piece already on an open memo, when it is added, then the server refuses with the memo code.
- **Rules enforced on the server:** In-stock pieces only. Any valid date is accepted, including a past date. One transaction.
- **Live events emitted / consumed:** `approval.moved` per piece
- **Audit entry written:** `approval_created`
- **Data changes:** `approvals`, `approval_pieces`; `createApproval`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S2: System can block a piece while it is on approval

- **Story ID:** EP-46-S2
- **Status:** Done
- **Title:** System can block a piece while it is on approval
- **As a:** System
- **I want:** every other path to refuse a piece that is on approval
- **So that:** it cannot be sold twice or changed while the customer holds it (FR-46-2)
- **Acceptance criteria (Given / When / Then):**
  1. Given a piece on approval, when Staff stops, scraps, edits, links or sells it outside the memo, then the server refuses.
  2. Given a piece on approval, when Staff changes its weights, then the server refuses with 'TAG is on approval. Its weights are locked until it comes back.'
  3. Given a design whose only pieces are on approval, when sold-out is read, then it is not sold out.
- **Rules enforced on the server:** The transition table allows only in_stock to on_approval and on_approval to in_stock or billed. A partial unique index allows one open line per piece.
- **Live events emitted / consumed:** `approval.moved`
- **Audit entry written:** `piece_state_changed`
- **Data changes:** `pieces.status`; `piece_state_transitions`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S3: Staff can print the approval memo

- **Story ID:** EP-46-S3
- **Status:** Partial: the memo has no shop phone line, because no shop phone is stored (FU-EP46-03)
- **Title:** Staff can print the approval memo
- **As a:** Staff
- **I want:** print the memo on A4 or A5
- **So that:** the customer takes a paper list of what is out (FR-46-3)
- **Acceptance criteria (Given / When / Then):**
  1. Given a memo, when Staff opens the print page, then it shows shop name, address and GSTIN, customer, due date, each piece with HUID, weights and totals, and a signature line.
  2. Given the A5 toggle, when printing, then the page size is A5.
  3. Given a shop with no GSTIN, when printing, then the GSTIN line is left out.
- **Rules enforced on the server:** Read through `readApproval`; any signed-in staff or owner.
- **Live events emitted / consumed:** None
- **Audit entry written:** None (a read)
- **Data changes:** None
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S4: Staff can see all memos on the On approval screen

- **Story ID:** EP-46-S4
- **Status:** Done
- **Title:** Staff can see all memos on the On approval screen
- **As a:** Staff
- **I want:** a list with Open, Closed and All, and a memo page
- **So that:** I know who has what and when it is due (FR-46-4)
- **Acceptance criteria (Given / When / Then):**
  1. Given open and closed memos, when Staff opens On approval, then the default shows open memos by due date.
  2. Given a memo past its due date, when listed, then it reads 'Out · overdue' in red.
  3. Given a memo due today, then it reads 'Out · due today'.
- **Rules enforced on the server:** Ordered by due date then code. Cursor paged.
- **Live events emitted / consumed:** Refetches on `approval.moved`
- **Audit entry written:** None (reads)
- **Data changes:** None
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S5: Staff can return a piece and the system checks its weight

- **Story ID:** EP-46-S5
- **Status:** Done
- **Title:** Staff can return a piece and the system checks its weight
- **As a:** Staff
- **I want:** weigh a returning piece on a scale and have the system compare it with the tag
- **So that:** a piece goes back to stock only at the weight it left with (FR-46-5, BR-46-4)
- **Acceptance criteria (Given / When / Then):**
  1. Given a piece tagged 10.0000 g, when it is weighed at 10.0000 g, then it returns to stock and the line is `returned`.
  2. Given a gap beyond half the readability of both scales, then the line is `held`, the piece stays on approval and the owner is told.
  3. Given a piece not on the memo or already settled, then the server refuses with the sentence.
- **Rules enforced on the server:** Lines are locked with the memo. The scale is chosen by the staff member.
- **Live events emitted / consumed:** `approval.moved`
- **Audit entry written:** `approval_piece_returned`, `approval_return_mismatch`
- **Data changes:** `approval_pieces.held_*`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S6: Owner can decide on a piece that came back with a different weight

- **Story ID:** EP-46-S6
- **Status:** Done
- **Title:** Owner can decide on a piece that came back with a different weight
- **As a:** Owner
- **I want:** accept the piece into stock or not accept it, with a note, and be reminded after one hour
- **So that:** a held piece does not sit unseen (FR-46-6, FR-46-9, BR-46-6)
- **Acceptance criteria (Given / When / Then):**
  1. Given a held line, when the owner accepts with a note, then the piece is `in_stock` and the line `returned`.
  2. Given a held line, when the owner does not accept, then the line is `out` again and staff weigh again later.
  3. Given a line still held 60 minutes after the hold, then the owner gets one more notice; it does not repeat.
  4. Given a staff member, when they call the decision, then it is refused.
- **Rules enforced on the server:** Owner only. Note of 3 or more characters. The reminder runs once per line.
- **Live events emitted / consumed:** `approval.moved`
- **Audit entry written:** `approval_return_decided`, `approval_return_reminded`
- **Data changes:** `approval_pieces.reminded_at`; job `approval-return-reminder`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S7: Staff can sell a piece from its memo

- **Story ID:** EP-46-S7
- **Status:** Done
- **Title:** Staff can sell a piece from its memo
- **As a:** Staff
- **I want:** sell the pieces the customer keeps through stock-out
- **So that:** the existing invoice process is used and the memo knows (FR-46-7, BR-46-3)
- **Acceptance criteria (Given / When / Then):**
  1. Given an out line, when Staff sells it with `approvalId` and the invoice details, then the piece is billed and the line is `sold` with the stock-out.
  2. Given `approvalId` and `leadId` together, then the server refuses.
  3. Given an on-approval piece sold without `approvalId`, then the server refuses.
  4. Given a held or settled line, then the sale is refused.
- **Rules enforced on the server:** The customer is the memo's; a lead is not changed.
- **Live events emitted / consumed:** `approval.moved`, `piece.billed`
- **Audit entry written:** `approval_piece_sold`
- **Data changes:** `approval_pieces.stock_out_id`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S8: System can close a memo when every piece is settled

- **Story ID:** EP-46-S8
- **Status:** Done
- **Title:** System can close a memo when every piece is settled
- **As a:** System
- **I want:** the memo to close when no line is out or held
- **So that:** finished memos leave the open list (FR-46-8)
- **Acceptance criteria (Given / When / Then):**
  1. Given the last out line is returned or sold, then the memo status is closed.
  2. Given a closed memo, then it no longer counts toward overdue.
- **Rules enforced on the server:** Checked in the same transaction as the last settle.
- **Live events emitted / consumed:** None
- **Audit entry written:** `approval_closed`
- **Data changes:** `approvals.status`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S9: Owner is told when a memo is overdue

- **Story ID:** EP-46-S9
- **Status:** Done
- **Title:** Owner is told when a memo is overdue
- **As a:** Owner
- **I want:** one notice per overdue memo and a red card on Decisions
- **So that:** a customer who keeps pieces too long is chased (FR-46-9, BR-46-7)
- **Acceptance criteria (Given / When / Then):**
  1. Given a memo with an open line past its due date, when the 09:05 job runs, then the owner gets one notice.
  2. Given the same memo the next day, then no second notice is sent and the Decisions card is still red.
  3. Given a held return, then Decisions shows a red card with Decide.
- **Rules enforced on the server:** Daily job at 09:05 Asia/Kolkata; guarded by `overdue_notified_at`.
- **Live events emitted / consumed:** None
- **Audit entry written:** `approval_overdue`
- **Data changes:** Job `approval-overdue`; templates
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S10: Staff can send a lead's pieces on approval and see the memo on the lead

- **Story ID:** EP-46-S10
- **Status:** Done
- **Title:** Staff can send a lead's pieces on approval and see the memo on the lead
- **As a:** Staff
- **I want:** a Send on approval button on the lead and the memo with its steps
- **So that:** a lead and its approval stay together (FR-46-10, BR-46-2)
- **Acceptance criteria (Given / When / Then):**
  1. Given a lead, when Staff taps Send on approval, then the new memo form opens for that lead and customer.
  2. Given a lead with memos, then the drawer and convert screen show each memo, due date and steps.
  3. Given a memo sale, then the lead state does not change.
- **Rules enforced on the server:** `listApprovals` filters by lead.
- **Live events emitted / consumed:** None
- **Audit entry written:** None (reads)
- **Data changes:** `approvals.lead_id`
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S11: System can audit every memo change

- **Story ID:** EP-46-S11
- **Status:** Done
- **Title:** System can audit every memo change
- **As a:** System
- **I want:** an audit entry for every memo change
- **So that:** the owner can see who did what (FR-46-11)
- **Acceptance criteria (Given / When / Then):**
  1. Given any memo operation or job, then one audit entry of the matching kind is written in the same transaction.
  2. Given the audit screen, then the group 'On approval' lists the eight kinds.
- **Rules enforced on the server:** Entity type `approval`.
- **Live events emitted / consumed:** None
- **Audit entry written:** All eight kinds
- **Data changes:** Audit checks widened
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S12: Customer is told on WhatsApp about the memo

- **Story ID:** EP-46-S12
- **Status:** Later
- **Title:** Customer is told on WhatsApp about the memo
- **As a:** System
- **I want:** a WhatsApp message to the customer
- **So that:** they have the list and due date (FU-EP46-04)
- **Acceptance criteria (Given / When / Then):**
  1. Given a memo, when it is sent, then the customer would get a message. Not built; no template exists.
- **Rules enforced on the server:** Needs an approved template (EP-12).
- **Live events emitted / consumed:** None
- **Audit entry written:** None
- **Data changes:** None
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## EP-46-S13: Owner can see gold on approval in custody reads

- **Story ID:** EP-46-S13
- **Status:** Deferred
- **Title:** Owner can see gold on approval in custody reads
- **As a:** Owner
- **I want:** gold on approval counted in the custody and gold-location reads
- **So that:** I see where all gold is (FU-EP46-01)
- **Acceptance criteria (Given / When / Then):**
  1. Given pieces on approval, when custody is read, then they would show as a separate location. Not built.
- **Rules enforced on the server:** Reads exclude on-approval pieces today.
- **Live events emitted / consumed:** None
- **Audit entry written:** None
- **Data changes:** None
- **UI reference:** Not designed; follows the parcel screens.
- **Non-functional checks:** Weights are integer units; audit in the same transaction.
- **Depends on:** EP-22, EP-26
- **Definition of done:** code reviewed · tests pass · deployed to staging · acceptance criteria demoed
---
## Open questions affecting these stories
Copied from the epic's section 17. Not answered here.
- See OQ-EP46-01 to OQ-EP46-10 in docs/OPEN-QUESTIONS.md.
