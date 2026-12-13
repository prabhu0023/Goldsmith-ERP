-- 20261213T1100 Who may do the QC check (EP-21-S8, BR-21-6 changed by the owner).
--
--   * users.can_qc: the owner switches it on for a staff member who does the quality check. It is
--     not a role: that person is still staff and keeps what staff do (tagging included). The owner
--     always may check, whatever this says. Everyone starts with it off. Only a staff member can have
--     it on (a user who is not staff keeps it false).
alter table users
  add column can_qc boolean not null default false,
  add constraint users_can_qc_staff_only check (not can_qc or role = 'staff');
