-- 20261202T1826 Wishes (EP-33-S1, S2 indexes).
--
--   * wishes: one row per customer, occasion and year (S1 AC1). The existing kind column is the
--     occasion. New columns hold the sender, the template version used, the queue and send times,
--     the provider message id and the delivery status. Rows written before this file are history
--     that was already sent: occasion_year is the Asia/Kolkata year of at and delivery_status is
--     'sent'.
--   * wish_templates: one row per shop, occasion and version (S1 AC2). Version 1 of each occasion
--     is seeded for every shop and for every new shop. provider_template_name is the Meta template
--     name (wish_birthday, wish_anniversary, then wish_<occasion>_v<n>).
--   * whatsapp_sender_identities: up to two wish sender slots, the owner's wish display name, an
--     active switch and one default (S1 AC3). display_name stays the EP-12 name from config.
--     linked_user_id is stored but not settable yet (G20 open). version guards stale saves.
--   * customers: month-and-day indexes on dob and anniversary for the daily due list (S2).
--   * audit kinds wish_sent, wish_template_changed, wish_sender_changed and the entity types
--     wish_template and wish_sender, order-safe as in 20261128T1200: each block reads the values
--     the current constraint allows and adds this file's.
create table wish_templates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  occasion text not null check (occasion in ('birthday', 'anniversary')),
  text text not null check (btrim(text) <> ''),
  version integer not null check (version >= 1),
  provider_template_name text not null check (provider_template_name ~ '^[a-z0-9_]+$'),
  edited_by uuid,
  edited_at timestamptz not null default now(),
  unique (shop_id, occasion, version),
  unique (shop_id, id),
  constraint wish_templates_edited_by_fkey
    foreign key (shop_id, edited_by) references users (shop_id, id) deferrable initially immediate
);
create function seed_wish_templates(shop uuid) returns void
language sql as $$
  insert into wish_templates (shop_id, occasion, text, version, provider_template_name, edited_by)
  values
    (shop, 'birthday',
      'Happy birthday {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit — we would love to show you something special.',
      1, 'wish_birthday', null),
    (shop, 'anniversary',
      'Happy anniversary {name}! Warm wishes from all of us at Jai Gulab Dev. Do visit, we would love to show you something special.',
      1, 'wish_anniversary', null)
  on conflict (shop_id, occasion, version) do nothing;
$$;
create function wish_templates_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform seed_wish_templates(new.id);
  return null;
end;
$$;
create trigger wish_templates_for_new_shop
  after insert on shops
  for each row execute function wish_templates_for_new_shop();
select seed_wish_templates(id) from shops;
alter table whatsapp_sender_identities
  add column linked_user_id uuid,
  add column active boolean not null default true,
  add column wish_sender_slot smallint check (wish_sender_slot in (1, 2)),
  add column wish_display_name text check (wish_display_name is null or btrim(wish_display_name) <> ''),
  add column wish_default boolean not null default false,
  add column version integer not null default 1 check (version >= 1),
  add constraint whatsapp_sender_identities_wish_default_has_slot check (not wish_default or wish_sender_slot is not null),
  add constraint whatsapp_sender_identities_wish_sender_slot unique (shop_id, wish_sender_slot),
  add constraint whatsapp_sender_identities_linked_user_id_fkey
    foreign key (shop_id, linked_user_id) references users (shop_id, id) deferrable initially immediate;
create unique index whatsapp_sender_identities_wish_default on whatsapp_sender_identities (shop_id) where wish_default;
create trigger whatsapp_sender_identities_bump_version
  before update on whatsapp_sender_identities
  for each row execute function bump_version();
alter table wishes
  add column occasion_year integer,
  add column sender_identity_id uuid,
  add column template_id uuid,
  add column template_version integer,
  add column queued_at timestamptz,
  add column sent_at timestamptz,
  add column provider_message_id text,
  add column delivery_status text not null default 'queued'
    check (delivery_status in ('queued', 'sent', 'delivered', 'failed')),
  add column failure_reason text,
  add column sent_by_user_id uuid;
update wishes
   set occasion_year = extract(year from (coalesce(at, now()) at time zone 'Asia/Kolkata'))::int,
       queued_at = coalesce(at, now()),
       sent_at = at,
       delivery_status = 'sent';
alter table wishes
  alter column occasion_year set not null,
  alter column queued_at set not null,
  alter column queued_at set default now(),
  add constraint wishes_one_per_year unique (shop_id, customer_id, kind, occasion_year),
  add constraint wishes_sender_identity_id_fkey
    foreign key (shop_id, sender_identity_id) references whatsapp_sender_identities (shop_id, id)
    deferrable initially immediate,
  add constraint wishes_template_id_fkey
    foreign key (shop_id, template_id) references wish_templates (shop_id, id) deferrable initially immediate,
  add constraint wishes_sent_by_user_id_fkey
    foreign key (shop_id, sent_by_user_id) references users (shop_id, id) deferrable initially immediate;
create unique index wishes_provider_message_id on wishes (shop_id, provider_message_id)
  where provider_message_id is not null;
create index wishes_queued_at on wishes (shop_id, queued_at);
create index customers_dob_month_day
  on customers (shop_id, (extract(month from dob)::int), (extract(day from dob)::int))
  where dob is not null;
create index customers_anniversary_month_day
  on customers (shop_id, (extract(month from anniversary)::int), (extract(day from anniversary)::int))
  where anniversary is not null;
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
      select unnest(array['wish_template', 'wish_sender'])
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
      select unnest(array['wish_sent', 'wish_template_changed', 'wish_sender_changed'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
