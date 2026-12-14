-- 20261214T1000_on_approval.sql: forward-only migration. Jewellery sent to a customer on approval.
--   * pieces.status and piece_state_transitions.from_status / to_status accept 'on_approval' (the seventh
--     state). prev_status checks stay as they are: an on_approval piece is never stopped.
--   * approvals is the memo (code APR-YYYY-NNN, a customer, an optional lead, a due date); approval_pieces
--     is one line per piece with its weights at issue and its status: out, held, returned or sold.
--     approval_pieces_one_open_per_piece is the database guarantee that a piece is on one open memo only.
--   * audit kinds approval_created, approval_piece_returned, approval_return_mismatch, approval_return_decided,
--     approval_piece_sold, approval_closed, approval_return_reminded, approval_overdue and entity type approval.
--   * notification templates approval_return_mismatch, approval_return_reminder and approval_overdue, for every
--     shop now (seed_notification_templates is replaced with the EP-11 rows plus these three, so a new shop gets
--     them). The kinds that EP-39 and EP-37 insert with their own functions are not touched.
alter table pieces drop constraint pieces_status_check;
alter table pieces add constraint pieces_status_check
  check (status in ('draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped'));
alter table piece_state_transitions drop constraint piece_state_transitions_from_status_check;
alter table piece_state_transitions add constraint piece_state_transitions_from_status_check
  check (from_status in ('draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped'));
alter table piece_state_transitions drop constraint piece_state_transitions_to_status_check;
alter table piece_state_transitions add constraint piece_state_transitions_to_status_check
  check (to_status in ('draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped'));
create table approvals (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  customer_id uuid not null,
  lead_id uuid,
  due_date date not null,
  note text,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid not null,
  created_at timestamptz not null,
  closed_at timestamptz,
  overdue_notified_at timestamptz,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  check ((status = 'closed') = (closed_at is not null)),
  constraint approvals_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint approvals_lead_id_fkey
    foreign key (shop_id, lead_id) references leads (shop_id, id) deferrable initially immediate,
  constraint approvals_created_by_fkey
    foreign key (shop_id, created_by) references users (shop_id, id) deferrable initially immediate
);
create trigger approvals_bump_version
  before update on approvals
  for each row execute function bump_version();
