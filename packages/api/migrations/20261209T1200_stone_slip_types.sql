-- 20261211T0430 The karigar's weight slip on the tag: stone types by name, kundan lines and wax.
--
--   * inclusion_types.kundan_only: a stone type the slip marks with a circled K (real emerald,
--     uncut, real ruby). The tag page shows these lines only when the piece's style is Kundan;
--     the server accepts them on any piece.
--   * pieces.wax_units: the wax weight of the model, in units of 0.0001 g. It is a record of the
--     casting, never subtracted from gold.
--   * Every shop gets the slip's stone types, all weighed in grams, in slip order at the top of
--     the list. A type the shop already has by the same name (case ignored) is kept and moved up;
--     the prototype "stones" type, weighed in carats and used by no piece, becomes grams. Types
--     the shop added itself (kemp, lac, others) stay, after the slip types. No piece changes.
alter table inclusion_types add column kundan_only boolean not null default false;
alter table pieces add column wax_units bigint check (wax_units is null or wax_units >= 0);
comment on column pieces.wax_units is 'units of 0.0001 g; not part of net gold';

do $$
declare
  shop record;
  slip record;
  next_no integer;
begin
  for shop in select id from shops loop
    -- Everything the shop has now moves below the slip types; the slip types take positions 1 to 11.
    update inclusion_types set sort_order = sort_order + 100 where shop_id = shop.id;
    for slip in
      select * from (values
        (1, 'Stones', false),
        (2, 'Pearls', false),
        (3, 'Beads', false),
        (4, 'Lab stones', false),
        (5, 'White stone / AD', false),
        (6, 'Coral', false),
        (7, 'Lab beads', false),
        (8, 'Special green / red', false),
        (9, 'Real emerald', true),
        (10, 'Uncut', true),
        (11, 'Real ruby', true)
      ) as v(position, name, kundan_only)
      order by position
    loop
      if exists (select 1 from inclusion_types where shop_id = shop.id and lower(btrim(name)) = lower(slip.name)) then
        update inclusion_types
           set sort_order = slip.position, kundan_only = slip.kundan_only,
               unit = case when unit = 'ct' and not exists (
                          select 1 from piece_inclusions i where i.shop_id = inclusion_types.shop_id and i.inclusion_type_id = inclusion_types.id
                        ) then 'g' else unit end
         where shop_id = shop.id and lower(btrim(name)) = lower(slip.name);
      else
        insert into code_counters (shop_id, prefix, last_value)
        values (shop.id, 'INC', (
          select coalesce(max(substring(code from 5)::int), 0) + 1
            from inclusion_types where shop_id = shop.id and code ~ '^INC-[0-9]+$'))
        on conflict (shop_id, prefix) do update set last_value = code_counters.last_value + 1
        returning last_value into next_no;
        insert into inclusion_types (shop_id, code, name, unit, status, sort_order, kundan_only)
        values (shop.id, 'INC-' || lpad(next_no::text, 3, '0'), slip.name, 'g', 'active', slip.position, slip.kundan_only);
      end if;
    end loop;
  end loop;
end $$;
