-- 20261203T0459_ep30_lead_routes.sql: forward-only migration. EP-30-S1: when and by whom a lead line was routed,
-- one lead line per make job, and the three audit kinds of lead conversion.
alter table lead_items
  add column routed_at timestamptz,
  add column routed_by uuid,
  add constraint lead_items_routed_by_fkey foreign key (shop_id, routed_by) references users (shop_id, id)
    deferrable initially immediate,
  add constraint lead_items_routed_check check (route_kind is not null or (routed_at is null and routed_by is null));
-- The 0005 check lets a null kind with a piece or job id through (a null comparison counts as passing): tighten it (S1 AC2).
alter table lead_items
  drop constraint lead_items_route,
  add constraint lead_items_route check (
    (route_kind is null and route_piece_id is null and route_job_id is null)
    or (route_kind is not null and route_kind = 'stock' and route_piece_id is not null and route_job_id is null)
    or (route_kind is not null and route_kind = 'make' and route_job_id is not null and route_piece_id is null)
  );
create unique index lead_items_route_job_key on lead_items (shop_id, route_job_id) where route_job_id is not null;
-- A route stored before this migration has no recorded time: use the lead's own times.
update lead_items i
   set routed_at = coalesce(l.taken_at, l.arrived_at)
  from leads l
 where i.lead_id = l.id and i.route_kind is not null;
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
      select unnest(array['line_linked_stock', 'line_unlinked', 'line_routed_make'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
