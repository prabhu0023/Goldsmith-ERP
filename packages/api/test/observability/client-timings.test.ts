/**
 * Client timings (EP-37-S7 AC1, AC4, AC5; S8 AC1, AC2): createClientTiming stores one
 * client_timings row. A live event's delivery is measured against outbox_events.published_at,
 * with the client's clock corrected by the report's own offset; a screen load keeps its route,
 * load time and device type.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkLiveLatency } from '../../src/observability/live-latency.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { testRoute } from './alerts/alert-test-helpers.js';
const at = (ms: number): string => new Date(SERVER_NOW.getTime() + ms).toISOString();
const MIN = 60_000;
interface TimingRow {
  type: string;
  service: string;
  role: string;
  event_name: string | null;
  seq: number | null;
  route_id: string | null;
  value_ms: number;
  device_type: string | null;
  catch_up: boolean;
}
describeDb('EP-37-S7, S8 client timings', () => {
  let h: UsersHarness;
  let karigar: string;
  beforeAll(async () => {
    h = await startUsersHarness();
    karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar' }));
    // Two published live events: seq 41 published 2 s before the server's now, seq 42 5 s before.
    for (const [seq, publishedMs] of [
      [41, -2000],
      [42, -5000],
    ]) {
      await h.pool.query(
        `insert into outbox_events (shop_id, topic, payload, created_at, entity_type, entity_id, entity_version, audience, live_seq, published_at)
         values ($1, 'piece.billed', '{}', $2, 'piece', 'TAG-8841', 2, '{"channels":["role:staff"]}', $3, $2)`,
        [h.shop.shopId, at(publishedMs), seq],
      );
    }
  });
  afterAll(async () => {
    await h?.close();
  });
  const rows = async (type: string): Promise<TimingRow[]> =>
    (
      await h.pool.query<TimingRow>(
        `select type, service, role, event_name, seq, route_id, value_ms, device_type, catch_up
           from client_timings where shop_id = $1 and type = $2 order by seq nulls last, route_id`,
        [h.shop.shopId, type],
      )
    ).rows;
  const liveEvent = (seq: number, clientSkewMs: number, receivedAfterPublishMs: number, publishedMs: number, catchUp = false) => ({
    timing: {
      type: 'live_event',
      eventName: 'Piece billed by one staff member',
      seq,
      // The client's clock runs clientSkewMs ahead of the server's.
      receivedAt: at(publishedMs + receivedAfterPublishMs + clientSkewMs),
      sentAt: at(clientSkewMs),
      catchUp,
    },
  });
  it('S7 AC1: delivery is computed against published_at with a client clock 5 minutes fast', async () => {
    const res = await h.call('createClientTiming', liveEvent(41, 5 * MIN, 350, -2000), { session: h.session });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect(await rows('live_event')).toEqual([
      expect.objectContaining({ service: 'web', role: 'staff', event_name: 'Piece billed by one staff member', seq: 41, value_ms: 350, catch_up: false }),
    ]);
  });
  it('S7 AC4: a catch-up arrival is stored, flagged and left out of the median', async () => {
    // Replayed 4.8 s after publish on a client clock 3 minutes slow.
    const res = await h.call('createClientTiming', liveEvent(42, -3 * MIN, 4800, -5000, true), { session: h.session });
    expect(res.status).toBe(200);
    const stored = await rows('live_event');
    expect(stored.map((r) => [r.seq, r.value_ms, r.catch_up])).toEqual([
      [41, 350, false],
      [42, 4800, true],
    ]);
    const { route } = testRoute(h.pool, { now: () => SERVER_NOW });
    const result = await checkLiveLatency(h.pool, h.shop.shopId, SERVER_NOW, { route, windowMinutes: 15, minSamples: 1 });
    expect(result).toMatchObject({ samples: 1, medianMs: 350, alerted: false });
  });
  it('S7 AC5: no event content is stored; an unpublished seq or a delivery past the replay window is answered ok and not stored', async () => {
    const res = await h.call('createClientTiming', liveEvent(999, 0, 100, -1000), { session: h.session });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
    expect((await rows('live_event')).map((r) => r.seq)).toEqual([41, 42]);
    // A delivery longer than the 5-minute replay window cannot be real: answered ok, not stored.
    const crafted = await h.call('createClientTiming', liveEvent(41, 0, 6 * MIN, -1000), { session: h.session });
    expect(crafted.status).toBe(200);
    expect(crafted.body).toEqual({ ok: true });
    expect((await rows('live_event')).map((r) => r.seq)).toEqual([41, 42]);
    const all = await h.pool.query('select row_to_json(t)::text as json from client_timings t where shop_id = $1', [h.shop.shopId]);
    for (const { json } of all.rows) expect(json).not.toMatch(/TAG-8841|role:staff|audience|entity|user_id|Rajesh/);
  });
  it('S8 AC1, AC2: a screen load stores the route, load ms and device type; a karigar on k-jobs is service portal', async () => {
    const staff = await h.call('createClientTiming', { timing: { type: 'screen_load', routeId: 'stock-out', loadMs: 1840, deviceType: 'mobile' } }, { session: h.session });
    const portal = await h.call('createClientTiming', { timing: { type: 'screen_load', routeId: 'k-jobs', loadMs: 2600, deviceType: 'tablet' } }, { session: karigar });
    expect([staff.status, portal.status]).toEqual([200, 200]);
    expect(await rows('screen_load')).toEqual([
      expect.objectContaining({ route_id: 'k-jobs', value_ms: 2600, device_type: 'tablet', service: 'portal', role: 'karigar', seq: null }),
      expect.objectContaining({ route_id: 'stock-out', value_ms: 1840, device_type: 'mobile', service: 'web', role: 'staff', seq: null }),
    ]);
  });
  it('an unknown route id, an unknown event name or a negative load is a validation refusal', async () => {
    for (const timing of [
      { type: 'screen_load', routeId: 'not-a-screen', loadMs: 100, deviceType: 'desktop' },
      { type: 'screen_load', routeId: 'today', loadMs: -1, deviceType: 'desktop' },
      { type: 'screen_load', routeId: 'today', loadMs: 100, deviceType: 'watch' },
      { ...liveEvent(41, 0, 10, -2000).timing, eventName: 'Something else' },
      { type: 'page_view', routeId: 'today' },
    ]) {
      const res = await h.call('createClientTiming', { timing }, { session: h.session });
      expect(res.status, JSON.stringify(timing)).toBe(400);
      expect(res.body.code).toBe('validation');
    }
  });
  it('no session is refused unauthenticated and stores nothing', async () => {
    const before = (await rows('screen_load')).length;
    const res = await h.call('createClientTiming', { timing: { type: 'screen_load', routeId: 'today', loadMs: 100, deviceType: 'desktop' } });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('unauthenticated');
    expect(await rows('screen_load')).toHaveLength(before);
  });
});
