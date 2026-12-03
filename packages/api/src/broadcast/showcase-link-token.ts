/**
 * The public showcase link (EP-34-S14a, S13). The token is derived, not stored: HMAC-SHA256 with a
 * key made from SESSION_SECRET over the showcase's uuid and its link_seq, 256 bits as base64url.
 * The showcase row keeps only the SHA-256 of the token (public_link_token_hash), so a database
 * read, a job payload or an audit entry never holds a usable link, and the send job can rebuild
 * the link for each message. Each issue bumps link_seq, so a revoked showcase gets a new link and
 * the old one stops working. Changing SESSION_SECRET ends every link.
 */
import { createHash, createHmac } from 'node:crypto';
import { SHOWCASE_LINK_DAYS } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import { RowNotFoundError } from '../db/versioned.js';

/** The link key: HMAC(SESSION_SECRET, "goldsmith-showcase-links"), never the secret itself. */
export function showcaseLinkKey(sessionSecret: string): Buffer {
  return createHmac('sha256', sessionSecret).update('goldsmith-showcase-links').digest();
}

/** The token of a showcase's current link: base64url, 43 characters. */
export function deriveShowcaseToken(key: Buffer, showcaseUuid: string, linkSeq: number): string {
  return createHmac('sha256', key).update(`${showcaseUuid}:${linkSeq}`).digest('base64url');
}

/** What the showcase row stores: the SHA-256 of the token, in hex. */
export const hashShowcaseToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** The page address; the token is in the fragment, so it is never sent to a server or logged. */
export const showcaseLinkUrl = (appUrl: string, token: string): string => `${appUrl.replace(/\/+$/, '')}/showcase#t=${token}`;

export interface IssuedShowcaseLink {
  token: string;
  url: string;
  expiresAt: Date;
}

/**
 * Make a new link for a showcase: bump link_seq, store the token's hash and the expiry
 * (`now` plus SHOWCASE_LINK_DAYS days) and clear any revocation. Returns the raw token and
 * address for the caller to hand on; the token is not stored.
 */
export async function issueShowcaseLink(
  client: pg.Pool | pg.PoolClient,
  shop: ShopContext,
  { showcaseId, key, appUrl, now }: { showcaseId: string; key: Buffer; appUrl: string; now: Date },
): Promise<IssuedShowcaseLink> {
  const bumped = await client.query<{ link_seq: number }>(
    `update showcases set link_seq = link_seq + 1 where shop_id = $1 and id = $2 returning link_seq`,
    [shop.shopId, showcaseId],
  );
  if (bumped.rows.length === 0) throw new RowNotFoundError('Showcase', showcaseId);
  const token = deriveShowcaseToken(key, showcaseId, bumped.rows[0].link_seq);
  const expiresAt = new Date(now.getTime() + SHOWCASE_LINK_DAYS * 24 * 60 * 60 * 1000);
  await client.query(
    `update showcases set public_link_token_hash = $3, link_expires_at = $4, revoked_at = null where shop_id = $1 and id = $2`,
    [shop.shopId, showcaseId, hashShowcaseToken(token), expiresAt],
  );
  return { token, url: showcaseLinkUrl(appUrl, token), expiresAt };
}
