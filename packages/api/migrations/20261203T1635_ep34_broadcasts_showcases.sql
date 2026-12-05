-- 20261203T1635 Broadcasts, templates and showcases (EP-34-S1).
--
--   * broadcast_templates: the fixed, approved message texts (Option A: the text is not edited by
--     staff). One row per shop and code: festive, new, blank and showcase. showcase is not in the
--     picker (picker = false) and serves the catalogue share (purpose catalogue). The Meta
--     template names are provider_template_name (the text alone) and provider_template_name_with_pieces
--     (the text and a link to the pieces). Seeded for every shop and for every new shop, as in
--     20261202T1826_ep33_wishes.sql. Approval is not stored here: it is read from whatsapp_templates.
--   * showcases and showcase_pieces: the pieces shown to one customer or an audience group and,
--     later, through a public link. public_link_token_hash holds the SHA-256 of the link token;
--     the token itself is derived from the server secret and the link_seq counter and is never
--     stored. No price, amount or value column.
--   * broadcasts: the draft, schedule and send state (status, template, showcase, counts, version).
--     Rows written before this file are history that was already sent: status is 'sent' and
--     sent_at is at. Every new column is nullable or has a default, so the EP-29 rows that hold
--     (shop_id, code, audience, message) still insert.
--   * broadcast_recipients: provider message id, send status, skip reason, delivered, opened and
--     replied times, and the lead a reply became. The unique (broadcast_id, customer_id) stays.
--   * leads.showcase_id: the showcase a WhatsApp reply answers.
--   * audit kinds broadcast_scheduled, showcase_sent, showcase_link_created, showcase_link_revoked
--     and the entity type showcase, order-safe as in 20261202T1826: each block reads the values
--     the current constraint allows and adds this file's.
create table broadcast_templates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null check (code ~ '^[a-z_]+$'),
  label text not null check (btrim(label) <> ''),
  text text not null,
  picker boolean not null default true,
  purpose text not null check (purpose in ('broadcast', 'catalogue')),
  provider_template_name text check (provider_template_name is null or provider_template_name ~ '^[a-z0-9_]+$'),
  provider_template_name_with_pieces text
    check (provider_template_name_with_pieces is null or provider_template_name_with_pieces ~ '^[a-z0-9_]+$'),
  unique (shop_id, code),
  unique (shop_id, id)
);
create function seed_broadcast_templates(shop uuid) returns void
language sql as $$
  insert into broadcast_templates
    (shop_id, code, label, text, picker, purpose, provider_template_name, provider_template_name_with_pieces)
  values
    (shop, 'festive', 'Festive preview',
      'Namaste {name}, our Deepavali bridal collection is now in the showroom. A few antique Kundan pieces this year. Come and see them whenever you are free.',
      true, 'broadcast', 'broadcast_festive', 'broadcast_festive_pieces'),
    (shop, 'new', 'New arrivals',
      'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.',
      true, 'broadcast', 'broadcast_new', 'broadcast_new_pieces'),
    (shop, 'blank', 'Blank', '', true, 'broadcast', null, null),
    (shop, 'showcase', 'Showcase',
      'Namaste {name}, here are a few pieces we thought you would like to see. Come and see them at the showroom.',
      false, 'catalogue', null, 'broadcast_showcase_pieces')
  on conflict (shop_id, code) do nothing;
$$;
create function broadcast_templates_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform seed_broadcast_templates(new.id);
  return null;
end;
$$;
create trigger broadcast_templates_for_new_shop
  after insert on shops
  for each row execute function broadcast_templates_for_new_shop();
select seed_broadcast_templates(id) from shops;
create table showcases (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  created_by_user_id uuid,
  created_at timestamptz not null default now(),
  audience_group text check (audience_group in ('VIP Bridal', 'High net worth', 'Regular', 'Wholesale', 'All')),
  customer_id uuid,
  public_link_token_hash text,
  link_seq integer not null default 0 check (link_seq >= 0),
  link_expires_at timestamptz,
  revoked_at timestamptz,
  sent_at timestamptz,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  unique (shop_id, public_link_token_hash),
  constraint showcases_one_audience check (audience_group is null or customer_id is null),
  constraint showcases_created_by_user_id_fkey
    foreign key (shop_id, created_by_user_id) references users (shop_id, id) deferrable initially immediate,
  constraint showcases_customer_id_fkey
    foreign key (shop_id, customer_id) references customers (shop_id, id) deferrable initially immediate
);
create trigger showcases_bump_version
  before update on showcases
  for each row execute function bump_version();
create table showcase_pieces (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  showcase_id uuid not null,
  piece_id uuid not null,
  position integer not null,
  unique (showcase_id, position),
  constraint showcase_pieces_showcase_id_fkey
    foreign key (shop_id, showcase_id) references showcases (shop_id, id) deferrable initially immediate,
  constraint showcase_pieces_piece_id_fkey
    foreign key (shop_id, piece_id) references pieces (shop_id, id) deferrable initially immediate
);
alter table broadcasts
  add column created_by_user_id uuid,
  add column audience_filters jsonb not null default '[]',
  add column template_id uuid,
  add column showcase_id uuid,
  add column status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'sending', 'sent', 'failed')),
  add column scheduled_for timestamptz,
  add column sent_at timestamptz,
  add column recipient_count integer check (recipient_count is null or recipient_count >= 0),
  add column skipped_count integer check (skipped_count is null or skipped_count >= 0),
  add column version integer not null default 1 check (version >= 1),
  add constraint broadcasts_created_by_user_id_fkey
    foreign key (shop_id, created_by_user_id) references users (shop_id, id) deferrable initially immediate,
  add constraint broadcasts_template_id_fkey
    foreign key (shop_id, template_id) references broadcast_templates (shop_id, id) deferrable initially immediate,
  add constraint broadcasts_showcase_id_fkey
    foreign key (shop_id, showcase_id) references showcases (shop_id, id) deferrable initially immediate;
update broadcasts set status = 'sent', sent_at = at where at is not null;
create trigger broadcasts_bump_version
  before update on broadcasts
  for each row execute function bump_version();
alter table broadcast_recipients
  add column provider_message_id text,
  add column send_status text not null default 'queued'
    check (send_status in ('queued', 'sent', 'delivered', 'read', 'failed', 'skipped')),
  add column skip_reason text,
  add column delivered_at timestamptz,
  add column opened_at timestamptz,
  add column replied_at timestamptz,
  add column lead_id uuid,
  add constraint broadcast_recipients_lead_id_fkey
    foreign key (shop_id, lead_id) references leads (shop_id, id) deferrable initially immediate;
create unique index broadcast_recipients_provider_message_id on broadcast_recipients (shop_id, provider_message_id)
  where provider_message_id is not null;
alter table leads
  add column showcase_id uuid,
  add constraint leads_showcase_id_fkey
    foreign key (shop_id, showcase_id) references showcases (shop_id, id) deferrable initially immediate;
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
      select 'showcase'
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
      select unnest(array['broadcast_scheduled', 'showcase_sent', 'showcase_link_created', 'showcase_link_revoked'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
