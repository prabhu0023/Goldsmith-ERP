/**
 * List Setting Changes (EP-13-S3 AC4): the owner's history of accepted rule changes, newest
 * first, one page at a time, each with key, before, after, actor and time. Staff and karigar are
 * refused; other audit entries and other shops' changes are not listed.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb, newShop } from '../db/db-test-helpers.js';
import { newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { karigarSession, settingsVersion } from './settings-test-helpers.js';

interface Item {
  id: string;
  at: string;
  atLocal: string;
  key: string;
  before: unknown;
  after: unknown;
  actorName: string;
  summary: string | null;
}

describeDb('List Setting Changes (EP-13-S3 AC4)', () => {
  let h: UsersHarness;
  let karigar: string;
  let now = new Date('2026-11-21T10:00:00.000Z');

  beforeAll(async () => {
    h = await startUsersHarness({ clock: { now: () => new Date(now.getTime()) } });
    karigar = await karigarSession(h);
    const changes: Array<[string, unknown]> = [
      ['leadSlaHours', 6],
      ['pricingEnabled', true],
      ['ageingThresholdDays', 90],
    ];
    for (const [i, [key, value]] of changes.entries()) {
      now = new Date(Date.UTC(2026, 10, 21, 10, i));
      const res = await h.asOwner('setSetting', { key, value, version: await settingsVersion(h) });
      expect(res.status).toBe(200);
    }
    // Not a setting change, and another shop's change: neither is listed.
    await h.asOwner('createUser', { name: 'Deepak Rao', phone: '+91 98410 44444', email: 'deepak@example.test', role: 'staff' }, 'k-1');
    const other = await newShop(h.pool, 'Other history shop');
    const someone = await newUser(h.pool, other, { name: 'Someone Else', role: 'owner' });
    await h.pool.query(
      `insert into audit_entries (shop_id, at, actor_id, actor_name, actor_role, kind, entity_type, entity_id, reference, summary,
                                  before_value, after_value)
       values ($1, '2026-11-21T11:00:00Z', $2, 'Someone Else', 'owner', 'setting_changed', 'setting', 'leadSlaHours', 'leadSlaHours',
               'leadSlaHours 8 → 2', '{"leadSlaHours": 8}', '{"leadSlaHours": 2}')`,
      [other.shopId, someone],
    );
  });

  afterAll(async () => {
    await h?.close();
  });

  const list = (input: Record<string, unknown>, session = h.owner) => h.call('listSettingChanges', input, { session });

  it('EP-13-S3 AC4: newest first, each with key, before, after, actor and time', async () => {
    const res = await list({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, nextCursor: null, pageSize: 50 });
    expect(res.body.items).toEqual([
      {
        id: expect.any(String),
        at: '2026-11-21T10:02:00.000Z',
        atLocal: '2026-11-21T15:32:00.000+05:30',
        key: 'ageingThresholdDays',
        before: null,
        after: 90,
        actorName: 'Sanjay Seth',
        summary: 'ageingThresholdDays (empty) → 90',
      },
      {
        id: expect.any(String),
        at: '2026-11-21T10:01:00.000Z',
        atLocal: '2026-11-21T15:31:00.000+05:30',
        key: 'pricingEnabled',
        before: false,
        after: true,
        actorName: 'Sanjay Seth',
        summary: 'pricingEnabled false → true',
      },
      {
        id: expect.any(String),
        at: '2026-11-21T10:00:00.000Z',
        atLocal: '2026-11-21T15:30:00.000+05:30',
        key: 'leadSlaHours',
        before: 8,
        after: 6,
        actorName: 'Sanjay Seth',
        summary: 'leadSlaHours 8 → 6',
      },
    ]);
  });

  it('EP-13-S3 AC4: one page at a time; the cursor gives the next page and the last has no cursor', async () => {
    const first = await list({ pageSize: 2 });
    expect((first.body.items as Item[]).map((i) => i.key)).toEqual(['ageingThresholdDays', 'pricingEnabled']);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await list({ pageSize: 2, cursor: first.body.nextCursor });
    expect((second.body.items as Item[]).map((i) => i.key)).toEqual(['leadSlaHours']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('EP-13-S3 AC4: a cursor that is not one of ours is a validation error', async () => {
    const res = await list({ cursor: 'not-a-cursor' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'cursor' });
  });

  it('EP-13-S3 AC4: staff (Rajesh Verma) and a karigar get forbidden', async () => {
    const forbidden = { status: 403, body: { code: 'forbidden', message: 'Only the owner can see the history of the shop rules.' } };
    expect(await list({}, h.session)).toEqual(forbidden);
    expect(await list({}, karigar)).toEqual(forbidden);
  });
});
