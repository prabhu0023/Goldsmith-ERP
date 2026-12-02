import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import type { RateLimiter, RateLimitInfo } from '../../src/pipeline/hooks.js';
import { createGeneralRateLimiter, type GeneralRateLimits } from '../../src/security/general-rate-limiter.js';
import { countHits, deleteExpiredCounters } from '../../src/security/rate-counter-store.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, newSession, newUser, SERVER_NOW, sessionCookie, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
/** The general API limit (EP-39-S3) with the real limiter and small limits, and FU-003. */
describeDb('general API rate limit (EP-39-S3, FU-003)', () => {
  let h: Harness;
  let limiter: RateLimiter;
  const seen: RateLimitInfo[] = [];
  // Each test counts in its own window (an hour apart) with its own address key, so tests never share counters.
  let hour = 0;
  /** A fresh limiter 15 s into its own 60 s window. */
  const freshLimiter = (limits: Partial<GeneralRateLimits>): RateLimiter => {
    hour += 1;
    const now = new Date(SERVER_NOW.getTime() + hour * 3600_000 + 15_000);
    return createGeneralRateLimiter({
      pool: h.pool,
      clock: { now: () => now },
      limits: { windowSeconds: 60, perUser: 100, perAddress: 100, ...limits },
      secret: `test-secret-${randomUUID()}`,
      shop: async () => h.shop.shopId,
    });
  };
  const list = (session?: string) => h.call('listAuditEntries', {}, session === undefined ? {} : { session });
  beforeAll(async () => {
    h = await startHarness({
      rateLimiter: (info) => {
        seen.push(info);
        return limiter(info);
      },
    });
  });
  afterAll(async () => {
    await h.close();
  });
  beforeEach(() => {
    seen.length = 0;
    h.captured.length = 0;
  });
  it('AC1: a user over the per-user limit is refused rate_limited and the service function does not run', async () => {
    limiter = freshLimiter({ perUser: 2 });
    expect((await list(h.session)).status).toBe(200);
    expect((await list(h.session)).status).toBe(200);
    const third = await list(h.session);
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({ code: 'rate_limited' });
    expect(Object.keys(third.body).sort()).toEqual(['code', 'message']);
    expect(h.captured).toHaveLength(2);
  });
  it('AC2: two users sharing an address, each under the per-user limit, are not refused', async () => {
    limiter = freshLimiter({ perUser: 2, perAddress: 10 });
    const other = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Anita Rao', role: 'staff' }));
    for (const session of [h.session, other, h.session, other]) expect((await list(session)).status).toBe(200);
    expect(h.captured).toHaveLength(4);
  });
  it('AC3: requests without a session are counted and refused per address', async () => {
    limiter = freshLimiter({ perAddress: 2 });
    expect((await list()).status).toBe(401);
    expect((await list()).status).toBe(401);
    expect((await list()).body).toMatchObject({ code: 'rate_limited' });
    // The address limit also covers a signed-in caller from the same address.
    expect((await list(h.session)).status).toBe(429);
    expect(h.captured).toHaveLength(0);
  });
  it('AC4: a refusal carries Retry-After and the seconds left in the window', async () => {
    limiter = freshLimiter({ perUser: 1 });
    expect((await list(h.session)).status).toBe(200);
    const res = await fetch(`${h.base}/api/ops/listAuditEntries`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sessionCookie(h.session) },
      body: '{}',
    });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('45');
    expect(await res.json()).toEqual({ code: 'rate_limited', message: 'Too many requests. Try again in 45 seconds.' });
  });
  it('Read Health is never counted', async () => {
    limiter = freshLimiter({ perAddress: 1 });
    for (let i = 0; i < 3; i += 1) {
      const res = await fetch(`${h.base}/health`);
      expect(res.status).not.toBe(429);
    }
    expect(seen.map((s) => s.operation)).toEqual(['readHealth', 'readHealth', 'readHealth']);
    // The address count is still 0: the first counted call passes.
    expect((await list(h.session)).status).toBe(200);
  });
  it('FU-003: an unknown operation is counted as unknownOperation, then answers not_found', async () => {
    limiter = freshLimiter({ perUser: 1 });
    const first = await h.call('noSuchOperation', {}, { session: h.session });
    expect(first).toEqual({ status: 404, body: { code: 'not_found', message: 'There is no operation named noSuchOperation.' } });
    expect(seen).toEqual([{ operation: 'unknownOperation', userId: h.userId, clientAddress: expect.any(String) }]);
    expect((await h.call('noSuchOperation', {}, { session: h.session })).status).toBe(429);
  });
  it('FU-003: GET /api/contract-version is counted as readContractVersion before the session check', async () => {
    limiter = freshLimiter({ perAddress: 1 });
    const anonymous = await fetch(`${h.base}/api/contract-version`);
    expect(anonymous.status).toBe(401);
    expect(seen.map((s) => s.operation)).toEqual(['readContractVersion']);
    const again = await fetch(`${h.base}/api/contract-version`, { headers: { cookie: sessionCookie(h.session) } });
    expect(again.status).toBe(429);
    expect(again.headers.get('retry-after')).toBe('45');
  });
  it('two concurrent requests at the limit: exactly one passes', async () => {
    limiter = freshLimiter({ perUser: 1 });
    const results = await releaseTogether([() => list(h.session), () => list(h.session)]);
    const { losers } = expectExactlyOne(results);
    expect(losers[0]).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
    expect(h.captured).toHaveLength(1);
  });
  it('the cleanup deletes only counters of finished windows', async () => {
    const at = new Date(SERVER_NOW.getTime() + 100 * 3600_000);
    const bucket = `general:user:${randomUUID()}`;
    await countHits(h.pool, { shopId: h.shop.shopId, buckets: [bucket], windowMs: 60_000, now: at });
    await countHits(h.pool, { shopId: h.shop.shopId, buckets: [bucket], windowMs: 60_000, now: new Date(at.getTime() + 60_000) });
    await deleteExpiredCounters(h.pool, { shopId: h.shop.shopId, now: new Date(at.getTime() + 60_000) });
    const { rows } = await h.pool.query<{ window_start: Date }>(
      'select window_start from rate_limit_counters where shop_id = $1 and bucket = $2',
      [h.shop.shopId, bucket],
    );
    expect(rows.map((r) => r.window_start.toISOString())).toEqual([new Date(at.getTime() + 60_000).toISOString()]);
  });
});
