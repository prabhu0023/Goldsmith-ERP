-- 20261212T0904 Category sub-types and the default piece categories (EP-15).
--
--   * category_sub_types: the owner's "Light", "Exclusive" and "Kundan" under a category. Same
--     shape as the five lists (per-shop code SUB-001, status active or retired, sort order,
--     version; nothing is deleted), but the name is unique per category, ignoring case and
--     outer spaces, and the sort order counts within the category.
--   * pieces.sub_type_id: the sub-type chosen at tagging, optional.
--   * For every shop: the default categories (Chettinad, Semi Nakas, E.F, Cash, Nakas) are added
--     when no category with the same name (ignoring case and outer spaces) exists, after the
--     entries already there; Semi Nakas, E.F, Cash and Nakas get the sub-types Light, Exclusive
--     and Kundan, a category that was already there included. code_counters for CAT and SUB are
--     moved to the highest code in use, so the next owner-added entry gets the next free code.
--   * pieces and parcel manifest rows whose old kind text matches a category name exactly
--     (ignoring case and outer spaces) and have no category yet are pointed at it. A kind that
--     matches nothing is left as it is, kind text included; the number left is shown as a
--     notice. order_copies has no kind text, so there is nothing to match there.
--     The pieces update runs with only the pieces_bump_version trigger off, so it is not
--     counted as an edit of the piece (its version stays).
create table category_sub_types (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  category_id uuid not null,
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint category_sub_types_category_id_fkey foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate
);
create unique index category_sub_types_category_name on category_sub_types (shop_id, category_id, lower(btrim(name)));
create trigger category_sub_types_bump_version before update on category_sub_types
  for each row execute function bump_version();
alter table pieces
  add column sub_type_id uuid,
  add constraint pieces_sub_type_id_fkey foreign key (shop_id, sub_type_id) references category_sub_types (shop_id, id) deferrable initially immediate;
do $$
declare
  s record;
  d record;
  sub record;
  cat_id uuid;
  cat_n integer;
  cat_sort integer;
  sub_n integer;
  unmatched_pieces integer;
  unmatched_rows integer;
begin
  alter table pieces disable trigger pieces_bump_version;
  for s in select id from shops loop
    select greatest(
             coalesce((select max(substring(code from 5)::int) from categories where shop_id = s.id and code ~ '^CAT-[0-9]+$'), 0),
             coalesce((select last_value from code_counters where shop_id = s.id and prefix = 'CAT'), 0))
      into cat_n;
    select coalesce(max(sort_order), 0) into cat_sort from categories where shop_id = s.id;
    sub_n := coalesce((select last_value from code_counters where shop_id = s.id and prefix = 'SUB'), 0);
    for d in
      select * from (values
        (1, 'Chettinad', false), (2, 'Semi Nakas', true), (3, 'E.F', true), (4, 'Cash', true), (5, 'Nakas', true)
      ) as v(ord, name, with_sub_types) order by ord
    loop
      select id into cat_id from categories where shop_id = s.id and lower(btrim(name)) = lower(d.name);
      if cat_id is null then
        cat_n := cat_n + 1;
        cat_sort := cat_sort + 1;
        insert into categories (shop_id, code, name, sort_order)
        values (s.id, 'CAT-' || lpad(cat_n::text, 3, '0'), d.name, cat_sort)
        returning id into cat_id;
      end if;
      if d.with_sub_types then
        for sub in select * from (values (1, 'Light'), (2, 'Exclusive'), (3, 'Kundan')) as v(ord, name) order by ord loop
          if not exists (select 1 from category_sub_types where shop_id = s.id and category_id = cat_id and lower(btrim(name)) = lower(sub.name)) then
            sub_n := sub_n + 1;
            insert into category_sub_types (shop_id, category_id, code, name, sort_order)
            values (s.id, cat_id, 'SUB-' || lpad(sub_n::text, 3, '0'), sub.name, sub.ord);
          end if;
        end loop;
      end if;
    end loop;
    insert into code_counters (shop_id, prefix, last_value) values (s.id, 'CAT', cat_n)
    on conflict (shop_id, prefix) do update set last_value = greatest(code_counters.last_value, excluded.last_value);
    if sub_n > 0 then
      insert into code_counters (shop_id, prefix, last_value) values (s.id, 'SUB', sub_n)
      on conflict (shop_id, prefix) do update set last_value = greatest(code_counters.last_value, excluded.last_value);
    end if;
    update pieces p
       set category_id = c.id
      from categories c
     where p.shop_id = s.id and c.shop_id = s.id and p.category_id is null
       and btrim(coalesce(p.kind, '')) <> ''
       and lower(btrim(p.kind)) = lower(btrim(c.name));
    update parcel_manifest_rows m
       set category_id = c.id
      from categories c
     where m.shop_id = s.id and c.shop_id = s.id and m.category_id is null
       and btrim(coalesce(m.kind, '')) <> ''
       and lower(btrim(m.kind)) = lower(btrim(c.name));
  end loop;
  alter table pieces enable trigger pieces_bump_version;
  select count(*) into unmatched_pieces from pieces where category_id is null and btrim(coalesce(kind, '')) <> '';
  select count(*) into unmatched_rows from parcel_manifest_rows where category_id is null and btrim(coalesce(kind, '')) <> '';
  raise notice 'category defaults: % pieces and % manifest rows have a kind that matches no category and stay unmapped', unmatched_pieces, unmatched_rows;
end
$$;
