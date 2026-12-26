/**
 * The teams of a staff member: the owner sets them (setUserTeams, createUser), several are allowed, the
 * directory and the session show them, and a user who is no longer staff loses them. Not a role.
 */
import { TEAM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { newUserWithPassword } from '../support/api-harness.js';
import { OWNER_ONLY, PASSWORD, refused, signIn, startUsersHarness, type UsersHarness, userRow } from './user-test-helpers.js';
describeDb('the teams of a staff member', () => {
  let h: UsersHarness;
  let rajesh: string;
  let deepak: string;
  beforeAll(async () => {
    h = await startUsersHarness();
    for (const code of ['KG-08', 'KG-09', 'KG-10']) await addKarigar(h.pool, h.shop, code);
    rajesh = await newUserWithPassword(h.pool, h.shop, { name: 'Anil Menon', phone: '+91 98410 11112', email: 'anil@example.com', password: PASSWORD });
    deepak = await newUserWithPassword(h.pool, h.shop, { name: 'Deepak Rao', phone: '+91 98410 22223', email: 'deepak2@example.com', password: PASSWORD });
  });
  afterAll(async () => {
    await h?.close();
  });
  const teamsOf = async (id: string) => (await h.pool.query('select teams from users where id = $1', [id])).rows[0].teams as string[];
  const listed = async () => {
    const res = await h.asOwner('listUsers', {});
    return new Map((res.body.items as Array<{ id: string; teams: string[] }>).map((u) => [u.id, u.teams]));
  };
  it('starts with none, and the owner sets several: one user_edited entry, the list and the next session read show them', async () => {
    expect(await teamsOf(rajesh)).toEqual([]);
    const { version } = await userRow(h, rajesh);
    expect(await h.asOwner('setUserTeams', { userId: rajesh, version, teams: ['finance', 'sales'] })).toEqual({ status: 200, body: { ok: true } });
    expect(await teamsOf(rajesh)).toEqual(['sales', 'finance']);
    expect(await userRow(h, rajesh)).toMatchObject({ version: version + 1 });
    const map = await listed();
    expect(map.get(rajesh)).toEqual(['sales', 'finance']);
    expect(map.get(deepak)).toEqual([]);
    expect(map.get(h.ownerId)).toEqual([]);
    const audit = await h.pool.query(
      `select kind, entity_id, summary, before_value, after_value from audit_entries where kind = 'user_edited' and entity_id = $1`,
      [rajesh],
    );
    expect(audit.rows).toEqual([
      {
        kind: 'user_edited',
        entity_id: rajesh,
        summary: 'Anil Menon is now in the sales, finance teams',
        before_value: { teams: [] },
        after_value: { teams: ['sales', 'finance'] },
      },
    ]);
    expect((await signIn(h, '+91 98410 11112')).body).toMatchObject({ user: { role: 'staff', teams: ['sales', 'finance'] } });
    expect((await signIn(h, '+91 98410 22223')).body).toMatchObject({ user: { role: 'staff', teams: [] } });
    expect((await signIn(h, '+91 98410 33333')).body).toMatchObject({ user: { role: 'owner', teams: [] } });
  });
  it('a change replaces the set, a repeated team is stored once, and a stale version is a conflict', async () => {
    const { version } = await userRow(h, rajesh);
    expect((await h.asOwner('setUserTeams', { userId: rajesh, version: version - 1, teams: [] })).status).toBe(409);
    expect(await teamsOf(rajesh)).toEqual(['sales', 'finance']);
    expect((await h.asOwner('setUserTeams', { userId: rajesh, version, teams: ['order_tagging', 'order_tagging'] })).status).toBe(200);
    expect(await teamsOf(rajesh)).toEqual(['order_tagging']);
    const next = await userRow(h, rajesh);
    expect((await h.asOwner('setUserTeams', { userId: rajesh, version: next.version, teams: [] })).status).toBe(200);
    expect(await teamsOf(rajesh)).toEqual([]);
  });
  it('refuses a team that does not exist', async () => {
    const { version } = await userRow(h, deepak);
    expect((await h.asOwner('setUserTeams', { userId: deepak, version, teams: ['billing'] })).status).toBe(400);
    expect(await teamsOf(deepak)).toEqual([]);
  });
  it('is for the owner only: staff and a karigar are refused', async () => {
    const { version } = await userRow(h, deepak);
    const staff = await signIn(h, '+91 98410 22223');
    expect(await h.call('setUserTeams', { userId: deepak, version, teams: ['finance'] }, { session: staff.token ?? '' })).toEqual({ status: 403, body: OWNER_ONLY });
    expect(await teamsOf(deepak)).toEqual([]);
    await h.asOwner('createUser', { name: 'Vijay Kumar', phone: '+91 98400 40405', email: 'vijay2@example.com', role: 'karigar', karigarId: 'KG-08' });
    const { rows } = await h.pool.query(`select id from users where shop_id = $1 and name = 'Vijay Kumar'`, [h.shop.shopId]);
    await h.pool.query(`update users set status = 'active', password_hash = (select password_hash from users where id = $1) where id = $2`, [deepak, rows[0].id]);
    const karigar = await signIn(h, '+91 98400 40405');
    expect((await h.call('setUserTeams', { userId: deepak, version, teams: ['finance'] }, { session: karigar.token ?? '' })).status).toBe(403);
    expect(await teamsOf(deepak)).toEqual([]);
  });
  it('is refused for the owner and for a karigar, with a sentence', async () => {
    const owner = await userRow(h, h.ownerId);
    expect(await h.asOwner('setUserTeams', { userId: h.ownerId, version: owner.version, teams: ['finance'] })).toEqual(refused(TEAM_MESSAGES.staffOnly));
    const { rows } = await h.pool.query(`select id, version from users where shop_id = $1 and name = 'Vijay Kumar'`, [h.shop.shopId]);
    expect(await h.asOwner('setUserTeams', { userId: rows[0].id, version: rows[0].version, teams: ['finance'] })).toEqual(refused(TEAM_MESSAGES.staffOnly));
  });
  it('a new staff member can be added with teams; teams on a karigar are refused and add nobody', async () => {
    const add = await h.asOwner('createUser', { name: 'Anita Rao', phone: '+91 98410 44445', email: 'anita2@example.com', role: 'staff', teams: ['finance', 'order_tagging'] });
    expect(add.status).toBe(200);
    expect(await teamsOf(add.body.id as string)).toEqual(['order_tagging', 'finance']);
    const bad = await h.asOwner('createUser', { name: 'Mohan', phone: '+91 98410 55556', email: 'mohan2@example.com', role: 'karigar', karigarId: 'KG-09', teams: ['sales'] });
    expect(bad).toEqual(refused(TEAM_MESSAGES.staffOnly));
    expect((await h.pool.query(`select 1 from users where shop_id = $1 and name = 'Mohan'`, [h.shop.shopId])).rowCount).toBe(0);
  });
  it('a staff member moved to karigar loses their teams', async () => {
    const { version } = await userRow(h, rajesh);
    await h.asOwner('setUserTeams', { userId: rajesh, version, teams: ['sales', 'finance'] });
    const next = await userRow(h, rajesh);
    expect((await h.asOwner('updateUserRole', { userId: rajesh, version: next.version, role: 'karigar', karigarId: 'KG-10' })).status).toBe(200);
    expect(await teamsOf(rajesh)).toEqual([]);
  });
  it('the database keeps teams to staff and to the three known teams', async () => {
    await expect(h.pool.query(`update users set teams = '{finance}' where id = $1`, [h.ownerId])).rejects.toMatchObject({ code: '23514' });
    await expect(h.pool.query(`update users set teams = '{billing}' where id = $1`, [deepak])).rejects.toMatchObject({ code: '23514' });
  });
});
