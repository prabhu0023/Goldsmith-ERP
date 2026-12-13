-- 20261212T1326_lead_sell_from_stock.sql: forward-only migration. Sell a lead from stock.
--   * lead_item_pieces holds every piece linked to a lead line (a line takes several, up to its quantity).
--     lead_items.route_piece_id stays as the line's first piece, so lead_items_route and old readers keep working.
--   * stock_outs.lead_id names the lead a sale was made for (null for a plain sale).
--   * audit kind lead_sold_from_stock.
create table lead_item_pieces (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  lead_item_id uuid not null,
  piece_id uuid not null,
  position integer not null check (position >= 0),
  linked_at timestamptz not null default now(),
  linked_by uuid,
  primary key (lead_item_id, piece_id),
  unique (lead_item_id, position),
  foreign key (shop_id, lead_item_id) references lead_items (shop_id, id) deferrable initially immediate,
  foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate,
  foreign key (shop_id, linked_by) references users (shop_id, id) deferrable initially immediate
);
create index lead_item_pieces_piece on lead_item_pieces (shop_id, piece_id);
-- One row for each line already linked to a piece, at the time it was routed.
insert into lead_item_pieces (shop_id, lead_item_id, piece_id, position, linked_at, linked_by)
select shop_id, id, route_piece_id, 0, coalesce(routed_at, now()), routed_by
  from lead_items
 where route_piece_id is not null;
alter table stock_outs
  add column lead_id uuid,
  add constraint stock_outs_lead_id_fkey
    foreign key (shop_id, lead_id) references leads (shop_id, id) deferrable initially immediate;
create index stock_outs_lead on stock_outs (shop_id, lead_id) where lead_id is not null;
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
      select unnest(array['lead_sold_from_stock'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
