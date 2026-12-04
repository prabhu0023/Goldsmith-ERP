/**
 * The general API limit on the showcase link (EP-34-S14a AC5, S14b; closes EP-39-S3 AC5 and the
 * "must be limited per address" part of FU-108), with the real limiter and small limits, as
 * general-rate-limit.test.ts does. Create Showcase Link is counted per signed-in user; the public
 * read (operation `readPublicShowcase`) has no user and is counted per client address.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startCustomersHarness, type CustomersHarness } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import type { RateLimiter, RateLimitInfo } from '../../src/pipeline/hooks.js';
import { createGeneralRateLimiter, type GeneralRateLimits } from '../../src/security/general-rate-limiter.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addStockPiece, readPublic } from '../broadcast/broadcast-test-helpers.js';
describeDb('showcase link rate limits (EP-34-S14, EP-39-S3 AC5)', () => {
  let h: CustomersHarness;
  let limiter: RateLimiter;
  const seen: RateLimitInfo[] = [];
  let hour = 0;
  /** A fresh limiter 15 s into its own 60 s window, so tests never share counters. */
  const freshLimiter = (limits: Partial<GeneralRateLimits>): RateLimiter => {
    hour += 1;
    const now = new Date(SERVER_NOW.getTime() + hour * 3600_000 + 15_000);
    return createGeneralRateLimiter({
      pool: h.pool,
      clock: { now: () => now },
      limits: { windowSeconds: 60, perUser: 1000, perAddress: 1000, ...limits },
      secret: `test-secret-${randomUUID()}`,
      shop: async () => h.shop.shopId,
    });
  };
  beforeAll(async () => {
    h = await startCustomersHarness({
      rateLimiter: (info) => {
        seen.push(info);
        return limiter(info);
      },
    });
  });
  afterAll(async () => {
    await h.close();
  });
  it('S14a AC5: repeated Create Showcase Link calls are refused rate_limited once the per-user limit is reached', async () => {
    limiter = freshLimiter({});
    await addStockPiece(h, { tag: 'TAG-9101' });
    const draft = await h.asStaff('createShowcaseDraft', { pieceIds: ['TAG-9101'] });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    const version = (await h.asStaff('readShowcaseDraft', { showcaseId: draft.body.id })).body.version;
    limiter = freshLimiter({ perUser: 2 });
    seen.length = 0;
    const first = await h.asStaff('createShowcaseLink', { showcaseId: draft.body.id, version });
    expect(first.status, JSON.stringify(first.body)).toBe(200);
    // The first call moved the version on, so a repeat with the old one is a conflict, but it is counted.
    expect((await h.asStaff('createShowcaseLink', { showcaseId: draft.body.id, version })).status).toBe(409);
    const third = await h.asStaff('createShowcaseLink', { showcaseId: draft.body.id, version });
    expect(third.status).toBe(429);
    expect(third.body).toMatchObject({ code: 'rate_limited' });
    expect(Object.keys(third.body).sort()).toEqual(['code', 'message']);
    expect(seen.map((s) => s.operation)).toEqual(['createShowcaseLink', 'createShowcaseLink', 'createShowcaseLink']);
  });
  it('S14b: the public read is counted as readPublicShowcase with no user and refused per address with Retry-After', async () => {
    limiter = freshLimiter({ perAddress: 2 });
    seen.length = 0;
    expect((await readPublic(h, 'made-up-token')).status).toBe(404);
    expect((await readPublic(h, 'made-up-token')).status).toBe(404);
    const res = await fetch(`${h.base}/api/showcase/read`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'made-up-token' }),
    });
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('45');
    expect(await res.json()).toEqual({ code: 'rate_limited', message: 'Too many requests. Try again in 45 seconds.' });
    expect(seen).toEqual(Array(3).fill({ operation: 'readPublicShowcase', userId: null, clientAddress: expect.any(String) }));
  });
});
