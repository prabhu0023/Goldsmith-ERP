/**
 * Read Access Review (EP-39-S12 AC1): for the owner, every user of the shop not deactivated, by
 * name, with role, status, when the account was created and the last sign-in (the newest
 * `signed_in` audit entry the user is the actor of; null when they never signed in, shown as
 * "Never"). Also when the open review is due and when the last one was done.
 */
import { type contract, formatShopTime } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';

interface ReviewUserRow {
  id: string;
  name: string;
  role: 'owner' | 'staff' | 'karigar';
  status: string;
  created_at: Date;
  last_sign_in_at: Date | null;
  version: number;
}

export const readAccessReview: Handler<typeof contract.readAccessReview> = async (tx, ctx) => {
  const shopId = ctx.shop.shopId;
  const { rows: users } = await tx.client.query<ReviewUserRow>(
    `select u.id, u.name, u.role, u.status, u.created_at, u.version,
            (select max(a.at) from audit_entries a
              where a.shop_id = u.shop_id and a.actor_id = u.id and a.kind = 'signed_in') as last_sign_in_at
       from users u
      where u.shop_id = $1 and u.status <> 'deactivated'
      order by u.name, u.id`,
    [shopId],
  );
  const { rows: reviews } = await tx.client.query<{ due_at: Date | null; last_done_at: Date | null }>(
    `select (select due_at from access_reviews where shop_id = $1 and done_at is null) as due_at,
            (select max(done_at) from access_reviews where shop_id = $1) as last_done_at`,
    [shopId],
  );
  const dueAt = reviews[0]?.due_at ?? null;
  const lastDoneAt = reviews[0]?.last_done_at ?? null;
  return {
    ok: true,
    dueAt: dueAt ? dueAt.toISOString() : null,
    dueAtLocal: dueAt ? formatShopTime(dueAt.getTime()) : null,
    lastDoneAt: lastDoneAt ? lastDoneAt.toISOString() : null,
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      role: u.role,
      status: u.status,
      createdAt: u.created_at.toISOString(),
      lastSignInAt: u.last_sign_in_at ? u.last_sign_in_at.toISOString() : null,
      lastSignInLocal: u.last_sign_in_at ? formatShopTime(u.last_sign_in_at.getTime()) : null,
      version: u.version,
    })),
  };
};
