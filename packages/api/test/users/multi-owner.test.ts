/** A shop may have several owners with equal rights; it always keeps one active owner (EP-05-S9). */
import { USER_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser, newUserWithPassword } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import {
  activationToken,
  auditOf,
  OWNER_ONLY,
  PASSWORD,
  refused,
  signIn,
  startUsersHarness,
  type UsersHarness,
  userRow,
} from './user-test-helpers.js';

describeDb('several owners (EP-05-S9)', () => {
  let h: UsersHarness;
  let deepak: string;
  beforeAll(async () => {
    h = await startUsersHarness();
    deepak = await newUser(h.pool, h.shop, { name: 'Deepak Rao', phone: '+91 90030 71145' });
  });
  afterAll(async () => {
    await h?.close();
  });
  const activeOwners = async () =>
    (
      await h.pool.query(`select id from users where shop_id = $1 and role = 'owner' and status = 'active'`, [h.shop.shopId])
    ).rows.map((r) => r.id as string);
  /** An active owner with a session, added directly. */
  const addOwner = async (name: string, phone: string) => {
    const id = await newUserWithPassword(h.pool, h.shop, { name, role: 'owner', phone, password: PASSWORD });
    return { id, session: await newSession(h.pool, h.shop, id) };
  };
  const as = (session: string, op: string, body: unknown) => h.call(op, body, { session });

  describe('the sole owner', () => {
    it('AC1: changing his own role to staff is refused and he stays owner', async () => {
      const before = await userRow(h, h.ownerId);
      const res = await h.asOwner('updateUserRole', { userId: h.ownerId, version: before.version, role: 'staff' });
      expect(res).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
      expect(await userRow(h, h.ownerId)).toEqual(before);
      expect(await auditOf(h, 'role_changed', h.ownerId)).toEqual([]);
    });
    it('AC2: deactivating himself is refused and nothing changes', async () => {
      const before = await userRow(h, h.ownerId);
      const res = await h.asOwner('deactivateUser', { userId: h.ownerId, version: before.version });
      expect(res).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
      expect(await userRow(h, h.ownerId)).toEqual(before);
      expect(await auditOf(h, 'user_deactivated', h.ownerId)).toEqual([]);
    });
  });

  describe('creating a second owner and acting as them', () => {
    let meera: string;
    let meeraSession: string;
    it('AC3: the owner adds an owner; the audit names the adding owner', async () => {
      const res = await h.asOwner('createUser', {
        name: 'Meera Iyer',
        phone: '+91 90030 71146',
        email: 'meera.iyer@example.com',
        role: 'owner',
      });
      expect(res.status).toBe(200);
      meera = res.body.id as string;
      expect(await userRow(h, meera)).toMatchObject({ role: 'owner', status: 'pending_activation', karigar_id: null });
      expect(h.mailer.messages().at(-1)).toMatchObject({ to: 'meera.iyer@example.com', subject: 'Set your JGD password' });
      const [entry] = await auditOf(h, 'user_added', meera);
      expect(entry).toMatchObject({ actor_id: h.ownerId, actor_role: 'owner', summary: 'Meera Iyer added as owner' });
    });
    it('AC4: the second owner activates, signs in, lands on decisions and has the owner rights', async () => {
      const token = activationToken(h, 'meera.iyer@example.com');
      expect((await h.auth('activateAccount', { token, password: PASSWORD })).status).toBe(200);
      const res = await signIn(h, '+91 90030 71146');
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ user: { userId: meera, name: 'Meera Iyer', role: 'owner' }, landingRoute: 'decisions' });
      meeraSession = res.token ?? '';
      const list = await as(meeraSession, 'listUsers', {});
      expect(list.status).toBe(200);
      expect((list.body.items as Array<{ name: string }>).map((u) => u.name)).toEqual(
        expect.arrayContaining(['Sanjay Seth', 'Meera Iyer', 'Deepak Rao']),
      );
      expect((await as(meeraSession, 'readAccessReview', {})).status).toBe(200);
    });
    it('AC5: the second owner adds and deactivates users; each audit entry names her, not the first owner', async () => {
      const add = await as(meeraSession, 'createUser', {
        name: 'Priya Sharma',
        phone: '+91 90030 71147',
        email: 'priya.sharma@example.com',
        role: 'staff',
      });
      expect(add.status).toBe(200);
      const priya = add.body.id as string;
      const off = await as(meeraSession, 'deactivateUser', { userId: deepak, version: (await userRow(h, deepak)).version });
      expect(off).toEqual({ status: 200, body: { ok: true } });
      expect(await auditOf(h, 'user_added', priya)).toMatchObject([{ actor_id: meera, actor_name: 'Meera Iyer', actor_role: 'owner' }]);
      expect(await auditOf(h, 'user_deactivated', deepak)).toMatchObject([{ actor_id: meera, actor_role: 'owner' }]);
      expect(await auditOf(h, 'user_added', meera)).toMatchObject([{ actor_id: h.ownerId }]);
      await h.asOwner('reactivateUser', { userId: deepak, version: (await userRow(h, deepak)).version });
    });
    it('AC6: with two active owners the access review lists both', async () => {
      const res = await h.asOwner('readAccessReview', {});
      const owners = (res.body.users as Array<{ name: string; role: string }>).filter((u) => u.role === 'owner');
      expect(owners.map((u) => u.name).sort()).toEqual(['Meera Iyer', 'Sanjay Seth']);
    });
  });

  describe('promoting', () => {
    it('AC7: a staff user and a karigar user can be promoted to owner; the karigar link is cleared', async () => {
      const staff = await newUser(h.pool, h.shop, { name: 'Rekha Nair', phone: '+91 90030 71150' });
      const kg = await addKarigar(h.pool, h.shop, 'KG-21');
      const karigar = await newUser(h.pool, h.shop, { name: 'Mahesh Soni', role: 'karigar', phone: '+91 90030 71151', karigarId: kg });
      for (const userId of [staff, karigar]) {
        const { version } = await userRow(h, userId);
        expect(await h.asOwner('updateUserRole', { userId, version, role: 'owner' })).toEqual({ status: 200, body: { ok: true } });
        expect(await userRow(h, userId)).toMatchObject({ role: 'owner', karigar_id: null });
        expect(await auditOf(h, 'role_changed', userId)).toMatchObject([{ actor_id: h.ownerId, actor_role: 'owner' }]);
      }
      await h.pool.query(`update users set status = 'deactivated' where id = any($1)`, [[staff, karigar]]);
    });
  });

  describe('last-owner protection', () => {
    it('AC8: with two active owners one can remove the other, then the last one is protected', async () => {
      const a = await addOwner('Owner A', '+91 90030 71160');
      const b = await addOwner('Owner B', '+91 90030 71161');
      const others = (await activeOwners()).filter((id) => id !== a.id && id !== b.id);
      await h.pool.query(`update users set status = 'deactivated' where id = any($1)`, [others]);
      expect(await h.call('listUsers', {}, { session: b.session })).toMatchObject({ status: 200 });
      const off = await as(a.session, 'deactivateUser', { userId: b.id, version: (await userRow(h, b.id)).version });
      expect(off).toEqual({ status: 200, body: { ok: true } });
      expect((await h.call('listUsers', {}, { session: b.session })).status).toBe(401);
      const self = await as(a.session, 'deactivateUser', { userId: a.id, version: (await userRow(h, a.id)).version });
      expect(self).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
      expect(await activeOwners()).toEqual([a.id]);
      // B comes back, A can then be demoted by B but B cannot demote the last owner A afterwards.
      await as(a.session, 'reactivateUser', { userId: b.id, version: (await userRow(h, b.id)).version });
      const bSession = await newSession(h.pool, h.shop, b.id);
      const demote = await as(bSession, 'updateUserRole', { userId: a.id, version: (await userRow(h, a.id)).version, role: 'staff' });
      expect(demote).toEqual({ status: 200, body: { ok: true } });
      const last = await as(bSession, 'updateUserRole', { userId: b.id, version: (await userRow(h, b.id)).version, role: 'staff' });
      expect(last).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
      expect(await activeOwners()).toEqual([b.id]);
    });
    it('AC9: an owner who has not activated yet does not count', async () => {
      const [only] = await activeOwners();
      await h.asOwner('createUser', { name: 'Pending Owner', phone: '+91 90030 71162', email: 'pending.owner@example.com', role: 'owner' });
      const res = await as(await newSession(h.pool, h.shop, only), 'deactivateUser', {
        userId: only,
        version: (await userRow(h, only)).version,
      });
      expect(res).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
      expect(await activeOwners()).toEqual([only]);
    });
    it('AC10: two owners deactivating each other at once: one wins, one is refused, one owner remains', async () => {
      const a = await addOwner('Owner C', '+91 90030 71163');
      const b = await addOwner('Owner D', '+91 90030 71164');
      await h.pool.query(`update users set status = 'deactivated' where id = any($1)`, [
        (await activeOwners()).filter((id) => id !== a.id && id !== b.id),
      ]);
      const versions = { [a.id]: (await userRow(h, a.id)).version, [b.id]: (await userRow(h, b.id)).version };
      const results = await releaseTogether([
        () => as(a.session, 'deactivateUser', { userId: b.id, version: versions[b.id] }),
        () => as(b.session, 'deactivateUser', { userId: a.id, version: versions[a.id] }),
      ]);
      const { losers } = expectExactlyOne(results);
      // The loser is refused by the guard, finds its own session already ended, or (when both
      // transactions hold the other's session row) is the deadlock victim and may retry.
      expect([
        refused(USER_MESSAGES.shopNeedsOwner).body,
        { code: 'unauthenticated', message: 'Sign in to continue.' },
        { code: 'internal', message: 'Something went wrong on the server. Please try again.' },
      ]).toContainEqual(losers[0].body);
      expect(await activeOwners()).toHaveLength(1);
    });
  });

  describe('non-owners are refused server-side', () => {
    it('AC11: staff and karigar sessions cannot create an owner, promote to owner or deactivate an owner', async () => {
      const staff = h.session;
      const kg = await addKarigar(h.pool, h.shop, 'KG-22');
      const karigarUser = await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar', phone: '+91 90030 71170', karigarId: kg });
      const karigar = await newSession(h.pool, h.shop, karigarUser);
      const [owner] = await activeOwners();
      const target = await newUser(h.pool, h.shop, { name: 'Vijay Kumar', phone: '+91 90030 71171' });
      const usersBefore = (await h.pool.query('select count(*) from users where shop_id = $1', [h.shop.shopId])).rows[0].count;
      const ownerBefore = await userRow(h, owner);
      const targetBefore = await userRow(h, target);
      for (const session of [staff, karigar]) {
        const calls: Array<[string, unknown]> = [
          ['createUser', { name: 'Sneaky', phone: '+91 90030 71172', email: 'sneaky@example.com', role: 'owner' }],
          ['updateUserRole', { userId: target, version: targetBefore.version, role: 'owner' }],
          ['deactivateUser', { userId: owner, version: ownerBefore.version }],
        ];
        for (const [op, body] of calls) expect(await as(session, op, body), op).toEqual({ status: 403, body: OWNER_ONLY });
      }
      expect((await h.pool.query('select count(*) from users where shop_id = $1', [h.shop.shopId])).rows[0].count).toBe(usersBefore);
      expect(await userRow(h, target)).toEqual(targetBefore);
      expect(await userRow(h, owner)).toEqual(ownerBefore);
    });
  });
});
