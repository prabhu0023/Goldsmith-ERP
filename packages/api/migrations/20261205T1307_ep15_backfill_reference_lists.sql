-- 20261205T1307 Fill the reference lists of a shop that has none (EP-15-S2, order copy dropdowns).
--
-- 20261201T0941 created the five lists empty. db:seed fills them, but only into an empty
-- database, so a shop seeded before that migration kept empty lists: the purity, style and
-- category dropdowns on `order-copy` (and every other picker) had no options.
--
-- For each shop, and only for a list with no entries:
--   * purities: 24K (999), 22K (916), 18K (750), 14K (585), the prototype purities;
--   * styles and specialties: the seven prototype styles, then any other style on a piece
--     (styles) or any other specialty on a karigar (specialties), matched ignoring case and
--     surrounding spaces;
--   * categories: the distinct piece and parcel manifest kinds.
-- Codes follow the seed (STY-001, PUR-001 ...) and entries are active, in that order.
-- Inclusion types are not added: the seed's four are dev and staging words (EP-15-S2), so the
-- owner adds them. A list that already has entries is not touched.
--
-- The old text columns stay. Order copy purity, manifest row kind and karigar specialty text are
-- pointed at their entry where one matches and nothing is set yet. Pieces and lead items are not
-- pointed: updating them would bump their versions and run the billed-piece guard.
do $$
declare
  s record;
begin
  for s in select id from shops loop
    if not exists (select 1 from purities where shop_id = s.id) then
      insert into purities (shop_id, code, name, label, fineness, sort_order)
      select s.id, 'PUR-' || lpad(v.n::text, 3, '0'), v.label, v.label, v.fineness, v.n
        from (values (1, '24K', 999), (2, '22K', 916), (3, '18K', 750), (4, '14K', 585)) as v(n, label, fineness);
    end if;
    if not exists (select 1 from styles where shop_id = s.id) then
      insert into styles (shop_id, code, name, sort_order)
      select s.id, 'STY-' || lpad(w.rn::text, 3, '0'), w.name, w.rn
        from (
          select name, row_number() over (order by grp, ord, lower(name)) as rn
            from (
              select v.name, 0 as grp, v.ord
                from (values ('Chettinad', 1), ('Temple', 2), ('Kundan', 3), ('Polki', 4), ('Antique', 5), ('Jadau', 6), ('Meenakari', 7)) as v(name, ord)
              union all
              select min(btrim(p.style)), 1, 0
                from pieces p
               where p.shop_id = s.id
                 and btrim(coalesce(p.style, '')) <> ''
                 and lower(btrim(p.style)) not in ('chettinad', 'temple', 'kundan', 'polki', 'antique', 'jadau', 'meenakari')
               group by lower(btrim(p.style))
            ) as wanted
        ) as w;
    end if;
    if not exists (select 1 from specialties where shop_id = s.id) then
      insert into specialties (shop_id, code, name, sort_order)
      select s.id, 'SPC-' || lpad(w.rn::text, 3, '0'), w.name, w.rn
        from (
          select name, row_number() over (order by grp, ord, lower(name)) as rn
            from (
              select v.name, 0 as grp, v.ord
                from (values ('Chettinad', 1), ('Temple', 2), ('Kundan', 3), ('Polki', 4), ('Antique', 5), ('Jadau', 6), ('Meenakari', 7)) as v(name, ord)
              union all
              select min(btrim(ks.specialty)), 1, 0
                from karigar_specialties ks
               where ks.shop_id = s.id
                 and btrim(coalesce(ks.specialty, '')) <> ''
                 and lower(btrim(ks.specialty)) not in ('chettinad', 'temple', 'kundan', 'polki', 'antique', 'jadau', 'meenakari')
               group by lower(btrim(ks.specialty))
            ) as wanted
        ) as w;
    end if;
    if not exists (select 1 from categories where shop_id = s.id) then
      insert into categories (shop_id, code, name, sort_order)
      select s.id, 'CAT-' || lpad(w.rn::text, 3, '0'), w.name, w.rn
        from (
          select name, row_number() over (order by lower(name)) as rn
            from (
              select min(btrim(kind)) as name
                from (
                  select kind from pieces where shop_id = s.id
                  union all
                  select kind from parcel_manifest_rows where shop_id = s.id
                ) as kinds
               where btrim(coalesce(kind, '')) <> ''
               group by lower(btrim(kind))
            ) as distinct_kinds
        ) as w;
    end if;
    update order_copies o
       set purity_id = e.id
      from purities e
     where o.shop_id = s.id and e.shop_id = s.id and o.purity_id is null
       and lower(btrim(coalesce(o.purity, ''))) = lower(btrim(e.name));
    update parcel_manifest_rows m
       set category_id = e.id
      from categories e
     where m.shop_id = s.id and e.shop_id = s.id and m.category_id is null
       and lower(btrim(coalesce(m.kind, ''))) = lower(btrim(e.name));
    update karigar_specialties ks
       set specialty_id = e.id
      from specialties e
     where ks.shop_id = s.id and e.shop_id = s.id and ks.specialty_id is null
       and lower(btrim(coalesce(ks.specialty, ''))) = lower(btrim(e.name));
  end loop;
end
$$;
