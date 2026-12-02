-- 20261201T1851 WhatsApp integration (EP-12-S1, S2, S3, S4, S7, S9, S11).
--
--   * whatsapp_sender_identities: the sender numbers from WHATSAPP_SENDERS, upserted at start by
--     provider account reference (Meta phone number id) (S1 AC5). No credential is stored.
--   * whatsapp_templates: one per shop and Meta template name (S2). status changes only from
--     provider status updates. secret_variables holds the 1-based positions whose values are
--     secret (S11); a secret value is never stored, only its reference.
--   * whatsapp_outbound_messages: one row per send (S3, S4). code is the human id (WA-2026-00042).
--     A session message has no template. idempotency_key is unique per shop among rows that did
--     not fail, so a repeat of a sent key finds the first row (S3 AC5) and a retry after a failure
--     adds a new row (S12 AC2). variables hold plain values and, for a secret, { "ref": … } only.
--   * whatsapp_inbound_messages: one row per provider message id (S7); window_ends_at is when the
--     conversation window opened by this message closes (S4).
--   * audit kinds whatsapp_template_registered and whatsapp_template_status_changed and the entity
--     type whatsapp_template, order-safe as in 20261128T1200: each block reads the values the
--     current constraint allows and adds this file's.
create table whatsapp_sender_identities (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  display_name text not null check (btrim(display_name) <> ''),
  phone_e164 text not null,
  provider_account_ref text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, provider_account_ref),
  unique (shop_id, display_name),
  unique (shop_id, id)
);
create table whatsapp_templates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  name text not null check (name ~ '^[a-z0-9_]+$'),
  purpose text not null check (purpose in ('edit_token', 'alert', 'wish', 'broadcast', 'catalogue')),
  language text not null,
  body text not null check (btrim(body) <> ''),
  secret_variables integer[] not null default '{}',
  provider_template_id text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  rejection_reason text,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, name),
  unique (shop_id, id)
);
create trigger whatsapp_templates_bump_version
  before update on whatsapp_templates
  for each row execute function bump_version();
create unique index whatsapp_templates_provider_template_id on whatsapp_templates (shop_id, provider_template_id)
  where provider_template_id is not null;
create table whatsapp_outbound_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  recipient_type text not null check (recipient_type in ('user', 'customer')),
  recipient_user_id uuid,
  recipient_customer_id uuid,
  recipient_phone text not null,
  sender_identity_id uuid not null,
  template_id uuid,
  session boolean not null,
  variables jsonb not null default '[]',
  session_text text,
  provider_message_id text,
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'read', 'failed')),
  failure_reason text,
  created_at timestamptz not null,
  sent_at timestamptz,
  delivered_at timestamptz,
  read_at timestamptz,
  source_kind text check (source_kind in ('notification', 'broadcast', 'wish', 'edit_token', 'catalogue', 'reply')),
  source_id text,
  requested_by_user_id uuid,
  idempotency_key text,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint whatsapp_outbound_session_has_no_template check (session = (template_id is null)),
  constraint whatsapp_outbound_recipient check (
    (recipient_type = 'user' and recipient_user_id is not null and recipient_customer_id is null)
    or (recipient_type = 'customer' and recipient_customer_id is not null and recipient_user_id is null)
  ),
  constraint whatsapp_outbound_messages_recipient_user_id_fkey
    foreign key (shop_id, recipient_user_id) references users (shop_id, id) deferrable initially immediate,
  constraint whatsapp_outbound_messages_recipient_customer_id_fkey
    foreign key (shop_id, recipient_customer_id) references customers (shop_id, id) deferrable initially immediate,
  constraint whatsapp_outbound_messages_sender_identity_id_fkey
    foreign key (shop_id, sender_identity_id) references whatsapp_sender_identities (shop_id, id) deferrable initially immediate,
  constraint whatsapp_outbound_messages_template_id_fkey
    foreign key (shop_id, template_id) references whatsapp_templates (shop_id, id) deferrable initially immediate,
  constraint whatsapp_outbound_messages_requested_by_user_id_fkey
    foreign key (shop_id, requested_by_user_id) references users (shop_id, id) deferrable initially immediate
);
comment on column whatsapp_outbound_messages.recipient_phone is 'personal data (DPDP)';
comment on column whatsapp_outbound_messages.variables is 'personal data (DPDP)';
comment on column whatsapp_outbound_messages.session_text is 'personal data (DPDP)';
create trigger whatsapp_outbound_messages_bump_version
  before update on whatsapp_outbound_messages
  for each row execute function bump_version();
create unique index whatsapp_outbound_messages_provider_message_id on whatsapp_outbound_messages (shop_id, provider_message_id)
  where provider_message_id is not null;
create unique index whatsapp_outbound_messages_idempotency_key on whatsapp_outbound_messages (shop_id, idempotency_key)
  where idempotency_key is not null and status <> 'failed';
create index whatsapp_outbound_messages_source on whatsapp_outbound_messages (shop_id, source_kind, source_id);
create table whatsapp_inbound_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  provider_message_id text not null,
  sender_phone text not null,
  text text,
  media_file_ids text[] not null default '{}',
  received_at timestamptz not null,
  window_ends_at timestamptz not null,
  replied_to_outbound_id uuid,
  handed_to_lead_code text,
  opt_out boolean not null default false,
  processed_at timestamptz,
  dedupe_key text not null,
  unique (shop_id, provider_message_id),
  unique (shop_id, dedupe_key),
  unique (shop_id, id),
  constraint whatsapp_inbound_messages_replied_to_outbound_id_fkey
    foreign key (shop_id, replied_to_outbound_id) references whatsapp_outbound_messages (shop_id, id)
    deferrable initially immediate
);
comment on column whatsapp_inbound_messages.sender_phone is 'personal data (DPDP)';
comment on column whatsapp_inbound_messages.text is 'personal data (DPDP)';
create index whatsapp_inbound_messages_window on whatsapp_inbound_messages (shop_id, sender_phone, window_ends_at desc);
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
      select unnest(array['whatsapp_template'])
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
      select unnest(array['whatsapp_template_registered', 'whatsapp_template_status_changed'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
