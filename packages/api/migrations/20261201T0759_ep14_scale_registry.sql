-- 20261201T0759 Scale registry (EP-14-S1, S9).
--
--   * scales: status (active | retired), counter_key (S8 fills it), created_at, retired_at and
--     version (raised by bump_version, EP-02-S14). Readability and capacity must be above zero.
--     Both stay integers of 0.0001 g. G10 is decided: the match ceiling is a whole count of
--     0.00005 g half-steps (the sum of the readability units of every weighing); it is computed,
--     never stored, so no column is added for it.
--   * user_scale_preference: the scale a user picked last and the session that picked it (S9).
--     The read returns it only while that session is live, so sign-out and expiry clear it.
--   * sessions gets unique (shop_id, id), so the preference's session key matches shop_id like
--     every other reference between shop tables (0011).
--
-- D9 is decided: weights are typed by hand, so no model, port or serial number columns.
-- No audit kinds are added: scale changes and their audit entries are EP-14-S3 to S8 and S12.
alter table scales
  add column status text not null default 'active' check (status in ('active', 'retired')),
  add column counter_key text,
  add column created_at timestamptz not null default now(),
  add column retired_at timestamptz,
  add column version integer not null default 1,
  add constraint scales_readability_positive check (readability_units > 0),
  add constraint scales_capacity_positive check (capacity_units > 0);

create trigger scales_bump_version
  before update on scales
  for each row execute function bump_version();

alter table sessions add constraint sessions_shop_id_id_key unique (shop_id, id);

create table user_scale_preference (
  shop_id uuid not null references shops(id) deferrable initially immediate,
  user_id uuid primary key,
  scale_id uuid not null,
  session_id uuid not null,
  updated_at timestamptz not null default now(),
  constraint user_scale_preference_user_fkey
    foreign key (shop_id, user_id) references users (shop_id, id) deferrable initially immediate,
  constraint user_scale_preference_scale_fkey
    foreign key (shop_id, scale_id) references scales (shop_id, id) deferrable initially immediate,
  constraint user_scale_preference_session_fkey
    foreign key (shop_id, session_id) references sessions (shop_id, id) deferrable initially immediate
);
