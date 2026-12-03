/**
 * Edit tokens (EP-25-S6, S8). A token is 6 digits from the platform's cryptographic random source,
 * kept in memory only until it is handed to the sender. The row keeps an HMAC-SHA256 of
 * `<token row id>:<digits>` keyed by SESSION_SECRET, so the 1 000 000 possible codes cannot be
 * looked up from a table without the key, and a hash is bound to its own row.
 *
 * The check at apply reads the latest token of the edit without a lock. A wrong code is counted
 * with one autocommit statement on the pool, so the count survives the refused request; the Ath
 * wrong code burns the token (`too_many_attempts`). Only a right code locks the row in the
 * operation's transaction and checks it is still unused, so two applies with one token cannot
 * both pass. Expiry is checked against the server clock, never the sweep's flag.
 */
import { createHmac, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { DomainError, EDIT_MESSAGES, TOKEN_TTL_MS } from '@goldsmith/shared';
import type pg from 'pg';
import type { ShopContext } from '../db/shop-context.js';
import type { Tx } from '../pipeline/operation-transaction.js';

/** Six digits, leading zeros kept. */
export function generateTokenDigits(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

/** The stored hash of a token: hex HMAC-SHA256 over `<id>:<digits>`. */
export function hashToken(secret: string, tokenId: string, digits: string): string {
  return createHmac('sha256', secret).update(`${tokenId}:${digits}`).digest('hex');
}

/** Constant-time comparison of two hex hashes. */
export function tokensMatch(a: string, b: string): boolean {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export interface IssuedToken {
  id: string;
  /** The plain value: hand it to the sender and forget it. */
  digits: string;
  issuedAt: Date;
  expiresAt: Date;
}

/** A new unused token for the edit, issued now and expiring TOKEN_TTL_MS later. */
export async function issueToken(tx: Tx, shop: ShopContext, editId: string, secret: string, at: Date): Promise<IssuedToken> {
  const id = randomUUID();
  const digits = generateTokenDigits();
  const expiresAt = new Date(at.getTime() + TOKEN_TTL_MS);
  await tx.client.query(
    `insert into edit_tokens (id, shop_id, edit_id, token_hash, issued_at, expires_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [id, shop.shopId, editId, hashToken(secret, id, digits), at, expiresAt],
  );
  return { id, digits, issuedAt: at, expiresAt };
}

export interface EnteredToken {
  editId: string;
  /** Six digits, spaces already stripped. */
  digits: string;
  secret: string;
  maxAttempts: number;
  at: Date;
}

interface TokenRow {
  id: string;
  token_hash: string;
  expires_at: Date;
  expired_at: Date | null;
  used_at: Date | null;
  used_reason: string | null;
}

/**
 * The id of the edit's latest token (an unused one first, so two issued at the same instant never hide the open one) when `digits` is it, locked in `tx`; else throws the
 * sentence: none or not delivered → ask for one, burnt → too many, past its expiry → expired,
 * wrong → not right (counted on `pool`, committed at once).
 */
export async function checkEnteredToken(pool: pg.Pool, tx: Tx, shop: ShopContext, entered: EnteredToken): Promise<string> {
  const { rows } = await tx.client.query<TokenRow>(
    `select id, token_hash, expires_at, expired_at, used_at, used_reason from edit_tokens
      where shop_id = $1 and edit_id = $2 order by (used_at is null) desc, issued_at desc, id desc limit 1`,
    [shop.shopId, entered.editId],
  );
  const token = rows[0];
  if (!token || token.used_reason === 'send_failed') throw new DomainError(EDIT_MESSAGES.askForToken);
  if (token.used_reason === 'too_many_attempts') throw new DomainError(EDIT_MESSAGES.tooManyWrong);
  if (token.used_at !== null) throw new DomainError(EDIT_MESSAGES.tokenWrong);
  if (token.expired_at !== null || entered.at.getTime() >= token.expires_at.getTime()) {
    throw new DomainError(EDIT_MESSAGES.tokenExpired);
  }
  if (!tokensMatch(hashToken(entered.secret, token.id, entered.digits), token.token_hash)) {
    const counted = await pool.query<{ attempts: number; burnt: boolean }>(
      `update edit_tokens
          set attempts = attempts + 1,
              used_at = case when attempts + 1 >= $3 then $4::timestamptz end,
              used_reason = case when attempts + 1 >= $3 then 'too_many_attempts' end
        where shop_id = $1 and id = $2 and used_at is null
        returning attempts, used_at is not null as burnt`,
      [shop.shopId, token.id, entered.maxAttempts, entered.at],
    );
    throw new DomainError(counted.rows[0]?.burnt ? EDIT_MESSAGES.tooManyWrong : EDIT_MESSAGES.tokenWrong);
  }
  const locked = await tx.client.query<{ used_at: Date | null; used_reason: string | null }>(
    'select used_at, used_reason from edit_tokens where shop_id = $1 and id = $2 for update',
    [shop.shopId, token.id],
  );
  const now = locked.rows[0];
  if (now?.used_at !== null) {
    throw new DomainError(now?.used_reason === 'too_many_attempts' ? EDIT_MESSAGES.tooManyWrong : EDIT_MESSAGES.tokenWrong);
  }
  return token.id;
}
