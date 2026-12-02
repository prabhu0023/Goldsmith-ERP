-- 20261202T1759 Client timings (EP-37-S7, S8).
--
--   * client_timings: one row per sampled report from a browser. type live_event is a live event's
--     delivery time, computed by the server against outbox_events.published_at with the report's
--     clock offset; catch_up marks an event replayed after a reconnect, kept but left out of the
--     median (S7 AC4). type screen_load is a screen's load time with its route id and device type
--     (S8). service is web or portal (karigar), role the session's role.
--   * No event content, entity id or user id is stored (S7 AC5): only the catalogue name and seq.
--
-- No audit kind is added: timings are operational telemetry, not business changes.
create table client_timings (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  at timestamptz not null,
  type text not null check (type in ('live_event', 'screen_load')),
  service text not null check (service in ('web', 'portal')),
  role text not null,
  event_name text,
  seq bigint,
  route_id text,
  value_ms integer not null check (value_ms >= 0),
  device_type text check (device_type in ('mobile', 'tablet', 'desktop')),
  catch_up boolean not null default false
);
create index client_timings_type_at on client_timings (shop_id, type, at);
