-- 20261201T0942 Design master (EP-15-S10, S11; G3 decided: an explicit record made by hand).
--
--   * designs: a per-shop code (DS-001) used as the API id, a name, a category and a style
--     (list entries), an optional maker karigar, a status (active or retired; nothing is
--     deleted) and a version. A design has no weight fields (BR-15-1).
--   * design_images: the design's reference images, in order, by stored file.
--   * pieces and lead_items get a nullable design_id. "Sold out" and "Asked for" are counted
--     from these on read; no flag is stored.
--   * audit_entries accept design_added, design_edited, design_retired and piece_design_set,
--     and the entity type design.
--
-- Order-safe: the kind and entity-type checks are read from the current constraints and
-- recreated with this file's values added, so another lane's migration is kept.
create table designs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  category_id uuid not null,
  style_id uuid not null,
  maker_karigar_id uuid,
  status text not null default 'active' check (status in ('active', 'retired')),
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint designs_category_id_fkey foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate,
  constraint designs_style_id_fkey foreign key (shop_id, style_id) references styles (shop_id, id) deferrable initially immediate,
  constraint designs_maker_karigar_id_fkey foreign key (shop_id, maker_karigar_id) references karigars (shop_id, id) deferrable initially immediate
);
create index designs_shop_name on designs (shop_id, lower(btrim(name)));
create trigger designs_bump_version before update on designs
  for each row execute function bump_version();
create table design_images (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  design_id uuid not null,
  position integer not null check (position >= 0),
  file_id uuid not null,
  primary key (design_id, position),
  constraint design_images_design_id_fkey foreign key (shop_id, design_id) references designs (shop_id, id) deferrable initially immediate,
  constraint design_images_file_id_fkey foreign key (shop_id, file_id) references stored_files (shop_id, id) deferrable initially immediate
);
alter table pieces
  add column design_id uuid,
  add constraint pieces_design_id_fkey foreign key (shop_id, design_id) references designs (shop_id, id) deferrable initially immediate;
create index pieces_shop_design on pieces (shop_id, design_id) where design_id is not null;
alter table lead_items
  add column design_id uuid,
  add constraint lead_items_design_id_fkey foreign key (shop_id, design_id) references designs (shop_id, id) deferrable initially immediate;
create index lead_items_shop_design on lead_items (shop_id, design_id) where design_id is not null;
do $$
declare
  types text;
begin
  select string_agg(quote_literal(t), ', ' order by t) into types
    from (
      select m[1] as t
        from pg_constraint c,
             lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
       where c.conrelid = 'audit_entries'::regclass and c.conname = 'audit_entries_entity_type_check'
      union
      select unnest(array['design'])
    ) all_types;
  alter table audit_entries drop constraint if exists audit_entries_entity_type_check;
  execute format('alter table audit_entries add constraint audit_entries_entity_type_check check (entity_type in (%s))', types);
end;
$$;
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
      select unnest(array['design_added', 'design_edited', 'design_retired', 'piece_design_set'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
