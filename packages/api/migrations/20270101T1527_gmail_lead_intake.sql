-- 20270101T1527_gmail_lead_intake.sql: forward-only migration. Gmail lead intake (design 2.14).
--   * mailbox_cursors keeps the provider's poll cursor (Gmail history id) for each shop and mailbox.
--   * inbound_messages_thread finds the lead of a conversation by (shop, channel, thread_id).
--   * audit kind lead_follow_up_added (a customer wrote again in a lead's thread).
create table mailbox_cursors (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  provider text not null check (provider in ('gmail')),
  mailbox text not null,
  cursor text not null,
  synced_at timestamptz not null,
  unique (shop_id, provider, mailbox)
);
create index inbound_messages_thread on inbound_messages (shop_id, channel, thread_id) where thread_id is not null;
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
      select unnest(array['lead_follow_up_added'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
