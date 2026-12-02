-- 20261201T1802 Shop settings (EP-13).
--
-- 0010 made the settings row (one per shop, created with the seed defaults by
-- create_shop_defaults()). This adds the ageing threshold (G5: one number for all pieces, empty
-- until the owner sets it), the row version for the stale-write check, and who changed the row
-- last and when. The send time of wishes stays fixed at 9 am and the lead timer counts clock
-- hours (A2), so neither gets a column. No audit kind or entity type is added: setting_changed
-- and setting exist since EP-06.
alter table settings
  add column ageing_threshold_days integer check (ageing_threshold_days > 0),
  add column version integer not null default 1 check (version >= 1),
  add column updated_at timestamptz,
  add column updated_by uuid references users (id) deferrable initially immediate;
