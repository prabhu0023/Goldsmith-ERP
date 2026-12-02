-- 20261201T1918 Deletion requests (EP-39-S7, S8, S9).
--
--   * deletion_requests: a customer's request to have their personal data deleted, recorded by
--     staff or the owner (received via 'counter' only in v1), decided by the owner (approved or
--     refused, with a reason), then carried out by the deletion-run job (done, with the scope of
--     erasure). code is the human id (DR-001). targets holds the ids the run erases (the customer,
--     the linked leads and their files), fixed when the request is approved, so a retried run still
--     finds them after the phone has gone. No personal value is stored here; the reason is typed by
--     the owner. version is raised by bump_version (EP-02-S14).
--   * One open request per customer: a partial unique index decides two records at once.
--   * audit_entries accept the four kinds and the entity type deletion_request (order-safe, as in
--     20261128T1200: each block reads the values the current constraint allows and adds these).
--   * The deletion_request_open notice for the owner: inserted for every shop now and, through a
--     trigger of its own, for every new shop. seed_notification_templates (20261201T1226) is left as
--     it is, so another lane's migration that adds templates cannot conflict with this one.
create table deletion_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  customer_id uuid not null,
  received_via text not null check (received_via in ('counter')),
  received_at timestamptz not null,
  recorded_by uuid not null,
  status text not null default 'open' check (status in ('open', 'approved', 'refused', 'done')),
  decided_by uuid,
  decided_at timestamptz,
  reason text,
  completed_at timestamptz,
  scope jsonb,
  targets jsonb,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint deletion_requests_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint deletion_requests_recorded_by_fkey
    foreign key (shop_id, recorded_by) references users (shop_id, id) deferrable initially immediate,
  constraint deletion_requests_decided_by_fkey
    foreign key (shop_id, decided_by) references users (shop_id, id) deferrable initially immediate
);
create unique index deletion_requests_one_open on deletion_requests (shop_id, customer_id) where status = 'open';
create index deletion_requests_shop_received on deletion_requests (shop_id, received_at desc, id desc);
create trigger deletion_requests_bump_version
  before update on deletion_requests
  for each row execute function bump_version();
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
      select unnest(array['deletion_request'])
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
        'deletion_request_recorded', 'deletion_request_approved', 'deletion_request_refused', 'deletion_run_done'
      ])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
create function seed_deletion_request_templates(shop uuid) returns void
language sql as $$
  insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
  values (shop, 'deletion_request_open', 'signature', null,
    'Deletion request {requestId} from {customerName} is waiting for your decision', null, null)
  on conflict (shop_id, kind) do nothing;
$$;
create function deletion_request_templates_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform seed_deletion_request_templates(new.id);
  return null;
end;
$$;
create trigger deletion_request_templates_for_new_shop
  after insert on shops
  for each row execute function deletion_request_templates_for_new_shop();
select seed_deletion_request_templates(id) from shops;
