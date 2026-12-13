/**
 * The QC setting on a staff member: the owner switches it on or off (setUserQc, createUser), the
 * directory and the session show it, and a user who is no longer staff loses it. Not a role.
 */
import { USER_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { newUserWithPassword } from '../support/api-harness.js';
import { OWNER_ONLY, PASSWORD, refused, signIn, startUsersHarness, type UsersHarness, userRow } from './user-test-helpers.js';
describeDb('the QC setting on a staff member', () => {
  let h: UsersHarness;
  let rajesh: string;
  let deepak: string;
  beforeAll(async () => {
    h = await startUsersHarness();
    for (const code of ['KG-08', 'KG-09', 'KG-10']) await addKarigar(h.pool, h.shop, code);
    rajesh = await newUserWithPassword(h.pool, h.shop, { name: 'Rajesh Verma', phone: '+91 98410 11111', email: 'rajesh@example.com', password: PASSWORD });
    deepak = await newUserWithPassword(h.pool, h.shop, { name: 'Deepak Rao', phone: '+91 98410 22222', email: 'deepak@example.com', password: PASSWORD });
  });
  afterAll(async () => {
    await h?.close();
  });
  const canQc = async (id: string) => (await h.pool.query('select can_qc from users where id = $1', [id])).rows[0].can_qc as boolean;
  const listed = async () => {
    const res = await h.asOwner('listUsers', {});
    return new Map((res.body.items as Array<{ id: string; canQc: boolean }>).map((u) => [u.id, u.canQc]));
  };
  it('starts off, and the owner switches it on: one user_edited entry, the list and the next session read show it', async () => {
    expect(await canQc(rajesh)).toBe(false);
    const { version } = await userRow(h, rajesh);
    expect(await h.asOwner('setUserQc', { userId: rajesh, version, canQc: true })).toEqual({ status: 200, body: { ok: true } });
    expect(await canQc(rajesh)).toBe(true);
    expect(await userRow(h, rajesh)).toMatchObject({ version: version + 1 });
    const map = await listed();
    expect(map.get(rajesh)).toBe(true);
    expect(map.get(deepak)).toBe(false);
    const audit = await h.pool.query(
      `select kind, entity_id, summary, before_value, after_value from audit_entries where kind = 'user_edited' and entity_id = $1`,
      [rajesh],
    );
    expect(audit.rows).toEqual([
      {
        kind: 'user_edited',
        entity_id: rajesh,
        summary: 'Rajesh Verma can now do the QC check',
        before_value: { canQc: false },
        after_value: { canQc: true },
      },
    ]);
    expect((await signIn(h, '+91 98410 11111')).body).toMatchObject({ user: { role: 'staff', canQc: true } });
    expect((await signIn(h, '+91 98410 22222')).body).toMatchObject({ user: { role: 'staff', canQc: false } });
    expect((await signIn(h, '+91 98410 33333')).body).toMatchObject({ user: { role: 'owner', canQc: true } });
  });
  it('switching it off is audited and a stale version is a conflict', async () => {
    const { version } = await userRow(h, rajesh);
    expect((await h.asOwner('setUserQc', { userId: rajesh, version: version - 1, canQc: false })).status).toBe(409);
    expect(await canQc(rajesh)).toBe(true);
    expect((await h.asOwner('setUserQc', { userId: rajesh, version, canQc: false })).status).toBe(200);
    expect(await canQc(rajesh)).toBe(false);
    const audit = await h.pool.query(`select summary from audit_entries where kind = 'user_edited' and entity_id = $1 order by at, id`, [rajesh]);
    expect(audit.rows.map((r) => r.summary)).toContain('Rajesh Verma can no longer do the QC check');
  });
  it('is for the owner only', async () => {
    const { version } = await userRow(h, deepak);
    const staff = await signIn(h, '+91 98410 22222');
    expect(await h.call('setUserQc', { userId: deepak, version, canQc: true }, { session: staff.token ?? '' })).toEqual({ status: 403, body: OWNER_ONLY });
    expect(await canQc(deepak)).toBe(false);
  });
  it('is refused for the owner and for a karigar, with a sentence', async () => {
    const owner = await userRow(h, h.ownerId);
    expect(await h.asOwner('setUserQc', { userId: h.ownerId, version: owner.version, canQc: true })).toEqual(refused(USER_MESSAGES.qcStaffOnly));
    await h.asOwner('createUser', { name: 'Vijay Kumar', phone: '+91 98400 40404', email: 'vijay@example.com', role: 'karigar', karigarId: 'KG-08' });
    const { rows } = await h.pool.query(`select id, version from users where shop_id = $1 and name = 'Vijay Kumar'`, [h.shop.shopId]);
    expect(await h.asOwner('setUserQc', { userId: rows[0].id, version: rows[0].version, canQc: true })).toEqual(refused(USER_MESSAGES.qcStaffOnly));
  });
  it('a new staff member can be added with QC on; QC on a karigar is refused and adds nobody', async () => {
    const add = await h.asOwner('createUser', { name: 'Anita Rao', phone: '+91 98410 44444', email: 'anita@example.com', role: 'staff', canQc: true });
    expect(add.status).toBe(200);
    expect(await canQc(add.body.id as string)).toBe(true);
    const bad = await h.asOwner('createUser', { name: 'Mohan', phone: '+91 98410 55555', email: 'mohan@example.com', role: 'karigar', karigarId: 'KG-09', canQc: true });
    expect(bad).toEqual(refused(USER_MESSAGES.qcStaffOnly));
    expect((await h.pool.query(`select 1 from users where shop_id = $1 and name = 'Mohan'`, [h.shop.shopId])).rowCount).toBe(0);
  });
  it('a staff member moved to karigar loses QC', async () => {
    const { version } = await userRow(h, rajesh);
    await h.asOwner('setUserQc', { userId: rajesh, version, canQc: true });
    const next = await userRow(h, rajesh);
    expect((await h.asOwner('updateUserRole', { userId: rajesh, version: next.version, role: 'karigar', karigarId: 'KG-10' })).status).toBe(200);
    expect(await canQc(rajesh)).toBe(false);
  });
  it('the database keeps QC to staff', async () => {
    await expect(h.pool.query(`update users set can_qc = true where id = $1`, [h.ownerId])).rejects.toMatchObject({ code: '23514' });
  });
});
