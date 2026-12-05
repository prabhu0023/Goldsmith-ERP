-- 20261203T1655 A broadcast draft may have no audience yet (EP-34-S15 AC5).
--
--   A draft made from the ageing alert preselects no audience, so broadcasts.audience may be null
--   until someone picks one. The check that the audience is one of the stored groups or All stays
--   (a null passes a check); the send refuses a draft with no audience.
alter table broadcasts alter column audience drop not null;
