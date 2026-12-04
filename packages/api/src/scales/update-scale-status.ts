/**
 * Update Scale status (EP-14-S7): the owner retires a scale or reactivates a retired one, saving
 * with the version they read. A scale is never deleted: weighings keep pointing at it, and the
 * ceiling still counts them. Decided (user, this session): a scale cannot be retired while an
 * open parcel has a weighing on it (the same rule as a smallest-step edit, EP-14-S6); the refusal
 * names the parcels and writes nothing. Reactivating is never blocked. Asking for the status the
 * scale already has changes nothing and writes no entry.
 */
import type { contract } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import type { Handler } from '../pipeline/registry.js';
import { assertScaleNotInUse, assertScaleVersion, loadScaleForUpdate, scaleAuditValues } from './scale-admin-store.js';
export const updateScaleStatus: Handler<typeof contract.updateScaleStatus> = async (tx, ctx, input) => {
  const scale = await loadScaleForUpdate(tx, ctx.shop, input.scaleId);
  assertScaleVersion(scale, input.version);
  if (scale.status === input.status) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  const retiring = input.status === 'retired';
  if (retiring) await assertScaleNotInUse(tx, ctx.shop, scale, 'retire');
  await tx.client.query('update scales set status = $3, retired_at = $4 where shop_id = $1 and id = $2', [
    ctx.shop.shopId,
    scale.id,
    input.status,
    retiring ? ctx.at : null,
  ]);
  await auditChange(tx, ctx, {
    kind: retiring ? 'scale_retired' : 'scale_reactivated',
    entityId: scale.code,
    summary: `Scale ${scale.code} ${scale.name} ${retiring ? 'retired' : 'reactivated'}`,
    before: scaleAuditValues(scale),
    after: scaleAuditValues({ ...scale, status: input.status }),
  });
  return { ok: true };
};
