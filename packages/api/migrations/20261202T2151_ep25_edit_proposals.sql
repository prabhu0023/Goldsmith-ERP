-- 20261202T2151 Edit proposals (EP-25-S1, S6).
--
--   * piece_edits: who proposed and who decided (composite user keys), the void and refusal
--     reasons, and integer before_count/after_count for stoneCount. Existing stoneCount text values
--     move to the count columns. piece_edits_value_columns is rebuilt: weights keep units, stone
--     count keeps counts, every other field keeps text. A decided row names its decider and time;
--     a void row names its reason. unique (shop_id, id) lets edit_tokens match the shop.
--   * The token columns move to edit_tokens, one row per token sent: only the HMAC hash of the
--     digits is stored, never the digits. The old token_ref, token_issued_at and expired_at columns
--     and the EP-10 sweep index go; the sweep reads edit_tokens.
--   * audit kinds edit_token_sent and edit_voided, order-safe as in 20261202T1911: the block reads
--     the values the current constraint allows and adds this file's.
alter table piece_edits drop constraint piece_edits_value_columns;
alter table piece_edits
  add column proposed_by_id uuid,
  add column decided_by_id uuid,
  add column decided_by_name text,
  add column void_reason text check (void_reason in ('sold', 'scrapped')),
  add column refuse_reason text,
  add column before_count integer,
  add column after_count integer;
update piece_edits
   set before_count = before_text::integer, after_count = after_text::integer,
       before_text = null, after_text = null
 where field = 'stoneCount';
alter table piece_edits
  add constraint piece_edits_value_columns check (
    (field in ('grossG', 'stoneG')
      and before_units is not null and after_units is not null
      and before_text is null and after_text is null
      and before_count is null and after_count is null)
    or (field = 'stoneCount'
      and before_count is not null and after_count is not null
      and before_units is null and after_units is null
      and before_text is null and after_text is null)
    or (field in ('purity', 'huid', 'name')
      and before_text is not null and after_text is not null
      and before_units is null and after_units is null
      and before_count is null and after_count is null)
  ),
  add constraint piece_edits_gross_positive check (field <> 'grossG' or after_units > 0),
  add constraint piece_edits_stone_not_negative check (field <> 'stoneG' or after_units >= 0),
  add constraint piece_edits_count_not_negative check (after_count is null or after_count >= 0),
  add constraint piece_edits_decided check (
    (status not in ('applied', 'refused') or (decided_by_id is not null and decided_at is not null))
    and (status <> 'void' or (void_reason is not null and decided_at is not null))
    and (status = 'void' or void_reason is null)
  ),
  add constraint piece_edits_proposed_by_id_fkey
    foreign key (shop_id, proposed_by_id) references users (shop_id, id) deferrable initially immediate,
  add constraint piece_edits_decided_by_id_fkey
    foreign key (shop_id, decided_by_id) references users (shop_id, id) deferrable initially immediate,
  add constraint piece_edits_shop_id_id_key unique (shop_id, id);
create index piece_edits_piece_status on piece_edits (shop_id, piece_id, status);
drop index piece_edits_token_sweep;
alter table piece_edits drop column token_ref, drop column token_issued_at, drop column expired_at;
comment on column piece_edits.before_count is 'stone count before the edit';
comment on column piece_edits.after_count is 'stone count after the edit';
-- One row per token sent for an edit (S6). The digits are never stored.
create table edit_tokens (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) deferrable initially immediate,
  edit_id uuid not null,
  token_hash text not null,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  used_reason text
    check (used_reason in ('applied', 'reissued', 'too_many_attempts', 'refused', 'voided', 'send_failed')),
  expired_at timestamptz,
  attempts integer not null default 0 check (attempts >= 0),
  sent_message_id text,
  check ((used_at is null) = (used_reason is null)),
  check (expires_at > issued_at),
  constraint edit_tokens_edit_id_fkey
    foreign key (shop_id, edit_id) references piece_edits (shop_id, id) deferrable initially immediate
);
comment on column edit_tokens.token_hash is 'HMAC-SHA256 of <id>:<digits>, hex; the digits are never stored';
create index edit_tokens_edit on edit_tokens (shop_id, edit_id, issued_at desc);
create index edit_tokens_sweep on edit_tokens (shop_id, expires_at) where used_at is null and expired_at is null;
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
      select unnest(array['edit_token_sent', 'edit_voided'])
    ) all_kinds;
  alter table audit_entries drop constraint if exists audit_entries_kind_check;
  execute format('alter table audit_entries add constraint audit_entries_kind_check check (kind in (%s))', kinds);
end;
$$;
