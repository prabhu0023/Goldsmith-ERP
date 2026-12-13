/**
 * Who may do the QC check (EP-21-S8): the owner, and a staff member the owner switched QC on for
 * (`users.can_qc`). It is a setting on a staff member, not a role. Read from the table every time,
 * so a switch by the owner takes effect on the staff member's next check, with no new sign-in.
 */
import type pg from 'pg';

export async function mayDoQc(db: Pick<pg.Pool, 'query'>, shopId: string, userId: string): Promise<boolean> {
  const { rows } = await db.query<{ role: string; can_qc: boolean }>('select role, can_qc from users where shop_id = $1 and id = $2', [
    shopId,
    userId,
  ]);
  const user = rows[0];
  return user !== undefined && (user.role === 'owner' || (user.role === 'staff' && user.can_qc));
}
