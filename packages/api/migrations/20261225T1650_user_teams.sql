-- 20261225T1650 Teams for staff (touch estimates, FEAT-001).
--
--   * users.teams: the teams a staff member is in (order_tagging, sales, finance); several allowed.
--     A team is a setting on a staff member, not a role: the person stays staff and keeps what staff
--     do. Only the finance team (or an owner) takes pieces out of stock. Everyone starts with none.
--     Only a staff member can be in a team (a user who is not staff keeps it empty).
alter table users
  add column teams text[] not null default '{}',
  add constraint users_teams_known check (teams <@ array['order_tagging', 'sales', 'finance']::text[]),
  add constraint users_teams_staff_only check (teams = '{}' or role = 'staff');
