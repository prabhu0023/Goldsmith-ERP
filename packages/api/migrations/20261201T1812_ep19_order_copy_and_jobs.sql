-- 20261201T1812 Order copies and karigar jobs (EP-19-S1, with the S8 tracker index and the S11
-- cancel-return index).
--
--   * order_copies: an optional design (EP-15-S10), the karigar's allowance copied at send
--     (decision 1a: a later change of the karigar's wastage does not alter a sent job), who
--     created it, and checks on the figures. Existing rows take the allowance of their karigar.
--   * karigar_jobs: cancelled_at (decision 2a), and an index for the tracker lanes.
--   * job_settlements: one row per job, written when its parcel is released (reconciliation B,
--     decision 4a). Weights are signed integers of 0.0001 g; there is no money column.
--   * pool_entries: a cause, so a cancelled job returns its gold once.
--   * audit_entries accept job_cancelled and job_settled.

-- (a) order_copies.
alter table order_copies
  add column design_id uuid,
  add constraint order_copies_design_id_fkey foreign key (shop_id, design_id) references designs (shop_id, id) deferrable initially immediate,
  add column allowance_bp integer,
  add column created_by uuid,
  add constraint order_copies_created_by_fkey foreign key (shop_id, created_by) references users (shop_id, id) deferrable initially immediate;
update order_copies o
   set allowance_bp = k.wastage_bp
  from karigars k
 where k.shop_id = o.shop_id and k.id = o.karigar_id;
alter table order_copies
  alter column allowance_bp set not null,
  add constraint order_copies_allowance_bp_check check (allowance_bp >= 0),
  add constraint order_copies_target_gross_units_check check (target_gross_units > 0),
  add constraint order_copies_gold_issued_units_check check (gold_issued_units >= 0),
  add constraint order_copies_tolerance_units_check check (tolerance_units >= 0),
  add constraint order_copies_qty_check check (qty >= 1);
comment on column order_copies.allowance_bp is 'basis points (70 = 0.7%), copied from the karigar at send';

-- (b) karigar_jobs.
alter table karigar_jobs add column cancelled_at timestamptz;
create index karigar_jobs_shop_status_karigar on karigar_jobs (shop_id, status, karigar_id);

-- (c) job_settlements.
create table job_settlements (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  job_id uuid not null,
  issued_units bigint not null,
  net_returned_units bigint not null,
  loss_units bigint not null,
  allowance_bp integer not null check (allowance_bp >= 0),
  allowed_loss_units bigint not null,
  flagged boolean not null,
  settled_at timestamptz not null,
  settled_by_name text not null,
  unique (job_id),
  unique (shop_id, id),
  constraint job_settlements_job_id_fkey foreign key (shop_id, job_id) references karigar_jobs (shop_id, id) deferrable initially immediate
);
comment on column job_settlements.issued_units is 'units of 0.0001 g';
comment on column job_settlements.net_returned_units is 'units of 0.0001 g';
comment on column job_settlements.loss_units is 'units of 0.0001 g';
comment on column job_settlements.allowed_loss_units is 'units of 0.0001 g';

-- (d) pool_entries: the gold of a cancelled job goes back once.
alter table pool_entries add column cause text check (cause in ('job_cancelled'));
create unique index pool_entries_one_cancel_return_per_job on pool_entries (shop_id, ref_id) where cause = 'job_cancelled';

-- (e) Audit kinds, order-safe as in 20261128T1200 (h): read the values the current constraint
-- allows and add this file's.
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
      select unnest(array['job_cancelled', 'job_settled'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
