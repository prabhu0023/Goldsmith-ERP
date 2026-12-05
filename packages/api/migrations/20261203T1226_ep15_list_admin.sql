-- 20261203T1226 Owner list maintenance audit and piece inclusions (EP-15-S3, S9, S12).
--
--   * audit_entries accept reference_entry_added, reference_entry_renamed,
--     reference_entry_reordered, reference_entry_retired and reference_entry_reactivated, and
--     the entity type reference_list (the entity id is the entry's code: CAT-007, PUR-002).
--   * piece_inclusions: the itemised inclusions of a piece, in stored position order. Each row
--     points at an inclusion type, holds its words, the gram figure in units of 0.0001 g and, for
--     a type weighed in carats, the carat figure in thousandths of a carat beside it. The
--     database converts nothing between the two (EP-15 section 17: the conversion is an open
--     question). No money fields.
--
-- Order-safe: the kind and entity-type checks are read from the current constraints and
-- recreated with this file's values added, so another lane's migration is kept.
create table piece_inclusions (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  piece_id uuid not null,
  position integer not null check (position >= 0),
  inclusion_type_id uuid not null,
  label text not null check (btrim(label) <> ''),
  -- Units of 0.0001 g.
  weight_units bigint not null check (weight_units >= 0),
  -- Thousandths of a carat; set only for a type whose unit is ct (checked by the server).
  carat_units bigint check (carat_units is null or carat_units >= 0),
  primary key (piece_id, position),
  constraint piece_inclusions_piece_id_fkey foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate,
  constraint piece_inclusions_type_fkey foreign key (shop_id, inclusion_type_id) references inclusion_types (shop_id, id) deferrable initially immediate
);
comment on column piece_inclusions.weight_units is 'units of 0.0001 g';
comment on column piece_inclusions.carat_units is 'units of 0.001 ct';
create index piece_inclusions_shop_type on piece_inclusions (shop_id, inclusion_type_id);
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
      select unnest(array['reference_list'])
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
      select unnest(array[
        'reference_entry_added', 'reference_entry_renamed', 'reference_entry_reordered',
        'reference_entry_retired', 'reference_entry_reactivated'
      ])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
