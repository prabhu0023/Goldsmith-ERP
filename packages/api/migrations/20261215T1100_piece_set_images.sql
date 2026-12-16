-- 20261215T1100 Pictures of a piece set.
--
--   * attachments take a fourth kind of owner, a piece set (owner_type piece_set, column
--     piece_set_id), in the role photo: the full pictures of the set itself, in the order added.
--     The constraints that name the owner columns are recreated with the new one; every existing
--     row still satisfies them.
--   * One file is attached to one set in one role at most once, as for the other owners.
alter table attachments
  add column piece_set_id uuid,
  drop constraint attachments_owner_type_check,
  drop constraint attachments_one_owner,
  drop constraint attachments_owner_role,
  add constraint attachments_owner_type_check check (owner_type in ('piece', 'order_copy', 'job', 'lead', 'piece_set')),
  add constraint attachments_one_owner check (
    (piece_id is not null)::int + (order_copy_id is not null)::int + (job_id is not null)::int
      + (lead_id is not null)::int + (piece_set_id is not null)::int = 1
    and case owner_type
      when 'piece' then piece_id is not null
      when 'order_copy' then order_copy_id is not null
      when 'job' then job_id is not null
      when 'lead' then lead_id is not null
      when 'piece_set' then piece_set_id is not null
    end
  ),
  add constraint attachments_owner_role check (
    (owner_type = 'piece' and role = 'photo')
    or (owner_type = 'order_copy' and role = 'reference')
    or (owner_type = 'job' and role in ('bench', 'reference'))
    or (owner_type = 'lead' and role in ('po', 'reference'))
    or (owner_type = 'piece_set' and role = 'photo')
  ),
  add constraint attachments_shop_id_piece_set_id_fkey
    foreign key (shop_id, piece_set_id) references piece_sets (shop_id, id) deferrable initially immediate;
create unique index attachments_piece_set_position on attachments (piece_set_id, role, position) where piece_set_id is not null;
drop index attachments_file_owner_role;
create unique index attachments_file_owner_role
  on attachments (file_id, owner_type, (coalesce(piece_id, order_copy_id, job_id, lead_id, piece_set_id)), role);
