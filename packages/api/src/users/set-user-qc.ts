/**
 * Set User QC: the owner switches the QC check on or off for a staff member. It is a setting, not a
 * role: the person stays staff and keeps everything staff do. Only a staff member can have it (the
 * owner always may check, a karigar never). A versioned write; the audit entry is `user_edited`.
 */
import { type contract, DomainError, USER_MESSAGES } from '@goldsmith/shared';
import { updateVersioned } from '../db/versioned.js';
import type { Handler } from '../pipeline/registry.js';
import { writeUserLifecycleAudit } from './user-audit.js';
import { emitUserListChanged } from './user-live.js';
import { loadUserForUpdate, lockShopForUsers } from './user-store.js';
export const setUserQc: Handler<typeof contract.setUserQc> = async (tx, ctx, input) => {
  await lockShopForUsers(tx, ctx.shop);
  const user = await loadUserForUpdate(tx, ctx.shop, input.userId);
  if (user.role !== 'staff') throw new DomainError(USER_MESSAGES.qcStaffOnly);
  await updateVersioned(tx.client, ctx.shop, {
    table: 'users',
    id: user.id,
    expectedVersion: input.version,
    set: { can_qc: input.canQc },
  });
  await writeUserLifecycleAudit(tx.client, ctx.shop, ctx.by, {
    kind: 'user_edited',
    at: ctx.at,
    userId: user.id,
    summary: `${user.name} ${input.canQc ? 'can now do the QC check' : 'can no longer do the QC check'}`,
    before: { canQc: user.can_qc },
    after: { canQc: input.canQc },
  });
  await emitUserListChanged(tx, ctx, user.id);
  return { ok: true };
};
