/**
 * Itemised inclusions of a piece (EP-15-S9). The tag save of EP-21 calls `replacePieceInclusions`
 * inside its own transaction and `readPieceInclusions` when it reads the piece; it audits the
 * save, so nothing here writes an audit entry. Rows are kept in the order given (position 0, 1,
 * ...). The inclusion type must be an active entry, or one the piece already holds (S4). A type
 * weighed in carats needs the carat figure and a type weighed in grams refuses one. The server
 * converts nothing between carats and grams: both are typed, and only the gram figure is used by
 * the match gate (EP-23). The conversion rule is an open question (EP-15 section 17).
 */
import { type inclusionRowInput, unitsToGrams } from '@goldsmith/shared';
import type pg from 'pg';
import type { z } from 'zod';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { resolveReference } from './reference-store.js';
/** A row as the contract parses it: grams and carats are already integer units. */
export type InclusionRowUnits = z.output<typeof inclusionRowInput>;
export interface PieceInclusion {
  position: number;
  /** The inclusion type's code ("INC-001") and its current name. */
  inclusionTypeId: string;
  inclusionType: string;
  unit: 'g' | 'ct';
  label: string;
  /** Units of 0.0001 g. */
  weightUnits: number;
  /** Thousandths of a carat; null for a type weighed in grams. */
  caratUnits: number | null;
}
type Queryable = pg.Pool | pg.PoolClient;
/** The piece's inclusions in stored position order. */
export async function readPieceInclusions(client: Queryable, pieceId: string): Promise<PieceInclusion[]> {
  const { rows } = await client.query<{
    position: number;
    code: string;
    type_name: string;
    unit: 'g' | 'ct';
    label: string;
    weight_units: string;
    carat_units: string | null;
  }>(
    `select i.position, t.code, t.name as type_name, t.unit, i.label, i.weight_units, i.carat_units
       from piece_inclusions i join inclusion_types t on t.shop_id = i.shop_id and t.id = i.inclusion_type_id
      where i.piece_id = $1
      order by i.position`,
    [pieceId],
  );
  return rows.map((r) => ({
    position: r.position,
    inclusionTypeId: r.code,
    inclusionType: r.type_name,
    unit: r.unit,
    label: r.label,
    weightUnits: Number(r.weight_units),
    caratUnits: r.carat_units === null ? null : Number(r.carat_units),
  }));
}
/** Replace the piece's inclusions with `rows`, in that order; every row is checked before any is written. */
export async function replacePieceInclusions(tx: Tx, shop: ShopContext, pieceId: string, rows: readonly InclusionRowUnits[]): Promise<void> {
  const held = await tx.client.query<{ code: string; id: string }>(
    `select distinct t.code, t.id from piece_inclusions i join inclusion_types t on t.shop_id = i.shop_id and t.id = i.inclusion_type_id
      where i.piece_id = $1`,
    [pieceId],
  );
  const heldByCode = new Map(held.rows.map((r) => [r.code, r.id]));
  const checked: Array<{ typeId: string; label: string; weightUnits: number; caratUnits: number | null }> = [];
  for (const [i, row] of rows.entries()) {
    const field = `inclusions.${i}`;
    const typeId = await resolveReference(tx, shop, 'inclusionTypes', row.inclusionTypeId, {
      field: `${field}.inclusionTypeId`,
      existingId: heldByCode.get(row.inclusionTypeId),
    });
    const { rows: types } = await tx.client.query<{ name: string; unit: 'g' | 'ct' }>('select name, unit from inclusion_types where id = $1', [typeId]);
    const { name, unit } = types[0];
    const label = row.label.trim();
    if (label === '') throw new ValidationError(`${field}.label`, 'Say what the inclusion is.');
    if (!Number.isSafeInteger(row.weightG) || row.weightG < 0) throw new ValidationError(`${field}.weightG`, 'Enter grams with up to four decimals, e.g. 0.6200');
    if (unit === 'ct' && row.carats === undefined) throw new ValidationError(`${field}.carats`, `Give the carats for ${label}; ${name} are weighed in carats.`);
    if (unit === 'g' && row.carats !== undefined) throw new ValidationError(`${field}.carats`, `${label} is weighed in grams; leave the carats empty.`);
    checked.push({ typeId, label, weightUnits: row.weightG, caratUnits: row.carats ?? null });
  }
  await tx.client.query('delete from piece_inclusions where piece_id = $1', [pieceId]);
  for (const [position, row] of checked.entries()) {
    await tx.client.query(
      `insert into piece_inclusions (shop_id, piece_id, position, inclusion_type_id, label, weight_units, carat_units)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [shop.shopId, pieceId, position, row.typeId, row.label, row.weightUnits, row.caratUnits],
    );
  }
}

/** A stone line as the reads give it: the type by code and name, the words and four-decimal grams. */
export interface StoneLine {
  typeId: string;
  type: string;
  label: string;
  weightG: string;
}
/** The stones of several pieces at once, by piece id, each in stored (slip) order; one query for any number of pieces. */
export async function readStonesOfPieces(client: Queryable, pieceIds: readonly string[]): Promise<Map<string, StoneLine[]>> {
  const out = new Map<string, StoneLine[]>(pieceIds.map((id) => [id, []]));
  if (pieceIds.length === 0) return out;
  const { rows } = await client.query<{ piece_id: string; code: string; type_name: string; label: string; weight_units: string }>(
    `select i.piece_id, t.code, t.name as type_name, i.label, i.weight_units
       from piece_inclusions i join inclusion_types t on t.shop_id = i.shop_id and t.id = i.inclusion_type_id
      where i.piece_id = any($1::uuid[])
      order by i.piece_id, i.position`,
    [pieceIds],
  );
  for (const r of rows) out.get(r.piece_id)?.push({ typeId: r.code, type: r.type_name, label: r.label, weightG: unitsToGrams(Number(r.weight_units)) });
  return out;
}
