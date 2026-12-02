-- 20261201T1857 One shared rate-limit counter store (EP-39-S2, S3).
--
--   * rate_limit_counters: fixed-window request counters for the sign-in and reset limits
--     (buckets `sign_in:phone:<hmac>`, `reset:device:<hmac>`, unchanged from EP-04-S9) and the
--     general per-user and per-address API limit (`general:user:<id>`, `general:address:<hmac>`).
--     Shared by every api instance through the database. expires_at is the end of the window, so
--     the rate-counter-cleanup job can delete finished windows.
--   * shop_id is the installation shop (D7), like every business table.
--   * auth_rate_counters stays in place, unused (dropping it is FU-109), so no other lane's
--     migration that names it breaks.
create table rate_limit_counters (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  bucket text not null,
  window_start timestamptz not null,
  hits integer not null,
  expires_at timestamptz not null,
  primary key (shop_id, bucket, window_start)
);
create index rate_limit_counters_expires on rate_limit_counters (expires_at);
