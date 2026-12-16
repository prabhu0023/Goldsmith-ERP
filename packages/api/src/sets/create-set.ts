/**
 * Create Set: staff or the owner makes an empty open set with a name and a type from the owner's
 * set-type list. The code (SET-001) comes from the shop's counter, the way SO-001 does. The name
 * is trimmed and required; the type must be an active entry (a retired one is refused with the
 * list's sentence). One `set_created` entry and one live event, in the same transaction.
 */
import type { contract } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { insertScoped } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { resolveReference } from '../reference/reference-store.js';
import { emitSetChanged, SET_MESSAGES, SET_NAME_MAX } from './set-store.js';

export const createSet: Handler<typeof contract.createSet> = async (tx, ctx, input) => {
  const name = input.name.trim();
  if (name === '') throw new ValidationError('name', SET_MESSAGES.nameRequired);
  if (name.length > SET_NAME_MAX) throw new ValidationError('name', SET_MESSAGES.nameTooLong);
  const setTypeId = await resolveReference(tx, ctx.shop, 'setTypes', input.setTypeId, { field: 'setTypeId' });
  const type = await tx.client.query<{ name: string }>('select name from set_types where shop_id = $1 and id = $2', [ctx.shop.shopId, setTypeId]);
  const code = await nextCode(tx.client, ctx.shop, { table: 'piece_sets', prefix: 'SET', pad: 3 });
  const set = await insertScoped<{ id: string; version: number }>(tx.client, ctx.shop, 'piece_sets', {
    code,
    name,
    set_type_id: setTypeId,
    created_by_id: ctx.by.id,
    created_at: ctx.at,
  });
  await auditChange(tx, ctx, {
    kind: 'set_created',
    entityId: code,
    ref: code,
    summary: `Set ${code} ${name} (${type.rows[0].name}) created`,
    before: null,
    after: { name, setType: input.setTypeId, status: 'open', tags: [] },
  });
  await emitSetChanged(tx, ctx, code, set.version, []);
  return { ok: true, id: code };
};
