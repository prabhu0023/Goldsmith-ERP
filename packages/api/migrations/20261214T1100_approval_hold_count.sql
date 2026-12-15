-- On approval: how many times a line has been held, so each hold keeps its own notice and reminder key
-- without reading the notifications table. Lines held before this column existed count as one hold.
alter table approval_pieces add column hold_count integer not null default 0 check (hold_count >= 0);
update approval_pieces set hold_count = 1 where held_at is not null;
