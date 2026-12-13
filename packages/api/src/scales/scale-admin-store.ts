/**
 * What the owner's scale changes read and write (EP-14-S3 to S7, S12): the locked scale row, the
 * version check, the open parcels that use a scale and the values an audit entry holds.
 */
import { DomainError, SCALE_MESSAGES, scaleInUseSentence } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { StaleWriteError } from '../db/versioned.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
import { SCALE_COLUMNS, type ScaleRow } from './scale-store.js';
/** The shop's scale with this code, locked until the transaction ends. */
export async function loadScaleForUpdate(tx: Tx, shop: ShopContext, code: string): Promise<ScaleRow> {
  const { rows } = await tx.client.query<ScaleRow>(
    `select ${SCALE_COLUMNS} from scales s where s.shop_id = $1 and s.code = $2 for update`,
    [shop.shopId, code],
  );
  if (!rows[0]) throw new NotFoundError('Scale', code);
  return rows[0];
}
export function assertScaleVersion(scale: ScaleRow, expectedVersion: number): void {
  if (scale.version !== expectedVersion) throw new StaleWriteError('Scale', scale.code, expectedVersion);
}
/** A retired scale is changed only after it is reactivated (EP-14-S5). */
export function assertScaleActive(scale: ScaleRow): void {
  if (scale.status === 'retired') throw new DomainError(SCALE_MESSAGES.retired);
}
/**
 * The codes of the open parcels (not released) with a weighing on this scale: a parcel weighing,
 * a piece of the parcel that is not scrapped, or the parcel's tag weight. These are the weighings the ceiling counts.
 */
export async function openParcelsUsing(tx: Tx, shop: ShopContext, scaleUuid: string): Promise<string[]> {
  const { rows } = await tx.client.query<{ code: string }>(
    `select p.code
       from parcels p
      where p.shop_id = $1 and p.status <> 'released'
        and (p.tag_weight_scale_id = $2
          or exists (select 1 from parcel_weighings w where w.shop_id = p.shop_id and w.parcel_id = p.id and w.scale_id = $2)
          or exists (select 1 from pieces x where x.shop_id = p.shop_id and x.parcel_id = p.id and x.scale_id = $2 and x.status <> 'scrapped'))
      order by p.code`,
    [shop.shopId, scaleUuid],
  );
  return rows.map((r) => r.code);
}
/** Refuse the change with a sentence naming the open parcels, when there are any (EP-14-S6 AC3). */
export async function assertScaleNotInUse(tx: Tx, shop: ShopContext, scale: ScaleRow, change: 'readability' | 'retire'): Promise<void> {
  const parcels = await openParcelsUsing(tx, shop, scale.id);
  if (parcels.length > 0) throw new DomainError(scaleInUseSentence(scale.name, parcels, change));
}
/** A scale as an audit entry holds it: weights as integer units of 0.0001 g (EP-14-S12 AC2). */
export function scaleAuditValues(scale: Pick<ScaleRow, 'name' | 'readability_units' | 'capacity_units' | 'status'>): Record<string, unknown> {
  return {
    name: scale.name,
    readabilityG: scale.readability_units,
    capacityG: scale.capacity_units,
    status: scale.status,
  };
}
