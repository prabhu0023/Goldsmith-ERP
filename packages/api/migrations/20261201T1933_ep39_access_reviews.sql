-- 20261201T1933 Access review (EP-39-S12).
--
--   * access_reviews: the owner's periodic check of who can sign in. An open row (done_at null)
--     is the next review, due at due_at; the access-review-reminder job creates the first one and
--     notifies the owners once it is past due (reminded_at). recordAccessReview closes the open row
--     (done_at, done_by, users_reviewed, users_deactivated) and opens the next one, due the
--     review interval later. code is the human id (AR-001). version is raised by bump_version.
--   * One open review per shop: a partial unique index decides two writers at once.
--   * audit_entries accept the kind access_review_done and the entity type access_review
--     (order-safe, as in 20261128T1200: each block reads the values the current constraint allows
--     and adds these).
--   * The access_review_due notice for the owners: inserted for every shop now and, through a
--     trigger of its own, for every new shop. seed_notification_templates (20261201T1226) is left
--     as it is, so another lane's migration that adds templates cannot conflict with this one.

create table access_reviews (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  code text not null,
  due_at timestamptz not null,
  done_at timestamptz,
  done_by uuid,
  users_reviewed integer check (users_reviewed >= 0),
  users_deactivated integer check (users_deactivated >= 0),
  reminded_at timestamptz,
  version integer not null default 1 check (version >= 1),
  unique (shop_id, code),
  unique (shop_id, id),
  constraint access_reviews_done_by_fkey
    foreign key (shop_id, done_by) references users (shop_id, id) deferrable initially immediate,
  constraint access_reviews_done_complete
    check ((done_at is null) = (done_by is null) and (done_at is null) = (users_reviewed is null)
           and (done_at is null) = (users_deactivated is null))
);

create unique index access_reviews_one_open on access_reviews (shop_id) where done_at is null;
create index access_reviews_shop_done on access_reviews (shop_id, done_at desc);

create trigger access_reviews_bump_version
  before update on access_reviews
  for each row execute function bump_version();

do $$
declare
  types text;
begin
  select string_agg(quote_literal(t), ', ' order by t) into types
    from (
      select m[1] as t
        from pg_constraint c,
             lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
       where c.conrelid = 'audit_entries'::regclass and c.conname = 'audit_entries_entity_type_check'
      union
      select unnest(array['access_review'])
    ) all_types;
  alter table audit_entries drop constraint if exists audit_entries_entity_type_check;
  execute format('alter table audit_entries add constraint audit_entries_entity_type_check check (entity_type in (%s))', types);
end;
$$;

do $$
declare
  kinds text;
begin
  select string_agg(quote_literal(k), ', ' order by k) into kinds
    from (
      select m[1] as k
        from pg_constraint c,
             lateral regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g') as m
       where c.conrelid = 'audit_entries'::regclass and c.conname = 'audit_entries_kind_check'
      union
      select unnest(array['access_review_done'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;

create function seed_access_review_templates(shop uuid) returns void
language sql as $$
  insert into notification_templates (shop_id, kind, notice_group, subject, text, body, whatsapp_template_ref)
  values (shop, 'access_review_due', 'late', null,
    'The access review is due. Check who can sign in.', null, null)
  on conflict (shop_id, kind) do nothing;
$$;

create function access_review_templates_for_new_shop() returns trigger
language plpgsql as $$
begin
  perform seed_access_review_templates(new.id);
  return null;
end;
$$;

create trigger access_review_templates_for_new_shop
  after insert on shops
  for each row execute function access_review_templates_for_new_shop();

select seed_access_review_templates(id) from shops;
