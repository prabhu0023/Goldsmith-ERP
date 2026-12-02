-- 20261201T1905 The full consent ledger (EP-39-S1).
--
--   * consent_events.channel: the channel the consent is for; WhatsApp is the only one in v1.
--     Existing rows get 'whatsapp' from the default. Adding a column with a constant default
--     rewrites no row and fires no row trigger, so the append-only triggers stay as they are.
--   * consent_events.evidence_ref: the inbound message id of a WhatsApp reply (EP-39-S5), null
--     for every other source and for existing rows.
--   * One entry per evidence reference per shop, so a message the provider delivers twice
--     cannot write a second entry.
alter table consent_events
  add column channel text not null default 'whatsapp' constraint consent_events_channel_check check (channel = 'whatsapp'),
  add column evidence_ref text;
create unique index consent_events_evidence on consent_events (shop_id, evidence_ref) where evidence_ref is not null;
