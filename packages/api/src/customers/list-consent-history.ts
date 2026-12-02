/**
 * List Consent history (EP-39-S1): one active customer's consent ledger, newest first by time
 * then entry order (`seq`), so the first entry is always the current consent. Keyset paged; the
 * cursor is the last entry's time and id, and the entry's `seq` breaks a same-instant tie. An
 * unknown, erased or other shop's customer is not_found. Read only: no audit entry.
 */
import { type contract, formatShopTime } from '@goldsmith/shared';
import { ValidationError } from '../pipeline/api-errors.js';
import { clampPageSize, decodeCursor, encodeCursor, INVALID_CURSOR_MESSAGE } from '../pipeline/paging.js';
import type { Handler } from '../pipeline/registry.js';
import { loadActiveCustomer } from './customer-store.js';

interface HistoryRow {
  id: string;
  kind: 'opt_in' | 'opt_out';
  source: 'counter' | 'whatsapp_reply' | 'form' | 'import';
  channel: 'whatsapp';
  at: Date;
  at_text: string;
  recorded_by_name: string | null;
  evidence_ref: string | null;
}

export const listConsentHistory: Handler<typeof contract.listConsentHistory> = async (tx, ctx, input) => {
  const customer = await loadActiveCustomer(tx.client, ctx.shop, input.customerId);
  const pageSize = clampPageSize(input.pageSize);
  const params: unknown[] = [ctx.shop.shopId, customer.id];
  let after = '';
  if (input.cursor !== undefined) {
    const [atText, id] = decodeCursor(input.cursor);
    params.push(atText, id);
    after = ` and (e.at, e.seq) < ($3::timestamptz,
      (select x.seq from consent_events x where x.shop_id = $1 and x.customer_id = $2 and x.id = $4::uuid))`;
  }
  params.push(pageSize + 1);
  const { rows } = await tx.client.query<HistoryRow>(
    `select e.id, e.kind, e.source, e.channel, e.at, e.at::text as at_text, u.name as recorded_by_name, e.evidence_ref
       from consent_events e
       left join users u on u.shop_id = e.shop_id and u.id = e.recorded_by
      where e.shop_id = $1 and e.customer_id = $2${after}
      order by e.at desc, e.seq desc
      limit $${params.length}`,
    params,
  ).catch((err: unknown) => {
    // A well-formed cursor whose time PostgreSQL cannot read (e.g. month 13): data exception.
    if (input.cursor !== undefined && String((err as { code?: unknown }).code ?? '').startsWith('22')) {
      throw new ValidationError('cursor', INVALID_CURSOR_MESSAGE);
    }
    throw err;
  });
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  const nextCursor = rows.length > pageSize && last ? encodeCursor([last.at_text, last.id]) : null;
  const items = page.map((row) => ({
    kind: row.kind,
    source: row.source,
    channel: row.channel,
    at: row.at.toISOString(),
    atLocal: formatShopTime(row.at.getTime()),
    recordedBy: row.recorded_by_name,
    evidenceRef: row.evidence_ref,
  }));
  return { ok: true, items, nextCursor, pageSize };
};
