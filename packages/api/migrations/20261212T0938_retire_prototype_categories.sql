-- 20261212T0938 Retire the eleven prototype categories (EP-15).
--
-- The owner's category lists show only his five piece categories (Chettinad, Semi Nakas, E.F, Cash,
-- Nakas). The eleven kinds of the web prototype (Temple Haram, Kundan Choker, ...) that the backfill
-- and the old seed turned into categories are retired in every shop: status 'retired', nothing
-- deleted, no piece, manifest row or order copy touched. A piece or open parcel that holds one keeps
-- showing it, marked retired, and stays editable; the pickers no longer offer it for anything new
-- except to tag a manifest row that already lists it. Names are matched ignoring case and outer
-- spaces. The owner can reactivate any of them on the lists screen. A shop whose real categories
-- carry one of these names has them retired too; the notice counts what still holds them.
do $$
declare
  retired integer;
  held_pieces integer;
  held_rows integer;
begin
  update categories
     set status = 'retired'
   where status = 'active'
     and lower(btrim(name)) in (
       'temple haram', 'kundan choker', 'polki kada', 'meenakari pendant', 'temple nakshi ring', 'kasu mala',
       'jadau emerald ring', 'antique jhumka', 'peacock ruby pendant', 'meenakari bangle', 'chettinad temple haram');
  get diagnostics retired = row_count;
  select count(*) into held_pieces from pieces p join categories c on c.id = p.category_id where c.status = 'retired';
  select count(*) into held_rows from parcel_manifest_rows m join categories c on c.id = m.category_id where c.status = 'retired';
  raise notice 'retire prototype categories: % retired; % pieces and % manifest rows still hold a retired category', retired, held_pieces, held_rows;
end
$$;
