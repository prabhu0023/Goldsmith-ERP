/**
 * Who is in a team (touch estimates): the owner is in every team, and a staff member is in the
 * teams the owner set on them (`users.teams`). It is a setting on a staff member, not a role. Read
 * from the table every time, so a change by the owner takes effect on the staff member's next
 * action, with no new sign-in.
 */
import type { TeamId } from '@goldsmith/shared';
import type pg from 'pg';
export async function mayActAs(db: Pick<pg.Pool, 'query'>, shopId: string, userId: string, team: TeamId): Promise<boolean> {
  const { rows } = await db.query<{ role: string; teams: string[] }>('select role, teams from users where shop_id = $1 and id = $2', [
    shopId,
    userId,
  ]);
  const user = rows[0];
  return user !== undefined && (user.role === 'owner' || (user.role === 'staff' && user.teams.includes(team)));
}
/** The teams a user is in, for the session result (always empty for the owner and a karigar). */
export async function teamsOf(db: Pick<pg.Pool, 'query'>, shopId: string, userId: string): Promise<TeamId[]> {
  const { rows } = await db.query<{ teams: TeamId[] }>('select teams from users where shop_id = $1 and id = $2', [shopId, userId]);
  return rows[0]?.teams ?? [];
}
