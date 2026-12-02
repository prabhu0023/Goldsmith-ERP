-- 20261202T1137 Karigar portal (EP-20).
--
--   * karigar_jobs.handed_over_at: when the job was handed over (S6). The bench's "Finished jobs"
--     counts the jobs handed over in the current Asia/Kolkata calendar year (S3 AC4).
--   * Audit kinds parcel_created (S6), parcel_reset_after_send_back (S7) and job_note_updated
--     (S10a).

alter table karigar_jobs add column handed_over_at timestamptz;

-- Audit kinds, order-safe as in 20261201T1812 (e): read the values the current constraint allows
-- and add this file's.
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
      select unnest(array['parcel_created', 'parcel_reset_after_send_back', 'job_note_updated'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
