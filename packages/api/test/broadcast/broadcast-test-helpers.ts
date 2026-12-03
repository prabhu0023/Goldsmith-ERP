/**
 * Shared set-up for the EP-34 broadcast tests: the customers harness (Sanjay Seth the owner,
 * Rajesh Verma the staff member, Vijay Kumar a karigar), customers with a group and consent,
 * in-stock pieces, and the broadcast Meta templates stored as approved or pending. Nothing here
 * calls Meta: the fake provider only learns the template bodies.
 */
import { randomUUID } from 'node:crypto';
import type { Harness } from '../support/api-harness.js';
import { addCustomer, startCustomersHarness, type CustomersHarness } from '../customers/customer-test-helpers.js';
import type { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addStoredFile } from '../db/db-test-helpers.js';
import { addTemplate } from '../whatsapp/whatsapp-test-helpers.js';

export type BroadcastHarness = CustomersHarness;
export const startBroadcastHarness = (): Promise<BroadcastHarness> => startCustomersHarness();

export const NEW_TEXT = 'Namaste {name}, new pieces have just arrived at Jai Gulab Dev. Come and see them whenever you are free.';
export const FESTIVE_TEXT =
  'Namaste {name}, our Deepavali bridal collection is now in the showroom. A few antique Kundan pieces this year. Come and see them whenever you are free.';

/** Add `optedIn` opted-in and `notOptedIn` not opted-in active customers of a group, in one statement. */
export async function addGroup(
  h: Harness,
  group: string,
  counts: { optedIn: number; notOptedIn: number },
  status: 'active' | 'erased' = 'active',
): Promise<void> {
  const prefix = `${group.slice(0, 2).toUpperCase()}${randomUUID().slice(0, 4)}`;
  await h.pool.query(
    `insert into customers (shop_id, code, name, phone, customer_group, opted_in, status)
     select $1, $2 || '-' || n, 'Customer ' || n, '+91 8' || lpad((abs(hashtext($2 || n))::bigint % 1000000000)::text, 9, '0'),
            $3, n <= $4, $5
       from generate_series(1, $6::int) as n`,
    [h.shop.shopId, prefix, group, counts.optedIn, status, counts.optedIn + counts.notOptedIn],
  );
}

export const addNamed = (h: Harness, name: string, group: string, optedIn: boolean, code?: string) =>
  addCustomer(h, { name, phone: `+91 9${Math.floor(Math.random() * 1e9).toString().padStart(9, '0')}`, group, optedIn, code });

export interface PieceFixture {
  tag: string;
  name?: string;
  status?: 'in_stock' | 'stopped' | 'billed' | 'scrapped' | 'draft' | 'with_owner';
  grossUnits?: number;
  stoneUnits?: number;
  purity?: string;
  style?: string;
  collection?: string;
  inStockAt?: string;
  photo?: boolean;
}

/** Insert a piece (in stock, 48.65 g gross and 7.06 g stone by default); returns its id. */
export async function addStockPiece(h: Harness, p: PieceFixture): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into pieces (shop_id, location_id, tag_no, name, purity, style, collection, gross_units, stone_units, status, prev_status, in_stock_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
    [
      h.shop.shopId,
      h.shop.locationId,
      p.tag,
      p.name ?? `Piece ${p.tag}`,
      p.purity ?? '22K',
      p.style ?? null,
      p.collection ?? null,
      p.grossUnits ?? 486500,
      p.stoneUnits ?? 70600,
      p.status ?? 'in_stock',
      p.status === 'stopped' ? 'in_stock' : null,
      p.inStockAt ?? '2026-11-01T05:00:00Z',
    ],
  );
  if (p.photo) {
    const fileId = await addStoredFile(h.pool, h.shop, `FILE-2026-${p.tag.replace(/\D/g, '').padStart(5, '0')}`);
    await h.pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       values ($1, $2, $3, 'piece', $4, 'photo', 1, 'Test', now())`,
      [h.shop.shopId, `AT-${p.tag}`, fileId, rows[0].id],
    );
  }
  return rows[0].id;
}

/** Store the broadcast Meta templates (the plain and the pieces variant of festive and new) with a status. */
export async function storeBroadcastTemplates(
  h: Harness,
  status: 'approved' | 'pending' | 'rejected',
  fake?: FakeWhatsAppProvider,
  only: readonly string[] = ['festive', 'new'],
): Promise<void> {
  for (const code of only) {
    const text = code === 'festive' ? FESTIVE_TEXT : NEW_TEXT;
    const body = text.replace('{name}', '{{1}}');
    await addTemplate(h.pool, h.shop, { name: `broadcast_${code}`, purpose: 'broadcast', body, status }, fake);
    await addTemplate(
      h.pool,
      h.shop,
      { name: `broadcast_${code}_pieces`, purpose: 'broadcast', body: `${body}\nSee the pieces: {{2}}`, status, secretVariables: [2] },
      fake,
    );
  }
}

/** Every row a broadcast call may have written, counted: used to prove a read writes nothing. */
export async function writeCounts(h: Harness): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  for (const table of ['broadcasts', 'broadcast_pieces', 'broadcast_recipients', 'showcases', 'showcase_pieces', 'audit_entries', 'whatsapp_outbound_messages', 'pending_jobs']) {
    const { rows } = await h.pool.query<{ n: number }>(`select count(*)::int as n from ${table} where shop_id = $1`, [h.shop.shopId]);
    out[table] = rows[0].n;
  }
  return out;
}
