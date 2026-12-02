-- 20261202T1836_ep29_po_intake.sql: automatic PO intake (EP-29-S1, S11, S12, S14).
--
--   * inbound_messages: the channel-neutral lead-intake record, one row per provider message
--     (WhatsApp wamid; SES mail.messageId for email), so a redelivery finds the first row and its
--     lead (S1 AC3, S3 AC3). email_message_id is the email Message-ID header (null for WhatsApp):
--     a second email with the same header is its own row linked to the first by duplicate_of
--     (S12 AC1). content_hash is the SHA-256 of the normalised text, set only when there is text,
--     for the 30-minute same-sender duplicate check (S12 AC2). attachment_file_ids are StoredFile
--     codes as EP-12 keeps media_file_ids. EP-12's whatsapp_inbound_messages stays the transport
--     record.
--   * lead_fields.corrected_value / corrected_by: what staff changed a pulled-out field to, and who
--     (S1 AC5, S9).
--   * leads.broadcast_id: the broadcast a WhatsApp reply answers (S11).
--   * audit kind lead_not_an_order, order-safe as in 20261201T1851: the block reads the kinds the
--     current constraint allows and adds this file's.
create table inbound_messages (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  channel text not null check (channel in ('email', 'whatsapp')),
  provider_message_id text not null,
  email_message_id text,
  thread_id text,
  sender_phone text,
  sender_address text,
  sender_name text,
  subject text,
  received_at timestamptz not null,
  raw_text text,
  attachment_file_ids text[] not null default '{}',
  not_kept_notes text[] not null default '{}',
  content_hash text,
  lead_id uuid,
  duplicate_of uuid,
  created_at timestamptz not null default now(),
  unique (shop_id, channel, provider_message_id),
  unique (shop_id, id),
  constraint inbound_messages_sender check (sender_phone is not null or sender_address is not null),
  constraint inbound_messages_lead_id_fkey
    foreign key (shop_id, lead_id) references leads (shop_id, id) deferrable initially immediate,
  constraint inbound_messages_duplicate_of_fkey
    foreign key (shop_id, duplicate_of) references inbound_messages (shop_id, id) deferrable initially immediate
);
comment on column inbound_messages.sender_phone is 'personal data (DPDP)';
comment on column inbound_messages.sender_address is 'personal data (DPDP)';
comment on column inbound_messages.sender_name is 'personal data (DPDP)';
comment on column inbound_messages.subject is 'personal data (DPDP)';
comment on column inbound_messages.raw_text is 'personal data (DPDP)';
create index inbound_messages_email_message_id on inbound_messages (shop_id, channel, email_message_id)
  where email_message_id is not null;
create index inbound_messages_same_text on inbound_messages
  (shop_id, channel, (coalesce(sender_phone, sender_address)), content_hash, received_at);
alter table lead_fields
  add column corrected_value text,
  add column corrected_by uuid,
  add constraint lead_fields_corrected_by_fkey foreign key (shop_id, corrected_by) references users (shop_id, id)
    deferrable initially immediate;
comment on column lead_fields.corrected_value is 'personal data (DPDP)';
alter table leads
  add column broadcast_id uuid,
  add constraint leads_broadcast_id_fkey foreign key (shop_id, broadcast_id) references broadcasts (shop_id, id)
    deferrable initially immediate;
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
      select unnest(array['lead_not_an_order'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
