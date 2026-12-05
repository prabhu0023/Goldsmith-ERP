/**
 * Create Scale (EP-14-S3): the owner registers a scale with a name, a smallest step and a heaviest
 * load. The role check ran before this (EP-14-S4). The server sets the code (SC-003), status
 * `active`, version and location; the scale and its `scale_added` entry share one transaction, and
 * the idempotency key makes a repeated request create one scale.
 */
import { type contract, parseScaleFields } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { scaleAuditValues } from './scale-admin-store.js';
export const createScale: Handler<typeof contract.createScale> = async (tx, ctx, input) => {
  const fields = parseScaleFields(input);
  if (!fields.ok) throw new ValidationError(fields.field, fields.message);
  const code = await nextCode(tx.client, ctx.shop, { table: 'scales', prefix: 'SC', pad: 3 });
  await insertScoped(tx.client, ctx.shop, 'scales', {
    code,
    name: fields.name,
    readability_units: fields.readabilityUnits,
    capacity_units: fields.capacityUnits,
    status: 'active',
    created_at: ctx.at,
  });
  await auditChange(tx, ctx, {
    kind: 'scale_added',
    entityId: code,
    summary: `Scale ${code} ${fields.name} added`,
    before: null,
    after: scaleAuditValues({
      name: fields.name,
      readability_units: fields.readabilityUnits,
      capacity_units: fields.capacityUnits,
      status: 'active',
    }),
  });
  return { ok: true, id: code };
};
