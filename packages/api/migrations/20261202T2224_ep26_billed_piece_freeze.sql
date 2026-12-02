-- 20261202T2224 A billed piece is frozen at the database (EP-26-S10 AC4).
--
-- Once a piece is billed, its weights, stone count, purity, HUID, name, tag number and status
-- cannot change, for any role and any writer. The service guard (EP-22 assertPieceWritable) is
-- the first line; this trigger is the second. The note, design, photos and version stay writable.
-- No override exists: whether a mistaken stock-out is ever reversible is an open owner question.
create function pieces_refuse_billed_change() returns trigger
language plpgsql as $$
begin
  if old.status = 'billed' and (
       new.gross_units is distinct from old.gross_units
    or new.stone_units is distinct from old.stone_units
    or new.stone_count is distinct from old.stone_count
    or new.purity is distinct from old.purity
    or new.purity_id is distinct from old.purity_id
    or new.huid is distinct from old.huid
    or new.name is distinct from old.name
    or new.tag_no is distinct from old.tag_no
    or new.status is distinct from old.status
  ) then
    raise exception 'Billed pieces are frozen.' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger pieces_refuse_billed_change before update on pieces
  for each row execute function pieces_refuse_billed_change();
