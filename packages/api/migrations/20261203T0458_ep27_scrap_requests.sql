-- 20261203T0458 Scrap requests become real records (EP-27-S1).
--
--   * requested_by_id and decided_by_id name the people as users rows (shop-matched foreign keys,
--     deferrable like every other one). The prototype rows held names only, so both columns stay
--     nullable; requested_by_id is backfilled by name within the shop. decided_by_name keeps the
--     name as it was on the day, pool_entry_code links a scrapped request to its PL- entry.
--   * One pending request per piece (a second one fails with 23505); a declined or scrapped one
--     does not count, so a piece can be asked about again after a decline.
--   * The reason is not blank, and the decision fields follow the status: pending has no decider
--     and no decision time, a decided request has both.
alter table scrap_requests
  add column requested_by_id uuid,
  add column decided_by_id uuid,
  add column decided_by_name text,
  add column pool_entry_code text;
update scrap_requests sr
   set requested_by_id = u.id
  from users u
 where u.shop_id = sr.shop_id
   and u.name = sr.requested_by_name
   and sr.requested_by_id is null;
alter table scrap_requests
  add constraint scrap_requests_requested_by_id_fkey
    foreign key (shop_id, requested_by_id) references users (shop_id, id) deferrable initially immediate,
  add constraint scrap_requests_decided_by_id_fkey
    foreign key (shop_id, decided_by_id) references users (shop_id, id) deferrable initially immediate,
  add constraint scrap_requests_reason_not_blank check (reason is not null and btrim(reason) <> ''),
  add constraint scrap_requests_decision_matches_status check (
    (status = 'pending' and decided_at is null and decided_by_id is null)
    or (status <> 'pending' and decided_at is not null and decided_by_id is not null)
  );
create unique index scrap_requests_one_pending_per_piece on scrap_requests (piece_id) where status = 'pending';
create index scrap_requests_shop_status_requested on scrap_requests (shop_id, status, requested_at);
