/**
 * EP-13-S14: every accepted Set Setting records one `settings.changed` outbox row in its own
 * transaction, delivered as "Setting changed" (entity id = the key, version = the settings row's)
 * to owner and staff streams within about a second. A karigar stream gets nothing; a refused or
 * rolled-back write records nothing; a dropped staff stream catches up on reconnect.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, type LiveTestClient, sleep, startLiveHarness } from './live-test-helpers.js';

const NAME = 'Setting changed';
type Person = { id: string; token: string };

describeDb('EP-13-S14 settings.changed to owner and staff, not the karigar', () => {
  let h: LiveHarness;
  let sanjay: Person;
  let rajesh: Person;
  let vijay: Person;
  let owner: LiveTestClient;
  let staff: LiveTestClient;
  let karigar: LiveTestClient;

  beforeAll(async () => {
    h = await startLiveHarness();
    sanjay = await h.user('Sanjay Seth', 'owner');
    rajesh = await h.user('Rajesh Verma', 'staff');
    vijay = await h.user('Vijay Kumar', 'karigar');
    owner = await h.connect(sanjay.token);
    staff = await h.connect(rajesh.token);
    karigar = await h.connect(vijay.token);
  });

  afterAll(async () => {
    await h?.close();
  });

  const version = async () =>
    (await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [h.shop.shopId])).rows[0].version;
  const outboxCount = async () =>
    Number(
      (await h.pool.query('select count(*) from outbox_events where shop_id = $1 and topic = $2', [h.shop.shopId, 'settings.changed']))
        .rows[0].count,
    );
  const settingEvents = (c: LiveTestClient) => c.events().filter((e) => e.name === NAME);
  const set = async (key: string, value: unknown, token = sanjay.token) =>
    h.call('setSetting', { key, value, version: await version() }, token);

  it('EP-13-S14: lead timer 8 -> 6 reaches owner and staff within 1 second, with the key and the new version', async () => {
    const t0 = Date.now();
    expect(await set('leadSlaHours', 6)).toEqual({ status: 200, body: { ok: true } });
    await staff.waitFor((m) => m.type === 'event' && m.event.name === NAME, 1_000);
    expect(Date.now() - t0).toBeLessThan(1_000);
    const expected = { name: NAME, entityType: 'setting', entityId: 'leadSlaHours', entityVersion: await version() };
    expect(settingEvents(staff)).toEqual([expect.objectContaining(expected)]);
    await owner.waitFor((m) => m.type === 'event' && m.event.name === NAME, 1_000);
    expect(settingEvents(owner)).toEqual([expect.objectContaining(expected)]);
    expect(await outboxCount()).toBe(1);
  });

  it('EP-13-S14 AC4: Vijay Kumar (Karigar) receives no "Setting changed" event', async () => {
    expect((await set('pricingEnabled', true)).status).toBe(200);
    await owner.waitFor((m) => m.type === 'event' && m.event.entityId === 'pricingEnabled', 1_000);
    await sleep(200);
    expect(karigar.events().filter((e) => e.entityType === 'setting')).toEqual([]);
  });

  it('EP-13-S14 AC3: a refused, forbidden or stale write records and publishes nothing', async () => {
    const before = await outboxCount();
    const seen = settingEvents(staff).length;
    expect((await set('leadSlaHours', 0.5)).status).toBe(422);
    expect((await set('notifyChannels', { whatsapp: false, app: false, email: false })).status).toBe(422);
    expect((await set('leadSlaHours', 5, rajesh.token)).status).toBe(403);
    expect((await h.call('setSetting', { key: 'leadSlaHours', value: 5, version: 1 }, sanjay.token)).status).toBe(409);
    await sleep(300);
    expect(await outboxCount()).toBe(before);
    expect(settingEvents(staff)).toHaveLength(seen);
  });

  it('EP-13-S14 AC3: a change whose transaction rolls back (audit insert fails) publishes nothing', async () => {
    const before = await outboxCount();
    const seen = settingEvents(staff).length;
    const fn = `audit_refuse_live_${Date.now()}`;
    await h.pool.query(
      `create function ${fn}() returns trigger language plpgsql as $$
       begin
         if new.shop_id = '${h.shop.shopId}' then raise exception 'audit insert refused by the test'; end if;
         return new;
       end $$`,
    );
    try {
      await h.pool.query(`create trigger ${fn} before insert on audit_entries for each row execute function ${fn}()`);
      expect((await set('autoSendWishes', true)).status).toBe(500);
    } finally {
      await h.pool.query(`drop trigger if exists ${fn} on audit_entries`);
      await h.pool.query(`drop function if exists ${fn}()`);
    }
    await sleep(300);
    expect(await outboxCount()).toBe(before);
    expect(settingEvents(staff)).toHaveLength(seen);
  });

  it('EP-13-S14 AC6: Rajesh\'s dropped stream catches up from its last sequence number and sees the change', async () => {
    const first = await h.connect(rajesh.token);
    const from = first.hello?.seq as number;
    first.close();
    expect((await set('ageingThresholdDays', 90)).status).toBe(200);
    await owner.waitFor((m) => m.type === 'event' && m.event.entityId === 'ageingThresholdDays', 1_000);
    const back = await h.connect(rajesh.token, { lastEventId: from });
    await back.waitFor((m) => m.type === 'replayed');
    expect(back.events()).toEqual([
      expect.objectContaining({ name: NAME, entityId: 'ageingThresholdDays', entityVersion: await version() }),
    ]);
    back.close();
  });
});
