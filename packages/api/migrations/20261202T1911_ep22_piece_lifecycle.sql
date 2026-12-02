-- 20261202T1911 Stock and piece lifecycle (EP-22-S1, S2, S11).
--
--   * pieces.status already holds the six states (0003). prev_status is now required when the
--     piece is stopped (the state it goes back to, never stopped itself) and empty otherwise.
--     Rows from before: a non-stopped piece loses its prev_status; a stopped piece with none
--     returns to in_stock.
--   * No hold column: held_for_lead_id was never created (0003); it is dropped if present.
--   * Stock list indexes: (shop, status), (shop, status, in_stock_at desc), (shop, lower(huid)),
--     (shop, status, sold_at desc). unique (shop_id, tag_no), pieces_shop_huid and
--     pieces_shop_design exist already.
--   * piece_state_transitions: one row per accepted transition, written by the transition module
--     (packages/api/src/stock/update-piece-state.ts) in the same transaction as its audit entry.
--     prev_status is the state a stopped piece returns to: set when the piece enters or leaves
--     stopped, else null. operation is the calling operation (a-z and _).
--   * Audit kind piece_state_changed, order-safe as in 20261201T0942.
update pieces set prev_status = null where status <> 'stopped' and prev_status is not null;
update pieces set prev_status = 'in_stock' where status = 'stopped' and (prev_status is null or prev_status = 'stopped');
alter table pieces
  add constraint pieces_prev_status_when_stopped
    check ((status = 'stopped') = (prev_status is not null) and prev_status is distinct from 'stopped');
alter table pieces drop column if exists held_for_lead_id;
create index pieces_shop_status on pieces (shop_id, status);
create index pieces_shop_status_in_stock_at on pieces (shop_id, status, in_stock_at desc);
create index pieces_shop_lower_huid on pieces (shop_id, lower(huid)) where huid is not null;
create index pieces_shop_status_sold_at on pieces (shop_id, status, sold_at desc);
create table piece_state_transitions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  piece_id uuid not null,
  from_status text not null
    check (from_status in ('draft', 'with_owner', 'stopped', 'in_stock', 'billed', 'scrapped')),
  to_status text not null
    check (to_status in ('draft', 'with_owner', 'stopped', 'in_stock', 'billed', 'scrapped')),
  prev_status text
    check (prev_status in ('draft', 'with_owner', 'in_stock')),
  -- Null for a System actor (scheduler, integration); the name is kept either way.
  actor_user_id uuid,
  actor_name text not null,
  at timestamptz not null,
  reason text,
  operation text not null check (operation ~ '^[a-z_]+$'),
  stock_out_id uuid,
  foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate,
  foreign key (shop_id, stock_out_id) references stock_outs (shop_id, id) deferrable initially immediate,
  foreign key (shop_id, actor_user_id) references users (shop_id, id) deferrable initially immediate
);
create index piece_state_transitions_piece on piece_state_transitions (shop_id, piece_id, at);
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
      select unnest(array['piece_state_changed'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