create index approvals_status_due on approvals (shop_id, status, due_date);
create table approval_pieces (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  approval_id uuid not null,
  piece_id uuid not null,
  position integer not null check (position >= 0),
  status text not null default 'out' check (status in ('out', 'held', 'returned', 'sold')),
  -- The tag weights when the piece went out, units of 0.0001 g.
  gross_units bigint not null,
  stone_units bigint not null,
  -- A return at a different weight: what was read, how far it is from the tag, on which scale, by whom.
  held_at timestamptz,
  held_gross_units bigint,
  held_gap_units bigint,
  held_scale_id uuid,
  held_by uuid,
  reminded_at timestamptz,
  returned_at timestamptz,
  returned_by uuid,
  decision text check (decision in ('accepted', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  stock_out_id uuid,
  sold_at timestamptz,
  unique (shop_id, approval_id, piece_id),
  unique (approval_id, position),
  check (status <> 'held' or (held_at is not null and held_gross_units is not null)),
  check (status <> 'sold' or (stock_out_id is not null and sold_at is not null)),
  constraint approval_pieces_approval_id_fkey
    foreign key (shop_id, approval_id) references approvals (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_piece_id_fkey
    foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_held_scale_id_fkey
    foreign key (shop_id, held_scale_id) references scales (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_held_by_fkey
    foreign key (shop_id, held_by) references users (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_returned_by_fkey
    foreign key (shop_id, returned_by) references users (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_decided_by_fkey
    foreign key (shop_id, decided_by) references users (shop_id, id) deferrable initially immediate,
  constraint approval_pieces_stock_out_id_fkey
    foreign key (shop_id, stock_out_id) references stock_outs (shop_id, id) deferrable initially immediate
);
create unique index approval_pieces_one_open_per_piece on approval_pieces (shop_id, piece_id)
  where status in ('out', 'held');
create index approval_pieces_piece on approval_pieces (shop_id, piece_id);
do $$
declare
  types text;
begin
  select string_agg(quote_literal(t), ', ' order by t) into types
    from (
      select m[1] as t
        from pg_constraint c,
             lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
       where c.conrelid = 'audit_entries'::regclass and c.conname = 'audit_entries_entity_type_check'
      union
      select unnest(array['approval'])
    ) all_types;
  alter table audit_entries drop constraint if exists audit_entries_entity_type_check;
  execute format('alter table audit_entries add constraint audit_entries_entity_type_check check (entity_type in (%s))', types);
end;
$$;
do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds
    from (
      select m[1] as k
        from pg_constraint c,
             lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
       where c.conrelid = 'audit_entries'::regclass and c.conname = 'audit_entries_kind_check'
      union
      select unnest(array[
        'approval_created', 'approval_piece_returned', 'approval_return_mismatch', 'approval_return_decided',
        'approval_piece_sold', 'approval_closed', 'approval_return_reminded', 'approval_overdue'
      ])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
-- The EP-11 list of 20261201T1226 with the three on-approval rows added. No WhatsApp template exists for
-- them (null reference), so they reach the owner in the app, and by email when that is switched on.
create or replace function seed_notification_templates(shop uuid) returns void
language sql as $$
  insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
  values
    (shop, 'parcel_mismatch', 'signature', null, '{batchId} will not weigh up · {shortMg} mg short',
      '{karigarName} · {actualG} g vs {expectedG} g expected', 'jgd_parcel_mismatch'),
    (shop, 'parcel_problem', 'stopped', null, '{raisedByName} stopped {batchId}: {note}', null, 'jgd_parcel_problem'),
    (shop, 'job_stopped', 'stopped', null, '{karigarName} stopped job {jobId}: {note}', null, 'jgd_job_stopped'),
    (shop, 'edit_proposed', 'signature', null, '{proposerName} proposed changing {field} on {tagNo}: {before} → {after}', null,
      'jgd_edit_proposed'),
    (shop, 'scrap_requested', 'signature', null, '{requestedByName} asks to scrap {tagNo}', null, 'jgd_scrap_requested'),
    (shop, 'lead_late', 'late', null, '{leadTitle} ({leadId}) passed its {slaHours}-hour timer', null, 'jgd_lead_late'),
    (shop, 'lead_new', 'info', null, 'New lead: {leadTitle} ({leadId})', null, null),
    (shop, 'job_status_changed', 'info', null, 'Job {jobId} ({pieceName}) is now {status}', null, null),
    (shop, 'job_overdue_reminder', 'late', null, 'Job {jobId} ({pieceName}) was due {dueDate} · {overdueDays} days over', null,
      'jgd_job_overdue'),
    (shop, 'job_overdue', 'late', null, '{karigarName}: job {jobId} {overdueDays} days over · reminded automatically', null,
      'jgd_job_overdue_owner'),
    (shop, 'account_activation', 'info', 'Set your JGD password', 'Set your JGD password', null, null),
    (shop, 'password_reset', 'info', 'Reset your JGD password', 'Reset your JGD password', null, null),
    (shop, 'approval_return_mismatch', 'signature', null,
      '{tagNo} came back on {memoId} with a different weight · {gapMg} mg {direction}', null, null),
    (shop, 'approval_return_reminder', 'signature', null, '{tagNo} on {memoId} is still waiting for your decision', null, null),
    (shop, 'approval_overdue', 'late', null, '{memoId} is overdue · {pieceCount} pieces still out, due {dueDate}', null, null)
  on conflict (shop_id, kind) do nothing;
$$;
insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
select s.id, t.kind, t.notice_group, null, t.text, null, null
  from shops s
 cross join (
   values
     ('approval_return_mismatch', 'signature', '{tagNo} came back on {memoId} with a different weight · {gapMg} mg {direction}'),
     ('approval_return_reminder', 'signature', '{tagNo} on {memoId} is still waiting for your decision'),
     ('approval_overdue', 'late', '{memoId} is overdue · {pieceCount} pieces still out, due {dueDate}')
 ) as t (kind, notice_group, text)
on conflict (shop_id, kind) do nothing;
