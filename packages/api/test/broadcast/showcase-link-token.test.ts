/** The showcase link token (EP-34-S14a): derived, hashed at rest, new on each issue. */
import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  deriveShowcaseToken,
  hashShowcaseToken,
  issueShowcaseLink,
  showcaseLinkKey,
  showcaseLinkUrl,
} from '../../src/broadcast/showcase-link-token.js';
import { describeDb, newShop, testPool } from '../db/db-test-helpers.js';
const SECRET = 'a-test-session-secret-of-at-least-32-characters';
describe('showcase link token (pure)', () => {
  const key = showcaseLinkKey(SECRET);
  const id = randomUUID();
  it('is the same for the same inputs and differs by sequence, showcase and secret', () => {
    expect(deriveShowcaseToken(key, id, 1)).toBe(deriveShowcaseToken(showcaseLinkKey(SECRET), id, 1));
    expect(deriveShowcaseToken(key, id, 1)).not.toBe(deriveShowcaseToken(key, id, 2));
    expect(deriveShowcaseToken(key, id, 1)).not.toBe(deriveShowcaseToken(key, randomUUID(), 1));
    expect(deriveShowcaseToken(key, id, 1)).not.toBe(deriveShowcaseToken(showcaseLinkKey(`${SECRET}x`), id, 1));
  });
  it('is 43 base64url characters (256 bits) and its hash is a different 64-character hex string', () => {
    const token = deriveShowcaseToken(key, id, 1);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const hash = hashShowcaseToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toBe(token);
    expect(hashShowcaseToken(token)).toBe(hash);
  });
  it('puts the token in the fragment and drops a trailing slash', () => {
    expect(showcaseLinkUrl('http://localhost:3005/', 'abc')).toBe('http://localhost:3005/showcase#t=abc');
    expect(showcaseLinkUrl('https://app.example.test', 'abc')).toBe('https://app.example.test/showcase#t=abc');
  });
});
describeDb('issueShowcaseLink', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });
  it('stores the hash and a 14 day expiry, never the token, and a re-issue replaces the link', async () => {
    const shop = await newShop(pool);
    const showcaseId = (
      await pool.query<{ id: string }>(`insert into showcases (shop_id, code, audience_group) values ($1, 'SC-2026-0001', 'All') returning id`, [
        shop.shopId,
      ])
    ).rows[0].id;
    const key = showcaseLinkKey(SECRET);
    const now = new Date('2026-03-14T04:00:00Z');
    const first = await issueShowcaseLink(pool, shop, { showcaseId, key, appUrl: 'http://localhost:3005', now });
    expect(first.url).toBe(`http://localhost:3005/showcase#t=${first.token}`);
    expect(first.expiresAt.toISOString()).toBe('2026-03-28T04:00:00.000Z');
    const row = (await pool.query('select * from showcases where id = $1', [showcaseId])).rows[0];
    expect(row.link_seq).toBe(1);
    expect(row.public_link_token_hash).toBe(hashShowcaseToken(first.token));
    expect(row.link_expires_at.toISOString()).toBe('2026-03-28T04:00:00.000Z');
    expect(JSON.stringify(row)).not.toContain(first.token);
    await pool.query('update showcases set revoked_at = now() where id = $1', [showcaseId]);
    const second = await issueShowcaseLink(pool, shop, { showcaseId, key, appUrl: 'http://localhost:3005', now });
    expect(second.token).not.toBe(first.token);
    expect(second.token).toBe(deriveShowcaseToken(key, showcaseId, 2));
    const after = (await pool.query('select link_seq, revoked_at, public_link_token_hash from showcases where id = $1', [showcaseId])).rows[0];
    expect(after).toMatchObject({ link_seq: 2, revoked_at: null, public_link_token_hash: hashShowcaseToken(second.token) });
  });
  it('does not touch another shop`s showcase', async () => {
    const a = await newShop(pool);
    const b = await newShop(pool);
    const id = (await pool.query<{ id: string }>(`insert into showcases (shop_id, code) values ($1, 'SC-1') returning id`, [b.shopId])).rows[0].id;
    await expect(
      issueShowcaseLink(pool, a, { showcaseId: id, key: showcaseLinkKey(SECRET), appUrl: 'http://x', now: new Date() }),
    ).rejects.toMatchObject({ code: 'ROW_NOT_FOUND' });
  });
});
