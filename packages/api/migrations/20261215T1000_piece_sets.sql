-- 20261215T1000 Piece sets and the set types list.
--
--   * set_types: the sixth owner-maintained list (code SET-T-001, status active or retired, sort
--     order, version; nothing is deleted). Same shape as styles and specialties. Every shop that
--     exists gets Bridal, Festival, Daily wear and Gift; the owner changes them afterwards.
--   * piece_sets: a named group of pieces with a type from set_types and its own code, SET-001,
--     made like SO-001 (code_counters). status is open or sold. A sold set names the stock-out
--     that sold it (stock_out_id) and stays on record as history; an open set names none.
--   * piece_set_pieces: the pieces of a set, in the order added. unique (shop_id, piece_id) is the
--     rule that a piece belongs to at most one set; a sold set keeps its rows as the record of
--     what was sold. position is unique within a set, and a swapped piece takes the old place.
--   * audit_entries accept set_created, set_piece_added, set_piece_removed, set_piece_swapped and
--     set_sold, and the entity type piece_set (order-safe, as in 20261203T1226: each block reads
--     the values the current constraint allows and adds these).
--   * No money fields.
create table set_types (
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
create unique index set_types_shop_name on set_types (shop_id, lower(btrim(name)));
create trigger set_types_bump_version before update on set_types
  for each row execute function bump_version();

create table piece_sets (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  name text not null check (btrim(name) <> ''),
  set_type_id uuid not null,
  status text not null default 'open' check (status in ('open', 'sold')),
  stock_out_id uuid,
  created_by_id uuid not null,
  created_at timestamptz not null default now(),
  sold_at timestamptz,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint piece_sets_set_type_id_fkey
    foreign key (shop_id, set_type_id) references set_types (shop_id, id) deferrable initially immediate,
  constraint piece_sets_stock_out_id_fkey
    foreign key (shop_id, stock_out_id) references stock_outs (shop_id, id) deferrable initially immediate,
  constraint piece_sets_created_by_id_fkey
    foreign key (shop_id, created_by_id) references users (shop_id, id) deferrable initially immediate,
  constraint piece_sets_sold_complete
    check ((status = 'sold') = (stock_out_id is not null) and (status = 'sold') = (sold_at is not null))
);
create unique index piece_sets_shop_stock_out on piece_sets (shop_id, stock_out_id) where stock_out_id is not null;
create index piece_sets_shop_status_created on piece_sets (shop_id, status, created_at desc, id);
create index piece_sets_shop_type on piece_sets (shop_id, set_type_id);
create trigger piece_sets_bump_version before update on piece_sets
  for each row execute function bump_version();

create table piece_set_pieces (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  set_id uuid not null,
  piece_id uuid not null,
  position integer not null check (position >= 0),
  added_at timestamptz not null default now(),
  primary key (set_id, piece_id),
  -- A piece is in at most one set (the set's rows stay after a sale, so a sold piece stays in its set).
  constraint piece_set_pieces_one_set_per_piece unique (shop_id, piece_id),
  constraint piece_set_pieces_position unique (set_id, position),
  constraint piece_set_pieces_set_id_fkey
    foreign key (shop_id, set_id) references piece_sets (shop_id, id) deferrable initially immediate,
  constraint piece_set_pieces_piece_id_fkey
    foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate
);

insert into set_types (shop_id, code, name, sort_order)
select s.id, 'SET-T-' || lpad(d.ord::text, 3, '0'), d.name, d.ord
  from shops s
 cross join (values (1, 'Bridal'), (2, 'Festival'), (3, 'Daily wear'), (4, 'Gift')) as d(ord, name);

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
      select unnest(array['piece_set'])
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
      select unnest(array['set_created', 'set_piece_added', 'set_piece_removed', 'set_piece_swapped', 'set_sold'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
