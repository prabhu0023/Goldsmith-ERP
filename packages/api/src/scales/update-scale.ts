/**
 * Update Scale (EP-14-S5, S6): the owner changes a scale's name, smallest step or heaviest load,
 * saving with the version they read. The scale row is locked first, so a weighing saved at the
 * same moment (which reads the scale `for share`) is either counted by the check below or waits
 * for this edit. Order: the fields, the scale, the version, then "retired scales are edited only
 * after they are reactivated". A save of the stored values changes nothing and writes no entry.
 * Decided (user, this session): a changed smallest step is refused while an open parcel has a
 * weighing on the scale, with a sentence naming the parcels; a name or capacity change is not
 * (neither moves a ceiling). A refusal writes nothing, so it leaves no audit entry.
 */
import { type contract, parseScaleFields } from '@goldsmith/shared';
import { auditNoChange } from '../audit/audited-operation.js';
import { auditChange } from '../audit/audit-writer.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { assertScaleActive, assertScaleNotInUse, assertScaleVersion, loadScaleForUpdate, scaleAuditValues } from './scale-admin-store.js';
export const updateScale: Handler<typeof contract.updateScale> = async (tx, ctx, input) => {
  const fields = parseScaleFields(input);
  if (!fields.ok) throw new ValidationError(fields.field, fields.message);
  const scale = await loadScaleForUpdate(tx, ctx.shop, input.scaleId);
  assertScaleVersion(scale, input.version);
  assertScaleActive(scale);
  const next = { ...scale, name: fields.name, readability_units: fields.readabilityUnits, capacity_units: fields.capacityUnits };
  if (next.name === scale.name && next.readability_units === scale.readability_units && next.capacity_units === scale.capacity_units) {
    auditNoChange(tx.client);
    return { ok: true };
  }
  if (next.readability_units !== scale.readability_units) await assertScaleNotInUse(tx, ctx.shop, scale, 'readability');
  await tx.client.query(
    'update scales set name = $3, readability_units = $4, capacity_units = $5 where shop_id = $1 and id = $2',
    [ctx.shop.shopId, scale.id, next.name, next.readability_units, next.capacity_units],
  );
  await auditChange(tx, ctx, {
    kind: 'scale_edited',
    entityId: scale.code,
    summary: `Scale ${scale.code} ${next.name} edited`,
    before: scaleAuditValues(scale),
    after: scaleAuditValues(next),
  });
  return { ok: true };
};
