/**
 * Reading the scale registry (EP-14). Scales leave the server by code ("SC-BENCH"); the uuid
 * stays inside. Readability and capacity are integers of 0.0001 g.
 */
import type { RegistryScale } from '@goldsmith/shared';
import type { Tx } from '../pipeline/operation-transaction.js';
import type { OperationCtx } from '../pipeline/registry.js';

export interface ScaleRow {
  id: string;
  code: string;
  name: string;
  readability_units: number;
  capacity_units: number;
  status: 'active' | 'retired';
  counter_key: string | null;
  version: number;
}

export const SCALE_COLUMNS = 's.id, s.code, s.name, s.readability_units, s.capacity_units, s.status, s.counter_key, s.version';

export function toRegistryScale(row: ScaleRow): RegistryScale {
  return {
    id: row.code,
    name: row.name,
    readabilityUnits: row.readability_units,
    capacityUnits: row.capacity_units,
    status: row.status,
  };
}

/**
 * The shop's scales with these codes, retired ones included. `for share` holds each row until the
 * transaction ends, so one computation sees one version of every scale (EP-14-S10).
 */
export async function loadScalesByCode(tx: Tx, ctx: OperationCtx, codes: readonly string[]): Promise<Map<string, ScaleRow>> {
  if (codes.length === 0) return new Map();
  const { rows } = await tx.client.query<ScaleRow>(
    `select ${SCALE_COLUMNS} from scales s where s.shop_id = $1 and s.code = any($2::text[]) for share`,
    [ctx.shop.shopId, [...codes]],
  );
  return new Map(rows.map((r) => [r.code, r]));
}
