-- 20261202T1918 Audit kind wish_resent (EP-33-S10 AC5, S13).
--
--   A failed wish queued again on its row writes wish_resent, so each wish has one wish_sent entry.
--   Order-safe as in 20261202T1826: the block reads the kinds the current constraint allows and
--   adds this file's.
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
      select 'wish_resent'
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
