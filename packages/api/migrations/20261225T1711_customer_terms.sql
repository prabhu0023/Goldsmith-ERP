-- 20261225T1711_customer_terms.sql: forward-only migration. Customer terms for touch estimates (FEAT-002).
--   * customers.business_name and customers.gstin, both optional.
--   * customer_category_addons: the touch add-on of one customer for one category, signed basis points of a
--     percent (7.4 is 740), -10000 to 10000. One row per customer and category.
--   * customer_stone_rates: the rate of one customer for one stone type (an inclusion type), in paise per
--     gram. One row per customer and stone type. A rate of 0 is a rate that was entered.
--   * audit kind customer_terms_changed (order-safe, as in 20261214T1000: the allowed values are read and
--     the new one is added).
--   * for every shop now: the categories Light weight semi Nakas, Light weight semi Nakas with casting,
--     Semi Nakas, Semi Nakas Special, Semi Nakas With EF, Chettinad, Nakas, Deep Nakas, E.F and Cash are
--     added as a flat list (no sub-types) when no category with the same name (ignoring case and outer
--     spaces) exists, after the entries already there. code_counters for CAT is moved to the highest code
--     in use. Nothing is removed or renamed. No purities, stone types, styles or set types are added.
alter table customers
  add column business_name text,
  add column gstin text;
create table customer_category_addons (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  customer_id uuid not null,
  category_id uuid not null,
  addon_bp integer not null check (addon_bp between -10000 and 10000),
  primary key (shop_id, customer_id, category_id),
  constraint customer_category_addons_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint customer_category_addons_category_id_fkey
    foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate
);
create table customer_stone_rates (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  customer_id uuid not null,
  inclusion_type_id uuid not null,
  rate_paise bigint not null check (rate_paise >= 0),
  primary key (shop_id, customer_id, inclusion_type_id),
  constraint customer_stone_rates_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint customer_stone_rates_inclusion_type_id_fkey
    foreign key (shop_id, inclusion_type_id) references inclusion_types (shop_id, id) deferrable initially immediate
);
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
      select unnest(array['customer_terms_changed'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
do $$
declare
  s record;
  d record;
  cat_n integer;
  cat_sort integer;
begin
  for s in select id from shops loop
    select greatest(
             coalesce((select max(substring(code from 5)::int) from categories where shop_id = s.id and code ~ '^CAT-[0-9]+$'), 0),
             coalesce((select last_value from code_counters where shop_id = s.id and prefix = 'CAT'), 0))
      into cat_n;
    select coalesce(max(sort_order), 0) into cat_sort from categories where shop_id = s.id;
    for d in
      select * from (values
        (1, 'Light weight semi Nakas'), (2, 'Light weight semi Nakas with casting'), (3, 'Semi Nakas'),
        (4, 'Semi Nakas Special'), (5, 'Semi Nakas With EF'), (6, 'Chettinad'), (7, 'Nakas'), (8, 'Deep Nakas'),
        (9, 'E.F'), (10, 'Cash')
      ) as v(ord, name) order by ord
    loop
      if not exists (select 1 from categories where shop_id = s.id and lower(btrim(name)) = lower(d.name)) then
        cat_n := cat_n + 1;
        cat_sort := cat_sort + 1;
        insert into categories (shop_id, code, name, sort_order)
        values (s.id, 'CAT-' || lpad(cat_n::text, 3, '0'), d.name, cat_sort);
      end if;
    end loop;
    insert into code_counters (shop_id, prefix, last_value) values (s.id, 'CAT', cat_n)
    on conflict (shop_id, prefix) do update set last_value = greatest(code_counters.last_value, excluded.last_value);
  end loop;
end
$$;
