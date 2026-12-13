-- 20261213T0900 Parcel tag weight (EP-21-S15, EP-23-S15).
--
--   * parcels: the weight of the paper tags cut off the parcel and weighed on their own, units of
--     0.0001 g (5 mg = 50). Null means not entered and counts as 0 in the exact-match gate. The
--     optional scale it was weighed on (it counts as one more weighing in the ceiling), who entered
--     it and when. No backfill.
--   * Audit kind parcel_tag_weight_recorded, order-safe as in 20261202T1926.
alter table parcels
  add column tag_weight_units bigint check (tag_weight_units >= 0),
  add column tag_weight_scale_id uuid,
  add column tag_weighed_by uuid,
  add column tag_weighed_by_name text,
  add column tag_weighed_at timestamptz,
  add constraint parcels_tag_weight_scale_id_fkey foreign key (shop_id, tag_weight_scale_id) references scales (shop_id, id) deferrable initially immediate,
  add constraint parcels_tag_weighed_by_fkey foreign key (shop_id, tag_weighed_by) references users (shop_id, id) deferrable initially immediate;
comment on column parcels.tag_weight_units is 'units of 0.0001 g';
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
      select 'parcel_tag_weight_recorded'
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
