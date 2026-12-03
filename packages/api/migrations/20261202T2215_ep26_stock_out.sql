-- 20261202T2215 Stock-out record and seller sale count (EP-26-S1, S9).
--
--   * stock_outs names the seller and the person who recorded the sale as users rows
--     (seller_user_id, actor_user_id). The prototype seller_id (staff_members) and seller_name go.
--   * customer_id is a nullable socket: nothing writes it while the customer question (G13) is open.
--   * billing_ref, invoice_no and at are required; reference and invoice number are non-blank text.
--     No unique key and no format rule: those are open owner questions.
--   * amount_inr is untouched: a nullable money socket that stays empty while pricing is off.
--   * seller_sales_counts holds the running sale count per seller. It is a separate table because
--     users has the bump_version trigger, and a counter on users would fail an owner's open edit.
--     staff_members.sales_count stays as the legacy seed value and is copied in here.
alter table stock_outs
  add column seller_user_id uuid,
  add column actor_user_id uuid,
  add column customer_id uuid;

update stock_outs so
   set seller_user_id = u.id,
       actor_user_id = u.id
  from staff_members sm
  join users u on u.shop_id = sm.shop_id and u.code = sm.code
 where so.seller_id = sm.id
   and so.shop_id = sm.shop_id;

alter table stock_outs
  drop column seller_id,
  drop column seller_name,
  alter column seller_user_id set not null,
  alter column actor_user_id set not null,
  alter column billing_ref set not null,
  alter column at set not null,
  add constraint stock_outs_billing_ref_not_blank check (btrim(billing_ref) <> ''),
  add constraint stock_outs_invoice_no_not_blank check (btrim(invoice_no) <> ''),
  add constraint stock_outs_seller_user_id_fkey
    foreign key (shop_id, seller_user_id) references users (shop_id, id) deferrable initially immediate,
  add constraint stock_outs_actor_user_id_fkey
    foreign key (shop_id, actor_user_id) references users (shop_id, id) deferrable initially immediate,
  add constraint stock_outs_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate;

create index stock_outs_shop_at on stock_outs (shop_id, at desc);

create table seller_sales_counts (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  user_id uuid not null,
  sales_count integer not null default 0 check (sales_count >= 0),
  primary key (shop_id, user_id),
  foreign key (shop_id, user_id) references users (shop_id, id) deferrable initially immediate
);

insert into seller_sales_counts (shop_id, user_id, sales_count)
select sm.shop_id, u.id, coalesce(sm.sales_count, 0)
  from staff_members sm
  join users u on u.shop_id = sm.shop_id and u.code = sm.code;
