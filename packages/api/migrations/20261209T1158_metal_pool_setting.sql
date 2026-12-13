-- 20261209T1158 The metal pool is a shop setting, off until the owner turns it on.
--
--   While metal_pool_enabled is false a job's gold is recorded on the job but not drawn from the
--   pool (no balance check), a cancelled job and a scrapped piece post no pool entry, and the
--   owner's opening, return and adjustment entries are refused. The pool tables and any entries
--   already posted stay as they are, so turning the setting on again resumes the ledger.
alter table settings add column metal_pool_enabled boolean not null default false;
