-- 20261202T1742 Parcel intake and tagging (EP-21-S1).
--
--   * pieces: tagged_by (the user who saved the tag), tray_weighing_id (the tray the piece was
--     weighed in, G15 / FR-21-18, nullable) and the re-tag request fields (S9). scale_id,
--     tagged_by_name and tagged_at exist since 0003.
--   * The tray link names a weighing of the piece's own parcel: (shop_id, parcel_id,
--     tray_weighing_id) references parcel_weighings (shop_id, parcel_id, id). MATCH SIMPLE leaves a
--     null tray (or a piece with no parcel) unchecked.
--   * Weights: gross above 0 and stones from 0 up to gross on weighings and pieces.
--   * parcel_qc_ticks: the three-part check (scale agrees, hallmark, deductions), who checked it
--     and when, and the re-weigh. Existing ticks carry over as all three true; the defaults are
--     then dropped so a new check must say each part.
--   * Audit kinds parcel_arrival_recorded, parcel_weighing_added, parcel_created_without_job,
--     tag_rechecked, tag_sent_back and qc_checked (S14), order-safe as in 20261202T1137.
alter table pieces
  add column tagged_by uuid,
  add column tray_weighing_id uuid,
  add column retag_requested_by uuid,
  add column retag_requested_by_name text,
  add column retag_requested_at timestamptz,
  add column retag_reason text check (char_length(retag_reason) <= 300),
  add constraint pieces_tagged_by_fkey foreign key (shop_id, tagged_by) references users (shop_id, id) deferrable initially immediate,
  add constraint pieces_retag_requested_by_fkey foreign key (shop_id, retag_requested_by) references users (shop_id, id) deferrable initially immediate;
alter table parcel_weighings
  add constraint parcel_weighings_shop_id_parcel_id_id_key unique (shop_id, parcel_id, id);
alter table pieces
  add constraint pieces_tray_weighing_id_fkey foreign key (shop_id, parcel_id, tray_weighing_id)
    references parcel_weighings (shop_id, parcel_id, id) deferrable initially immediate;
alter table parcel_weighings
  add constraint parcel_weighings_weights_check check (gross_units > 0 and stone_units between 0 and gross_units);
alter table pieces
  add constraint pieces_weights_check check (gross_units > 0 and stone_units between 0 and gross_units);
alter table parcel_qc_ticks
  add column scale_agrees boolean not null default true,
  add column hallmark boolean not null default true,
  add column deductions boolean not null default true,
  add column checked_by uuid,
  add column checked_by_name text,
  add column checked_at timestamptz,
  add column reweigh_units bigint check (reweigh_units > 0),
  add constraint parcel_qc_ticks_checked_by_fkey foreign key (shop_id, checked_by) references users (shop_id, id) deferrable initially immediate;
alter table parcel_qc_ticks
  alter column scale_agrees drop default,
  alter column hallmark drop default,
  alter column deductions drop default;
comment on column parcel_qc_ticks.reweigh_units is 'units of 0.0001 g';
-- Audit kinds, order-safe: read the values the current constraint allows and add this file's.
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
      select unnest(array['parcel_arrival_recorded', 'parcel_weighing_added', 'parcel_created_without_job',
                          'tag_rechecked', 'tag_sent_back', 'qc_checked'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
