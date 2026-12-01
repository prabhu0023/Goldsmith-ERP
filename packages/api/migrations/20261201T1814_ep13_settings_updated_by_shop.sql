-- 20261201T1814 Shop settings (EP-13): who changed the rules last is a user of the same shop.
--
-- 20261201T1802 referenced users (id) only; every reference between shop-scoped tables matches
-- shop_id as well (0011, D7), so the reference becomes (shop_id, updated_by).
alter table settings drop constraint settings_updated_by_fkey;
alter table settings
  add constraint settings_updated_by_fkey foreign key (shop_id, updated_by) references users (shop_id, id)
    deferrable initially immediate;
