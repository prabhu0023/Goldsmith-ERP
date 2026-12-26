/**
 * Set User Teams: the owner sets the teams of a staff member (order_tagging, sales, finance; several
 * allowed). It is a setting, not a role: the person stays staff and keeps everything staff do. Only a
 * staff member can be in a team (the owner counts as in every team, a karigar in none). A versioned
 * write; the audit entry is `user_edited`.
 */
import { type contract, DomainError, TEAM_IDS, TEAM_MESSAGES } from '@goldsmith/shared';
import { updateVersioned } from '../db/versioned.js';
import type { Handler } from '../pipeline/registry.js';
import { writeUserLifecycleAudit } from './user-audit.js';
import { emitUserListChanged } from './user-live.js';
import { loadUserForUpdate, lockShopForUsers } from './user-store.js';
export const setUserTeams: Handler<typeof contract.setUserTeams> = async (tx, ctx, input) => {
  await lockShopForUsers(tx, ctx.shop);
  const user = await loadUserForUpdate(tx, ctx.shop, input.userId);
  if (user.role !== 'staff') throw new DomainError(TEAM_MESSAGES.staffOnly);
  // One of each, in the order the teams are listed, so the same choice is always stored the same way.
  const teams = TEAM_IDS.filter((id) => input.teams.includes(id));
  await updateVersioned(tx.client, ctx.shop, {
    table: 'users',
    id: user.id,
    expectedVersion: input.version,
    set: { teams },
  });
  await writeUserLifecycleAudit(tx.client, ctx.shop, ctx.by, {
    kind: 'user_edited',
    at: ctx.at,
    userId: user.id,
    summary: `${user.name} is now in ${teams.length === 0 ? 'no team' : `the ${teams.join(', ')} team${teams.length === 1 ? '' : 's'}`}`,
    before: { teams: user.teams },
    after: { teams },
  });
  await emitUserListChanged(tx, ctx, user.id);
  return { ok: true };
};
