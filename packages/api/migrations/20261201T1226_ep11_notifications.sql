-- 20261201T1226 Notifications engine (EP-11-S1, S2, S7, S9, S13).
--
--   * notification_templates: one per shop and kind, with its group, text (named {variables}),
--     optional email subject and second line, and the Meta WhatsApp template name (null = the kind
--     is not sent by WhatsApp). Seeded by seed_notification_templates(shop) for every shop now and,
--     through its own trigger, for every new shop (create_shop_defaults is left as it is, so other
--     lanes' migrations cannot conflict with this one).
--   * notifications: one row per recipient per channel. dedupe_key (source, recipient, channel) is
--     unique per shop, so a redelivered event creates nothing (S1 AC2, AC3). code is the human id
--     (NT-2026-00042); the uuid never leaves the server. No phone, email address, link or token is
--     stored: they are read at send time.
--   * lead_escalations: one per lead (S7), escalated set once the owner was told.
--   * settings: lead_escalation_minutes (answered: 4 hours), and the owner's per-role channel
--     choice for staff and karigar notices (answered: app only by default).
--   * outbox_events: notified_at marks a row the notification consumer has handled; rows already
--     there are marked now, so history is not replayed.
--
-- No audit kind is added: notifications are not audited (epic section 13).

create table notification_templates (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  kind text not null check (kind ~ '^[a-z_]+$'),
  notice_group text not null check (notice_group in ('signature', 'stopped', 'late', 'info')),
  subject text,
  text text not null check (btrim(text) <> ''),
  body text,
  whatsapp_template_ref text,
  unique (shop_id, kind),
  unique (shop_id, id)
);

create function seed_notification_templates(shop uuid) returns void
language sql as $$
  insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
  values
    (shop, 'parcel_mismatch', 'signature', null, '{batchId} will not weigh up · {shortMg} mg short',
      '{karigarName} · {actualG} g vs {expectedG} g expected', 'jgd_parcel_mismatch'),
    (shop, 'parcel_problem', 'stopped', null, '{raisedByName} stopped {batchId}: {note}', null, 'jgd_parcel_problem'),
    (shop, 'job_stopped', 'stopped', null, '{karigarName} stopped job {jobId}: {note}', null, 'jgd_job_stopped'),
    (shop, 'edit_proposed', 'signature', null, '{proposerName} proposed changing {field} on {tagNo}: {before} → {after}', null,
      'jgd_edit_proposed'),
    (shop, 'scrap_requested', 'signature', null, '{requestedByName} asks to scrap {tagNo}', null, 'jgd_scrap_requested'),
    (shop, 'lead_late', 'late', null, '{leadTitle} ({leadId}) passed its {slaHours}-hour timer', null, 'jgd_lead_late'),
    (shop, 'lead_new', 'info', null, 'New lead: {leadTitle} ({leadId})', null, null),
    (shop, 'job_status_changed', 'info', null, 'Job {jobId} ({pieceName}) is now {status}', null, null),
    (shop, 'job_overdue_reminder', 'late', null, 'Job {jobId} ({pieceName}) was due {dueDate} · {overdueDays} days over', null,
      'jgd_job_overdue'),
    (shop, 'job_overdue', 'late', null, '{karigarName}: job {jobId} {overdueDays} days over · reminded automatically', null,
      'jgd_job_overdue_owner'),
    (shop, 'account_activation', 'info', 'Set your JGD password', 'Set your JGD password', null, null),
    (shop, 'password_reset', 'info', 'Reset your JGD password', 'Reset your JGD password', null, null)
  on conflict (shop_id, kind) do nothing;
$$;

create function notification_templates_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform seed_notification_templates(new.id);
  return null;
end;
$$;

create trigger notification_templates_for_new_shop
  after insert on shops
  for each row execute function notification_templates_for_new_shop();

select seed_notification_templates(id) from shops;

create table notifications (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  recipient_user_id uuid not null,
  kind text not null,
  notice_group text not null check (notice_group in ('signature', 'stopped', 'late', 'info')),
  source_event_name text not null,
  -- The outbox row id, 'escalate:<lead id>' or 'link:<password link id>'.
  source_key text not null,
  entity_type text,
  entity_id text,
  template_id uuid not null,
  variables jsonb not null default '{}',
  channel text not null check (channel in ('app', 'whatsapp', 'email')),
  status text not null default 'queued' check (status in ('queued', 'sent', 'delivered', 'read', 'failed')),
  created_at timestamptz not null,
  sent_at timestamptz,
  read_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  last_error text,
  provider_message_id text,
  dedupe_key text not null,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, dedupe_key),
  constraint notifications_recipient_user_id_fkey
    foreign key (shop_id, recipient_user_id) references users (shop_id, id) deferrable initially immediate,
  constraint notifications_template_id_fkey
    foreign key (shop_id, template_id) references notification_templates (shop_id, id) deferrable initially immediate
);

create trigger notifications_bump_version
  before update on notifications
  for each row execute function bump_version();

create index notifications_recipient_created on notifications (shop_id, recipient_user_id, created_at desc, id desc);
create index notifications_source on notifications (shop_id, source_key, recipient_user_id);
create unique index notifications_provider_message_id on notifications (shop_id, provider_message_id)
  where provider_message_id is not null;

create table lead_escalations (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  lead_id uuid not null,
  source_key text not null,
  escalate_at timestamptz not null,
  escalated boolean not null default false,
  created_at timestamptz not null,
  unique (shop_id, lead_id),
  constraint lead_escalations_lead_id_fkey
    foreign key (shop_id, lead_id) references leads (shop_id, id) deferrable initially immediate
);

alter table settings
  add column lead_escalation_minutes integer not null default 240 check (lead_escalation_minutes > 0),
  add column staff_notify_whatsapp boolean not null default false,
  add column staff_notify_app boolean not null default true,
  add column staff_notify_email boolean not null default false,
  add column karigar_notify_whatsapp boolean not null default false,
  add column karigar_notify_app boolean not null default true,
  add column karigar_notify_email boolean not null default false;

alter table outbox_events
  add column notified_at timestamptz,
  add column notify_attempts integer not null default 0 check (notify_attempts >= 0);

update outbox_events set notified_at = created_at;

create index outbox_events_unnotified on outbox_events (insert_order) where notified_at is null;
