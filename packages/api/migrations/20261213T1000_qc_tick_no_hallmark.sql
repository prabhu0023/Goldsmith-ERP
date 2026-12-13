-- 20261213T1000 QC check: a piece with no hallmark (EP-21-S8).
--
--   * parcel_qc_ticks.no_hallmark: true when the checker said "there is no hallmark on this piece"
--     instead of "I read the hallmark and it matches". The hallmark part is true either way (the
--     step is settled), so this column is the only place the two answers differ. Existing checks
--     are false (they read a hallmark).
alter table parcel_qc_ticks
  add column no_hallmark boolean not null default false;
