/**
 * The public showcase read (EP-34-S14b): `POST /api/showcase/read` with `{ token }`. It has no
 * session, because the link is the capability, so it is not a contract operation (the operation
 * router needs a session). The token is in the JSON body, never in the URL, so no request log
 * line holds it. In order:
 *   1. the rate-limit hook, operation `readPublicShowcase`, no user, counted per client address
 *      (EP-39-S3 AC5);
 *   2. the token is hashed (SHA-256) and the showcase of the installation shop with that hash is
 *      looked up; the stored and computed hashes are compared in constant time;
 *   3. an unknown, malformed, expired (link_expires_at <= now) or revoked token all answer the same
 *      404 `{ ok: false, code: 'not_found', message: 'This showcase is no longer available.' }`,
 *      with nothing to say whether the token ever existed;
 *   4. otherwise the pieces that are in stock now, in the showcase's order, each with name, purity,
 *      style, pure gold and a signed display-photo address (null with no photo or no file
 *      storage). A sold or scrapped piece is gone on the next read. No id, tag, HUID, maker,
 *      supplier, date, customer, staff, price or value is ever read into the answer.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import { BROADCAST_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import express, { type Router } from 'express';
import type pg from 'pg';
import type { InstallationShop } from '../auth/installation-shop.js';
import { loadShopContext } from '../db/shop-context.js';
import { withTransaction } from '../db/transaction.js';
import { linkKey, signLink } from '../files/file-links.js';
import type { FilesDeps } from '../files/files-router.js';
import { RateLimitedError } from '../pipeline/api-errors.js';
import type { RateLimiter } from '../pipeline/hooks.js';
import { clientAddressOf } from '../pipeline/operation-router.js';
import type { Clock } from '../pipeline/server-clock.js';
import { hashShowcaseToken } from './showcase-link-token.js';
import { showcasePieces } from './showcase-store.js';
export const PUBLIC_SHOWCASE_PATH = '/api/showcase/read';
/** The operation name the rate limiter sees for the public read. */
export const READ_PUBLIC_SHOWCASE = 'readPublicShowcase';
export interface PublicShowcaseRouterDeps {
  pool?: pg.Pool;
  clock: Clock;
  rateLimiter: RateLimiter;
  installationShop: InstallationShop;
  maxBodyBytes: number;
  /** The files config of the files router; unset when object storage is off (photos are then null). */
  files?: FilesDeps;
}
const NOT_FOUND = { ok: false, code: 'not_found', message: BROADCAST_MESSAGES.showcaseGone } as const;
/** Constant-time equality of two hex hashes. */
const sameHash = (a: string, b: string): boolean => {
  const ha = createHash('sha256').update(a).digest();
  const hb = createHash('sha256').update(b).digest();
  return timingSafeEqual(ha, hb);
};
export function createPublicShowcaseRouter(deps: PublicShowcaseRouterDeps): Router {
  const { pool, clock, rateLimiter, installationShop, maxBodyBytes, files } = deps;
  const photoKey = files ? linkKey(files.linkSecret) : null;
  const router = express.Router();
  router.post(PUBLIC_SHOWCASE_PATH, express.json({ limit: maxBodyBytes }), async (req, res, next) => {
    try {
      const answer = await rateLimiter({ operation: READ_PUBLIC_SHOWCASE, userId: null, clientAddress: clientAddressOf(req) });
      if (!answer.allowed) throw new RateLimitedError(answer.retryAfterSeconds);
      if (!pool) throw new Error('No database is configured (DATABASE_URL is not set)');
      // Never cached: a sold piece must be gone on the next open.
      res.set('Cache-Control', 'no-store');
      const token: unknown = (req.body as { token?: unknown } | undefined)?.token;
      const body = typeof token === 'string' && token.length > 0 && token.length <= 200 ? await readShowcase(token) : null;
      if (body === null) {
        res.status(404).json(NOT_FOUND);
        return;
      }
      res.json(body);
    } catch (err) {
      next(err);
    }
  });
  async function readShowcase(token: string): Promise<{ ok: true; pieces: unknown[]; expiresAt: string } | null> {
    if (!pool) return null;
    const hash = hashShowcaseToken(token);
    return withTransaction(pool, async (client) => {
      const shopId = await installationShop(client);
      if (shopId === null) return null;
      const found = await client.query<{ id: string; hash: string; link_expires_at: Date | null; revoked_at: Date | null }>(
        `select id, public_link_token_hash as hash, link_expires_at, revoked_at from showcases
          where shop_id = $1 and public_link_token_hash = $2`,
        [shopId, hash],
      );
      const showcase = found.rows[0];
      const now = clock.now();
      if (!showcase || !sameHash(showcase.hash, hash)) return null;
      if (showcase.revoked_at !== null || showcase.link_expires_at === null || showcase.link_expires_at.getTime() <= now.getTime()) return null;
      const shop = await loadShopContext(client, shopId);
      const pieces = await showcasePieces(client, shop, showcase.id);
      return {
        ok: true as const,
        pieces: pieces
          .filter((p) => p.status === 'in_stock')
          .map((p) => ({
            name: p.name,
            purity: p.purity,
            style: p.style,
            pureGoldG: unitsToGrams(p.pure_units),
            photoUrl: photoKey && files && p.photo_file_id ? signLink(photoKey, p.photo_file_id, 'display', now, files.ttlSeconds).url : null,
          })),
        expiresAt: showcase.link_expires_at.toISOString(),
      };
    });
  }
  return router;
}
