-- 20261202T1936 Exact-match gate and owner clearance (EP-23).
--
--   * parcels: the verdict snapshot the server writes on every tag save (S2): the gross, stone
--     and worst gaps (net is gap_net_units since 0004), the ceiling as a count of 0.00005 g
--     half-steps with its sentence (G10), the weighing, expected and tagged counts and when it was
--     evaluated. released_by is the user who released the parcel (S4); released_by_name stays.
--   * A loss reason is at most 300 characters, and an accepted loss always holds the loss and a
--     reason of at least 3 characters (S11).
--   * Audit kinds parcel_stopped (S7) and piece_state_changed (S4, one entry per piece moved).
alter table parcels
  add column gap_gross_units bigint,
  add column gap_stone_units bigint,
  add column worst_gap_units bigint,
  add column ceiling_half_steps integer check (ceiling_half_steps >= 0),
  add column ceiling_line text,
  add column weighing_count integer,
  add column expected_count integer,
  add column tagged_count integer,
  add column evaluated_at timestamptz,
  add column released_by uuid,
  add constraint parcels_released_by_fkey foreign key (shop_id, released_by) references users (shop_id, id) deferrable initially immediate,
  add constraint parcels_loss_reason_length check (loss_reason is null or char_length(loss_reason) <= 300),
  add constraint parcels_loss_accepted_complete
    check (resolution is distinct from 'loss_accepted' or (loss_units is not null and coalesce(char_length(btrim(loss_reason)), 0) >= 3));
comment on column parcels.gap_gross_units is 'units of 0.0001 g';
comment on column parcels.gap_stone_units is 'units of 0.0001 g';
comment on column parcels.worst_gap_units is 'units of 0.0001 g';
comment on column parcels.ceiling_half_steps is 'count of 0.00005 g half-steps (G10)';
comment on column parcels.weighing_count is 'weighings the ceiling counts: parcel weighings and tag weighings';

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
      select unnest(array['parcel_stopped', 'piece_state_changed'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
