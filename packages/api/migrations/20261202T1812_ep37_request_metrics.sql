-- 20261202T1812 Request metrics (EP-37-S9).
--
--   * request_metrics: request counts and total duration per UTC minute, service, operation and
--     outcome (ok, refused, error), added up in memory by the api's request logger and upserted
--     once a minute. The ops:dashboard command reads it; ops-retention deletes rows older than
--     LOG_RETENTION_DAYS (S11).
--   * No actor, request id or input is stored: only counts.
--
-- No audit kind is added: metrics are operational telemetry, not business changes.
create table request_metrics (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  minute timestamptz not null,
  service text not null,
  operation text not null,
  outcome text not null check (outcome in ('ok', 'refused', 'error')),
  count integer not null check (count >= 0),
  total_ms bigint not null check (total_ms >= 0),
  primary key (shop_id, minute, service, operation, outcome)
);
create index request_metrics_minute on request_metrics (shop_id, minute);
