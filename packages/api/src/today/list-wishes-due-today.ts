/**
 * List Wishes due today (EP-31-S9): today's birthdays and anniversaries that have not been wished,
 * taken from the wishes queue (EP-33) so the day, the erased customers and the sent wishes are
 * decided in one place. A row keeps only the customer's code, name, group, the occasion and one
 * line; the phone, the dates and the consent text stay behind.
 */
import { type contract, wishDueLine } from '@goldsmith/shared';
import type { Handler } from '../pipeline/registry.js';
import { listWishesQueue } from '../wishes/list-wishes-queue.js';
export const listWishesDueToday: Handler<typeof contract.listWishesDueToday> = async (tx, ctx) => {
  const queue = await listWishesQueue(tx, ctx, {});
  const items = queue.items
    .filter((row) => row.when === 'today' && row.action !== 'sent')
    .map((row) => ({
      customerId: row.customerId,
      name: row.name,
      group: row.group,
      occasion: row.occasion,
      line: wishDueLine({ group: row.group, lastPieceName: row.lastPieceName, pieceCount: row.pieceCount }),
    }));
  return { ok: true, count: items.length, items };
};
