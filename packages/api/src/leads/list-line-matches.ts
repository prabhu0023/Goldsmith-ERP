/**
 * List Lead Line Matches (EP-30-S3): the in-stock pieces that look like one line of a lead. A
 * piece matches when its status is `in_stock`, its kind matches the line name (lineKindMatches) and
 * its gross or pure gold weight is within 20% of the line's approximate weight, compared as integer
 * units (withinWeightWindow); a line with no weight matches every weight. Nothing is held, so a piece
 * linked to another lead's line is still listed. Nearest in weight first, then by tag, keyset
 * paged by (closeness, tag). A piece with no kind matches nothing. No money field.
 */
import {
  type contract,
  lineKindMatches,
  lineMatchCloseness,
  unitsToGrams,
  withinWeightWindow,
} from '@goldsmith/shared';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { loadLead } from './lead-store.js';
interface PieceRow {
  tag_no: string;
  name: string;
  kind: string | null;
  purity: string | null;
  gross_units: string;
  stone_units: string;
}
const cursorSchema = z.tuple([z.number().int().min(0), z.string()]);
function decode(text: string): [number, string] {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(text, 'base64url').toString('utf8')));
  } catch {
    throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
  }
}
const encode = (key: [number, string]): string => Buffer.from(JSON.stringify(key), 'utf8').toString('base64url');
export const listLeadLineMatches: Handler<typeof contract.listLeadLineMatches> = async (tx, ctx, input) => {
  const pageSize = clampPageSize(input.pageSize);
  const after = input.cursor === undefined ? null : decode(input.cursor);
  const lead = await loadLead(tx.client, ctx.shop, input.leadId);
  const line = (
    await tx.client.query<{ name: string | null; approx_weight_units: string | null }>(
      'select name, approx_weight_units::text as approx_weight_units from lead_items where shop_id = $1 and lead_id = $2 and position = $3',
      [ctx.shop.shopId, lead.id, input.lineNo],
    )
  ).rows[0];
  if (!line) throw new NotFoundError('Lead line', `${lead.code} #${input.lineNo}`);
  const approx = line.approx_weight_units === null ? null : Number(line.approx_weight_units);
  // The weight window is applied here in SQL to bound the rows read, and again below on the shared rule.
  const { rows } = await tx.client.query<PieceRow>(
    `select tag_no, name, kind, purity, gross_units::text as gross_units, stone_units::text as stone_units
       from pieces
      where shop_id = $1 and status = 'in_stock' and kind is not null
        and ($2::bigint is null
             or 5 * abs(gross_units - $2::bigint) <= $2::bigint
             or 5 * abs(gross_units - stone_units - $2::bigint) <= $2::bigint)`,
    [ctx.shop.shopId, approx],
  );
  const matches = rows
    .map((row) => ({ row, gross: Number(row.gross_units), pure: Number(row.gross_units) - Number(row.stone_units) }))
    .filter(
      ({ row, gross, pure }) =>
        lineKindMatches(line.name ?? '', row.kind) && (withinWeightWindow(approx, gross) || withinWeightWindow(approx, pure)),
    )
    .map((m) => ({ ...m, closeness: lineMatchCloseness(approx, m.gross, m.pure) }))
    .sort((a, b) => a.closeness - b.closeness || (a.row.tag_no < b.row.tag_no ? -1 : a.row.tag_no > b.row.tag_no ? 1 : 0))
    .filter((m) => after === null || m.closeness > after[0] || (m.closeness === after[0] && m.row.tag_no > after[1]));
  const page = matches.slice(0, pageSize);
  const last = page.at(-1);
  return {
    ok: true,
    items: page.map(({ row, gross, pure }) => ({
      tagNo: row.tag_no,
      name: row.name,
      kind: row.kind,
      purity: row.purity,
      grossG: unitsToGrams(gross),
      pureGoldG: unitsToGrams(pure),
    })),
    nextCursor: matches.length > pageSize && last ? encode([last.closeness, last.row.tag_no]) : null,
    pageSize,
  };
};
