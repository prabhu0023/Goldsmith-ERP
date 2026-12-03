/**
 * Find piece by term (EP-31-S10): the home screen's search. One statement over every status: the
 * exact tag number ignoring case, then the exact HUID ignoring case, then the first piece whose
 * name contains the term (wildcards taken literally, as in list-pieces.ts), ordered by kind of
 * match, tag number and id. The term is always a parameter. Weights in integer units; no value field.
 */
import { type contract, type PieceState, unitsToGrams } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
/** The term for a LIKE pattern, with its wildcards taken literally. */
const likeEscape = (term: string) => term.replace(/[\\%_]/g, (c) => `\\${c}`);
interface PieceRow {
  tag_no: string;
  name: string;
  status: PieceState;
  gross_units: string;
  stone_units: string;
}
export const findPieceByTerm: Handler<typeof contract.findPieceByTerm> = async (tx, ctx, input) => {
  const { rows } = await tx.client.query<PieceRow>(
    `select tag_no, name, status, gross_units::text as gross_units, stone_units::text as stone_units
       from pieces
      where shop_id = $1
        and (upper(tag_no) = upper($2::text) or lower(huid) = lower($2::text) or name ilike '%' || $3::text || '%')
      order by case when upper(tag_no) = upper($2::text) then 1 when lower(huid) = lower($2::text) then 2 else 3 end, tag_no, id
      limit 1`,
    [ctx.shop.shopId, input.term, likeEscape(input.term)],
  );
  const row = rows[0];
  if (row === undefined) return { ok: true, piece: null };
  const gross = Number(row.gross_units);
  const stone = Number(row.stone_units);
  return {
    ok: true,
    piece: {
      tagNo: row.tag_no,
      name: row.name,
      status: row.status,
      grossG: unitsToGrams(gross),
      stoneG: unitsToGrams(stone),
      pureGoldG: unitsToGrams(gross - stone),
    },
  };
};
