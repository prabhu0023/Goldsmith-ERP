-- 20261202T1148_ep28_leads.sql: leads for manual intake and the inbox (EP-28-S1).
--
-- A lead links to the customer the server matched by phone (nullable), and records who took it
-- as a user of the same shop (was a free-text name) and when. A lost lead must say why. The SLA
-- limit in force when the lead arrived is kept on the row (the due time itself follows the
-- current setting, EP-10-S5). Photos use the EP-09 attachments table (owner_type 'lead', role
-- 'reference'); no separate lead_attachments table. No expired state (G25: no automatic expiry).
alter table leads
  add column customer_id uuid,
  add constraint leads_customer_id_fkey foreign key (shop_id, customer_id) references customers (shop_id, id)
    deferrable initially immediate;
comment on column leads.customer_id is 'the customer matched by phone; lets an erasure reach the lead (EP-17-S13)';

alter table leads
  add column taken_by uuid,
  add constraint leads_taken_by_fkey foreign key (shop_id, taken_by) references users (shop_id, id)
    deferrable initially immediate;
update leads l
   set taken_by = (
     select u.id from users u
      where u.shop_id = l.shop_id and u.name = l.taken_by_name
      order by u.id
      limit 1)
 where l.taken_by_name is not null;
alter table leads drop column taken_by_name;

alter table leads add column taken_at timestamptz;
update leads set taken_at = arrived_at where state = 'being_worked' and taken_by is not null;

alter table leads add column lost_reason text;
update leads set lost_reason = coalesce(nullif(trim(note), ''), 'Not recorded') where state = 'lost';
alter table leads
  add constraint leads_lost_reason check (state <> 'lost' or length(trim(coalesce(lost_reason, ''))) > 0);
comment on column leads.lost_reason is 'why the lead was lost; free text, not for customer details';

-- Nullable: an automatic lead (EP-29) may leave it to the setting.
alter table leads add column sla_limit_hours integer check (sla_limit_hours >= 1);

create index leads_inbox on leads (shop_id, state, arrived_at, id);
