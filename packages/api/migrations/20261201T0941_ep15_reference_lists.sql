-- 20261201T0941 Reference lists, tag counter and tag normalisation (EP-15-S1, S6, S7).
--
--   * five owner-maintained lists: categories, styles, purities (label, fineness in parts per
--     thousand 1 to 999), inclusion_types (unit g or ct) and specialties. Each entry has a
--     per-shop code (CAT-001, STY-001, PUR-001, INC-001, SPC-001) that the API uses as its id,
--     a status (active or retired; nothing is deleted), a sort order and a version.
--     Names are unique per list after trimming and ignoring case.
--   * nullable references to the lists beside the old free-text columns, which are kept:
--     pieces (category, style, purity), parcel_manifest_rows (category), order_copies
--     (category, style, purity), lead_items (style; the free-text style stays) and
--     karigar_specialties (specialty).
--   * tag_format: one row per shop with the decided pattern TAG-MMYY-NNNN and the last number
--     handed out. Reserve Next tag number creates the row on first use, above the highest
--     number in pieces.
--   * existing tag numbers are trimmed and upper-cased; unique (shop_id, tag_no) stays.
--   * the HUID index pieces_shop_huid (unique per shop, null allowed) is unchanged.
create table categories (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id)
);
create unique index categories_shop_name on categories (shop_id, lower(btrim(name)));
create trigger categories_bump_version before update on categories
  for each row execute function bump_version();
create table styles (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id)
);
create unique index styles_shop_name on styles (shop_id, lower(btrim(name)));
create trigger styles_bump_version before update on styles
  for each row execute function bump_version();
create table specialties (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id)
);
create unique index specialties_shop_name on specialties (shop_id, lower(btrim(name)));
create trigger specialties_bump_version before update on specialties
  for each row execute function bump_version();
create table purities (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  label text not null check (btrim(label) <> ''),
  -- Parts per thousand: 22K is 916. A value of 91.6 is refused by the integer type.
  fineness integer not null check (fineness between 1 and 999),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id)
);
create unique index purities_shop_name on purities (shop_id, lower(btrim(name)));
create trigger purities_bump_version before update on purities
  for each row execute function bump_version();
create table inclusion_types (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  unit text not null check (unit in ('g', 'ct')),
  status text not null default 'active' check (status in ('active', 'retired')),
  sort_order integer not null,
  created_at timestamptz not null default now(),
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id)
);
create unique index inclusion_types_shop_name on inclusion_types (shop_id, lower(btrim(name)));
create trigger inclusion_types_bump_version before update on inclusion_types
  for each row execute function bump_version();
-- References to the lists. The old text columns stay until every record is mapped (EP-41).
alter table pieces
  add column category_id uuid,
  add column style_id uuid,
  add column purity_id uuid,
  add constraint pieces_category_id_fkey foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate,
  add constraint pieces_style_id_fkey foreign key (shop_id, style_id) references styles (shop_id, id) deferrable initially immediate,
  add constraint pieces_purity_id_fkey foreign key (shop_id, purity_id) references purities (shop_id, id) deferrable initially immediate;
alter table parcel_manifest_rows
  add column category_id uuid,
  add constraint parcel_manifest_rows_category_id_fkey foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate;
alter table order_copies
  add column category_id uuid,
  add column style_id uuid,
  add column purity_id uuid,
  add constraint order_copies_category_id_fkey foreign key (shop_id, category_id) references categories (shop_id, id) deferrable initially immediate,
  add constraint order_copies_style_id_fkey foreign key (shop_id, style_id) references styles (shop_id, id) deferrable initially immediate,
  add constraint order_copies_purity_id_fkey foreign key (shop_id, purity_id) references purities (shop_id, id) deferrable initially immediate;
alter table lead_items
  add column style_id uuid,
  add constraint lead_items_style_id_fkey foreign key (shop_id, style_id) references styles (shop_id, id) deferrable initially immediate;
alter table karigar_specialties
  add column specialty_id uuid,
  add constraint karigar_specialties_specialty_id_fkey foreign key (shop_id, specialty_id) references specialties (shop_id, id) deferrable initially immediate;
-- The tag counter (EP-15-S6). One row per shop; the pattern is the decided one.
create table tag_format (
  shop_id uuid primary key references shops(id) deferrable initially immediate,
  pattern text not null default 'TAG-MMYY-NNNN' check (pattern = 'TAG-MMYY-NNNN'),
  last_number integer not null check (last_number >= 0),
  version integer not null default 1 check (version >= 1)
);
create trigger tag_format_bump_version before update on tag_format
  for each row execute function bump_version();
-- Tag numbers are compared trimmed and upper-cased (EP-15-S7).
update pieces set tag_no = upper(btrim(tag_no)) where tag_no <> upper(btrim(tag_no));
