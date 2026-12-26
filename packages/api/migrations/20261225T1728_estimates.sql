-- 20261225T1728_estimates.sql: forward-only migration. Touch-based wholesale estimates (FEAT-003).
--   * estimates is the estimate (code EST-YYYY-NNN, a customer, a status pending / approved / sold). A sold
--     estimate names its stock-out and no other does: estimates_shop_stock_out is the database guarantee that
--     one stock-out (one invoice number) belongs to one estimate only.
--   * estimate_lines is one line per piece with every figure as it was when the estimate was made (touch,
--     add-on, charged touch, weights, fine gold, the stone rows with their rates and amounts, the hallmark
--     charge), so later edits to the customer or the lists never change an estimate. Weights are units of
--     0.0001 g and money is paise.
--   * estimate_approvals is the approval record (code EA-YYYY-NNN), at most one per estimate.
--   * audit kinds estimate_created, estimate_approved, estimate_sold and entity type estimate (order-safe, as in
--     20261214T1000: the allowed values are read and the new ones are added).
create table estimates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  customer_id uuid not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'sold')),
  note text,
  created_by uuid not null,
  created_at timestamptz not null,
  stock_out_id uuid,
  sold_at timestamptz,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  check ((status = 'sold') = (stock_out_id is not null)),
  check ((status = 'sold') = (sold_at is not null)),
  constraint estimates_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint estimates_created_by_fkey
    foreign key (shop_id, created_by) references users (shop_id, id) deferrable initially immediate,
  constraint estimates_stock_out_id_fkey
    foreign key (shop_id, stock_out_id) references stock_outs (shop_id, id) deferrable initially immediate
);
create trigger estimates_bump_version
  before update on estimates
  for each row execute function bump_version();
create unique index estimates_shop_stock_out on estimates (shop_id, stock_out_id) where stock_out_id is not null;
create index estimates_shop_created on estimates (shop_id, created_at desc, id desc);
create index estimates_customer on estimates (shop_id, customer_id);
create table estimate_lines (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  estimate_id uuid not null,
  piece_id uuid not null,
  position integer not null check (position >= 0),
  tag_no text not null,
  name text not null,
  category_name text,
  huid text,
  purity_label text not null,
  -- Units of 0.0001 g.
  gross_units bigint not null check (gross_units >= 0),
  stone_units bigint not null check (stone_units >= 0),
  net_units bigint not null,
  -- Basis points of a percent: 91.6 is 9160, a 7.4 add-on is 740.
  touch_bp integer not null,
  add_on_bp integer not null,
  add_on_source text not null check (add_on_source in ('customer', 'none')),
  charged_bp integer not null,
  -- Fine gold, units of 0.0001 g.
  fine_units bigint not null,
  -- One object per stone type used: type name, weight units, rate paise per gram, amount paise.
  stones jsonb not null default '[]'::jsonb,
  stone_amount_paise bigint not null check (stone_amount_paise >= 0),
  hallmark_paise bigint not null check (hallmark_paise >= 0),
  unique (estimate_id, position),
  unique (estimate_id, piece_id),
  constraint estimate_lines_estimate_id_fkey
    foreign key (shop_id, estimate_id) references estimates (shop_id, id) deferrable initially immediate,
  constraint estimate_lines_piece_id_fkey
    foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate
);
create index estimate_lines_piece on estimate_lines (shop_id, piece_id);
create table estimate_approvals (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  estimate_id uuid not null,
  approved_by uuid not null,
  approved_at timestamptz not null,
  unique (shop_id, code),
  unique (shop_id, id),
  unique (estimate_id),
  constraint estimate_approvals_estimate_id_fkey
    foreign key (shop_id, estimate_id) references estimates (shop_id, id) deferrable initially immediate,
  constraint estimate_approvals_approved_by_fkey
    foreign key (shop_id, approved_by) references users (shop_id, id) deferrable initially immediate
);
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
      select unnest(array['estimate'])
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
      select unnest(array['estimate_created', 'estimate_approved', 'estimate_sold'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
