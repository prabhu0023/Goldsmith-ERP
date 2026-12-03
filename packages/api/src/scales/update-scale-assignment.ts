/**
 * Update Scale assignment (EP-14-S8): the owner says which counter a scale sits at, or clears it.
 * The counter is the name as the owner typed it, trimmed (null clears); one shop, no branch (D7),
 * so nothing else is asked or stored. Same rules as an edit: the scale is locked, the version is
 * checked, a retired scale is reactivated first, and a save of the stored value changes nothing and
 * writes no entry. Assignment does not stop any staff member picking any active scale, and the
 * picker order does not use it yet (FU-EP14-02: staff have no counter).
 */
import { type contract, parseCounter } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertScaleActive, assertScaleVersion, loadScaleForUpdate } from './scale-admin-store.js';
export const updateScaleAssignment: Handler<typeof contract.updateScaleAssignment> = async (tx, ctx, input) => {
  const counter = parseCounter(input.counterKey);
  if (!counter.ok) throw new ValidationError('counterKey', counter.message);
  const scale = await loadScaleForUpdate(tx, ctx.shop, input.scaleId);
  assertScaleVersion(scale, input.version);
  assertScaleActive(scale);
  if (counter.counterKey === scale.counter_key) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  await tx.client.query('update scales set counter_key = $3 where shop_id = $1 and id = $2', [ctx.shop.shopId, scale.id, counter.counterKey]);
  await auditChange(tx, ctx, {
    kind: 'scale_assigned',
    entityId: scale.code,
    summary: `Scale ${scale.code} ${scale.name} ${counter.counterKey === null ? 'unassigned' : `assigned to ${counter.counterKey}`}`,
    before: { counterKey: scale.counter_key },
    after: { counterKey: counter.counterKey },
  });
  return { ok: true };
};
