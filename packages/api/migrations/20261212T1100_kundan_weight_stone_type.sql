-- 20261212T1100 Kundan weight, a Kundan-only stone type on the weight slip (the tag's KW).
--
-- The owner confirmed KW on his old tag means Kundan weight. It is a stone type like the others:
-- weighed in grams, shown on the tag page for Kundan pieces only, added up into the stone weight
-- and taken off the gross. Every shop gets it after its other slip types. A shop that already has a
-- type of that name (case and outer spaces ignored) keeps it and it becomes Kundan-only; its unit
-- and place are left as they are. No piece changes.
do $$
declare
  shop record;
  next_no integer;
begin
  for shop in select id from shops loop
    if exists (select 1 from inclusion_types where shop_id = shop.id and lower(btrim(name)) = 'kundan weight') then
      update inclusion_types set kundan_only = true
       where shop_id = shop.id and lower(btrim(name)) = 'kundan weight';
    else
      insert into code_counters (shop_id, prefix, last_value)
      values (shop.id, 'INC', (
        select coalesce(max(substring(code from 5)::int), 0) + 1
          from inclusion_types where shop_id = shop.id and code ~ '^INC-[0-9]+$'))
      on conflict (shop_id, prefix) do update set last_value = code_counters.last_value + 1
      returning last_value into next_no;
      insert into inclusion_types (shop_id, code, name, unit, status, sort_order, kundan_only)
      values (shop.id, 'INC-' || lpad(next_no::text, 3, '0'), 'Kundan weight', 'g', 'active', 12, true);
    end if;
  end loop;
end $$;
