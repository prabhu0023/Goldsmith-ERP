-- 20261202T1741 Operational alerts (EP-37-S4, S5, S6, S10; FU-018).
--
--   * ops_alerts: one row per alert raised to the developer (failed sends, failed or missed jobs,
--     uptime, backups). code is the human id (AL-2026-00042). Repeats of the same group_key while
--     group_until is ahead and the alert is open add to count instead of a new row (S5 AC3, S6 AC4).
--     Acknowledge is one-way, open to acknowledged, by the alerts:ack command (S10). No contract
--     operation reads or changes this table. No phone, address, token or message text is stored.
--   * notification template ops_alert: the owner's in-app notice for a failed edit-token send and
--     missed 9 am wishes. Added for every shop now and, through its own trigger, for every new shop;
--     EP-11's seed_notification_templates is left as it is, so other lanes cannot conflict with it.
--
-- No audit kind is added: alerts are operational, not business changes (EP-37-S10).
create table ops_alerts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  kind text not null check (kind ~ '^[a-z_]+$'),
  subject text not null,
  severity text not null check (severity in ('high', 'normal')),
  message text not null,
  error_code text,
  ref text,
  count integer not null default 1 check (count >= 1),
  group_key text not null,
  group_until timestamptz not null,
  first_at timestamptz not null,
  last_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'acknowledged', 'resolved')),
  acknowledged_by text,
  acknowledged_at timestamptz,
  resolved_at timestamptz,
  last_sent_at timestamptz,
  send_count integer not null default 0 check (send_count >= 0),
  unique (shop_id, code)
);
create index ops_alerts_group on ops_alerts (shop_id, group_key, status);
create index ops_alerts_last_at on ops_alerts (shop_id, last_at desc, id desc);

create function ops_alert_template_for(shop uuid) returns void
language sql as $$
  insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
  values (shop, 'ops_alert', 'info', null, '{subject}: {message}', null, null)
  on conflict (shop_id, kind) do nothing;
$$;
create function ops_alert_template_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform ops_alert_template_for(new.id);
  return null;
end;
$$;
create trigger ops_alert_template_for_new_shop
  after insert on shops
  for each row execute function ops_alert_template_for_new_shop();
select ops_alert_template_for(id) from shops;
