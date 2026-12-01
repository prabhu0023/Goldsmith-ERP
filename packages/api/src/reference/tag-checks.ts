/**
 * Tag number and HUID checks (EP-15-S7, S8) for the tag save of EP-21, called inside its
 * transaction. The service check gives the sentence; the unique indexes on pieces hold the rule
 * when two saves arrive at once, and `withTagUniqueViolations` / `withHuidUniqueViolations` turn
 * their violation into the same sentence.
 */
import { checkHuidFormat, huidUsedMessage, normaliseTagNumber, TAG_MESSAGES, tagUsedMessage } from '@goldsmith/shared';
import type { ShopContext } from '../db/shop-context.js';
import { ValidationError } from '../pipeline/api-errors.js';
import type { Tx } from '../pipeline/operation-transaction.js';
/** The tag number trimmed and upper-cased, refused when empty or on any other piece in any status. */
export async function assertTagNumberFree(tx: Tx, shop: ShopContext, raw: string, exceptPieceId?: string): Promise<string> {
  const tag = normaliseTagNumber(raw);
  if (tag === '') throw new ValidationError('tagNo', TAG_MESSAGES.empty);
  const { rows } = await tx.client.query(
    'select 1 from pieces where shop_id = $1 and tag_no = $2 and ($3::uuid is null or id <> $3::uuid)',
    [shop.shopId, tag, exceptPieceId ?? null],
  );
  if (rows.length > 0) throw new ValidationError('tagNo', tagUsedMessage(tag));
  return tag;
}
/** The piece's unique (shop_id, tag_no) constraint (migration 0003). */
export const TAG_UNIQUE_CONSTRAINT = 'pieces_shop_id_tag_no_key';
/** The piece's unique HUID index; a null HUID is not checked (migration 0003, Q3). */
export const HUID_UNIQUE_INDEX = 'pieces_shop_huid';
function uniqueViolation(err: unknown): { constraint?: string } | null {
  const { code, constraint } = (err ?? {}) as { code?: unknown; constraint?: unknown };
  if (code !== '23505') return null;
  return { constraint: typeof constraint === 'string' ? constraint : undefined };
}
/** Run `fn`; a duplicate tag number from the index answers "<tag> is already used on another piece.". */
export async function withTagUniqueViolations<T>(tag: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (uniqueViolation(err)?.constraint === TAG_UNIQUE_CONSTRAINT) throw new ValidationError('tagNo', tagUsedMessage(tag));
    throw err;
  }
}
/**
 * The HUID trimmed and upper-cased, or null when empty. A wrong format is refused with the rule;
 * one already on another piece is refused naming that piece's tag. `exceptTagNo` is the piece
 * being saved, so re-saving its own HUID passes.
 */
export async function assertHuidFree(tx: Tx, shop: ShopContext, raw: string | null | undefined, exceptTagNo?: string): Promise<string | null> {
  const checked = checkHuidFormat(raw);
  if (!checked.ok) throw new ValidationError('huid', checked.message);
  if (checked.huid === null) return null;
  const except = exceptTagNo === undefined ? null : normaliseTagNumber(exceptTagNo);
  const { rows } = await tx.client.query<{ tag_no: string }>(
    'select tag_no from pieces where shop_id = $1 and huid = $2 and ($3::text is null or tag_no <> $3) limit 1',
    [shop.shopId, checked.huid, except],
  );
  if (rows[0]) throw new ValidationError('huid', huidUsedMessage(checked.huid, rows[0].tag_no));
  return checked.huid;
}
/**
 * Run `fn` behind a savepoint; a duplicate HUID from the index rolls back to it and answers the
 * same sentence as `assertHuidFree`, naming the piece that holds the HUID.
 */
export async function withHuidUniqueViolations<T>(tx: Tx, shop: ShopContext, huid: string, fn: () => Promise<T>): Promise<T> {
  await tx.client.query('savepoint huid_unique');
  try {
    const result = await fn();
    await tx.client.query('release savepoint huid_unique');
    return result;
  } catch (err) {
    if (uniqueViolation(err)?.constraint !== HUID_UNIQUE_INDEX) throw err;
    await tx.client.query('rollback to savepoint huid_unique');
    const { rows } = await tx.client.query<{ tag_no: string }>('select tag_no from pieces where shop_id = $1 and huid = $2', [shop.shopId, huid]);
    throw new ValidationError('huid', huidUsedMessage(huid, rows[0]?.tag_no ?? 'another piece'));
  }
}
