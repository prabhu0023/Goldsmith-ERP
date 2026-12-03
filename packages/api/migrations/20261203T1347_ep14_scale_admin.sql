-- 20261203T1347 Scale registry changes are audited (EP-14-S12).
--
--   * Five audit kinds for the owner's changes to a scale: scale_added, scale_edited,
--     scale_retired, scale_reactivated and scale_assigned (the last one is written by the
--     counter assignment, S8). The check is widened order-safely: it keeps every kind another
--     branch already added (docs/setup/parallel-lanes.md).
--   * No schema change. Decided (user, 2026-12-03): an edit of the smallest step, and a retire,
--     are refused while an open parcel has a weighing on the scale, so no weighing needs a
--     readability of its own (readability_at_weighing is a possible later change, FU-EP14-01).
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
      select unnest(array['scale_added', 'scale_edited', 'scale_retired', 'scale_reactivated', 'scale_assigned'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
