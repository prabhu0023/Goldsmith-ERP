-- 20261202T2103 Stop the line (EP-24-S1).
--
--   * problems: raised_by and cleared_by are the users who raised and cleared it, shop-matched.
--     Both stay nullable: seeded and older rows only carry the names.
--   * An open problem has no clearance fields; a cleared one has who (by name) and when.
--   * Partial indexes on open problems per target and for the oldest-first list.
alter table problems
  add column raised_by uuid,
  add column cleared_by uuid,
  add constraint problems_raised_by_fkey foreign key (shop_id, raised_by) references users (shop_id, id) deferrable initially immediate,
  add constraint problems_cleared_by_fkey foreign key (shop_id, cleared_by) references users (shop_id, id) deferrable initially immediate,
  add constraint problems_cleared_fields check (
    (status = 'open' and cleared_at is null and cleared_by is null and cleared_by_name is null)
    or (status = 'cleared' and cleared_at is not null and cleared_by_name is not null)
  );
comment on column problems.text is 'free text, may name a customer (G22)';
create index problems_open_parcel on problems (shop_id, parcel_id) where status = 'open';
create index problems_open_job on problems (shop_id, job_id) where status = 'open';
create index problems_open_piece on problems (shop_id, piece_id) where status = 'open';
create index problems_open_raised on problems (shop_id, raised_at, id) where status = 'open';
