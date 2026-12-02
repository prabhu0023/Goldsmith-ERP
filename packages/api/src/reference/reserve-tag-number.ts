/**
 * Reserve Next tag number (EP-15-S6). One atomic upsert on the shop's `tag_format` row moves the
 * counter and reads it, so two callers never get the same number. On first use the row starts
 * above the highest number on any piece (TAG-9404 or TAG-1126-9405 alike). A number handed out
 * is never handed out again, saved or not; the tag save still checks it (EP-15-S7). Formatted as
 * TAG-MMYY-NNNN with the server's shop month (Q2: the counter never resets). No audit entry:
 * no shop record changes until a tag is saved (AUDIT_EXEMPT_OPERATIONS).
 */
import { type contract, formatTagNumber } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
export const reserveTagNumber: Handler<typeof contract.reserveTagNumber> = async (tx, ctx) => {
  const { rows } = await tx.client.query<{ last_number: number }>(
    `insert into tag_format (shop_id, last_number)
     values ($1, (
       select coalesce(max(substring(tag_no from '^TAG-(?:[0-9]{4}-)?([0-9]{1,9})$')::int), 0) + 1
         from pieces where shop_id = $1
     ))
     on conflict (shop_id) do update set last_number = tag_format.last_number + 1
     returning last_number`,
    [ctx.shop.shopId],
  );
  return { ok: true, tagNo: formatTagNumber(rows[0].last_number, ctx.at.getTime()) };
};
