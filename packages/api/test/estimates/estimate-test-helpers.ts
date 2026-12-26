/**
 * Helpers for the touch-estimate tests: the production app on the customers harness (Rajesh Verma
 * staff in the sales and finance teams, Sanjay Seth owner, a karigar), plus Deepak Rao (sales and
 * finance), a sales-only and a finance-only staff member. The shop has the categories Nakas and
 * Deep Nakas, the purities 22K (916), 18K (750) and 95% (950), the stone types Pearl, Ruby and
 * Emerald, and two customers: Ravi Jewellers (add-ons Nakas 7.4 and Deep Nakas 5, rates Pearl 500,
 * Ruby 700, Emerald 1200 per gram) and Meena Gold House (Nakas 2.5, rates Pearl 400). The server
 * clock is SERVER_NOW, so the shop date is 2026-11-21 and the first estimate is EST-2026-001.
 */
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { addCustomer, type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import { addEntry, addInclusionType, addPurity } from '../reference/reference-test-helpers.js';
import { type HarnessOptions, newSession, newUser } from '../support/api-harness.js';

export interface EstimateHarness extends CustomersHarness {
  /** Sales and finance teams. */
  deepak: { id: string; session: string };
  salesOnly: { id: string; session: string };
  financeOnly: { id: string; session: string };
  ravi: { id: string; code: string };
  meena: { id: string; code: string };
}

export async function startEstimateHarness(options: HarnessOptions = {}): Promise<EstimateHarness> {
  const h = await startCustomersHarness(options);
  const staff = async (name: string, teams: Array<'sales' | 'finance'>) => {
    const id = await newUser(h.pool, h.shop, { name, role: 'staff', teams });
    return { id, session: await newSession(h.pool, h.shop, id) };
  };
  const deepak = await staff('Deepak Rao', ['sales', 'finance']);
  const salesOnly = await staff('Sales Sam', ['sales']);
  const financeOnly = await staff('Finance Fiona', ['finance']);
  await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Nakas', sortOrder: 1 });
  await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-002', name: 'Deep Nakas', sortOrder: 2 });
  await addPurity(h.pool, h.shop, { code: 'PUR-001', label: '22K', fineness: 916, sortOrder: 1 });
  await addPurity(h.pool, h.shop, { code: 'PUR-002', label: '18K', fineness: 750, sortOrder: 2 });
  await addPurity(h.pool, h.shop, { code: 'PUR-003', label: '95%', fineness: 950, sortOrder: 3 });
  await addInclusionType(h.pool, h.shop, { code: 'INC-001', name: 'Pearl', unit: 'g', sortOrder: 1 });
  await addInclusionType(h.pool, h.shop, { code: 'INC-002', name: 'Ruby', unit: 'g', sortOrder: 2 });
  await addInclusionType(h.pool, h.shop, { code: 'INC-003', name: 'Emerald', unit: 'g', sortOrder: 3 });
  const ravi = await addCustomer(h, { name: 'Ravi Jewellers', phone: '+919800005001' });
  const meena = await addCustomer(h, { name: 'Meena Gold House', phone: '+919800005002' });
  const out = Object.assign(h, { deepak, salesOnly, financeOnly, ravi, meena });
  await setTerms(out, ravi.id, { addOns: { 'CAT-001': 740, 'CAT-002': 500 }, rates: { 'INC-001': 50_000, 'INC-002': 70_000, 'INC-003': 120_000 } });
  await setTerms(out, meena.id, { addOns: { 'CAT-001': 250 }, rates: { 'INC-001': 40_000 } });
  return out;
}

/** Store a customer's terms straight into the tables: add-ons in basis points, rates in paise per gram, by list code. */
export async function setTerms(
  h: EstimateHarness,
  customerId: string,
  terms: { addOns?: Record<string, number>; rates?: Record<string, number> },
): Promise<void> {
  await h.pool.query('delete from customer_category_addons where shop_id = $1 and customer_id = $2', [h.shop.shopId, customerId]);
  await h.pool.query('delete from customer_stone_rates where shop_id = $1 and customer_id = $2', [h.shop.shopId, customerId]);
  for (const [code, bp] of Object.entries(terms.addOns ?? {})) {
    await h.pool.query(
      `insert into customer_category_addons (shop_id, customer_id, category_id, addon_bp)
       select $1, $2, id, $4 from categories where shop_id = $1 and code = $3`,
      [h.shop.shopId, customerId, code, bp],
    );
  }
  for (const [code, paise] of Object.entries(terms.rates ?? {})) {
    await h.pool.query(
      `insert into customer_stone_rates (shop_id, customer_id, inclusion_type_id, rate_paise)
       select $1, $2, id, $4 from inclusion_types where shop_id = $1 and code = $3`,
      [h.shop.shopId, customerId, code, paise],
    );
  }
}

export interface EstimatePieceOptions {
  tagNo: string;
  /** Units of 0.0001 g; 70.8200 g net by default. */
  grossUnits?: number;
  stoneUnits?: number;
  /** A purity code ("PUR-001"); null leaves purity_id empty. */
  purity?: string | null;
  /** The piece's purity text ("22K"); defaults to the purity row's label. Set it to read a piece by label only. */
  purityLabel?: string | null;
  category?: string | null;
  huid?: string | null;
  status?: 'in_stock' | 'draft';
  /** Stone rows in order: inclusion type code and weight units. */
  stones?: Array<{ type: string; weightUnits: number }>;
}

/** An in-stock piece with a purity, a category and stone rows; returns its uuid. */
export async function addEstimatePiece(h: EstimateHarness, o: EstimatePieceOptions): Promise<string> {
  const purity = o.purity === undefined ? 'PUR-001' : o.purity;
  const category = o.category === undefined ? 'CAT-001' : o.category;
  const labelOf = { 'PUR-001': '22K', 'PUR-002': '18K', 'PUR-003': '95%' } as Record<string, string>;
  const id = await addStockPiece(h.pool, h.shop, {
    tagNo: o.tagNo,
    name: `Piece ${o.tagNo}`,
    status: o.status ?? 'in_stock',
    purity: o.purityLabel === undefined ? (purity === null ? null : labelOf[purity]) : o.purityLabel,
    huid: o.huid ?? null,
    grossUnits: o.grossUnits ?? 708_200,
    stoneUnits: o.stoneUnits ?? 0,
  });
  if (purity !== null) {
    await h.pool.query(`update pieces set purity_id = (select id from purities where shop_id = $1 and code = $2) where id = $3`, [h.shop.shopId, purity, id]);
  }
  if (category !== null) {
    await h.pool.query(`update pieces set category_id = (select id from categories where shop_id = $1 and code = $2) where id = $3`, [h.shop.shopId, category, id]);
  }
  for (const [position, stone] of (o.stones ?? []).entries()) {
    await h.pool.query(
      `insert into piece_inclusions (shop_id, piece_id, position, inclusion_type_id, label, weight_units)
       select $1, $2, $3, id, name, $5 from inclusion_types where shop_id = $1 and code = $4`,
      [h.shop.shopId, id, position, stone.type, stone.weightUnits],
    );
  }
  return id;
}

export const refusedWith = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

/** Make an estimate for Ravi as Rajesh (sales and finance); the answer of createEstimate. */
export const makeEstimate = (h: EstimateHarness, tagNos: string[], extra: Record<string, unknown> = {}, session = h.session) =>
  h.call('createEstimate', { customerId: h.ravi.code, tagNos, ...extra }, { session });

/** Approve an estimate as Deepak (not its maker when Rajesh made it). */
export const approveAs = (h: EstimateHarness, estimateId: string, session = h.deepak.session) =>
  h.call('approveEstimate', { estimateId }, { session });

export async function readSheet(h: EstimateHarness, estimateId: string) {
  const res = await h.asOwner('readEstimate', { estimateId });
  if (res.status !== 200) throw new Error(`readEstimate failed: ${JSON.stringify(res.body)}`);
  return res.body.estimate as {
    id: string;
    status: string;
    customer: { id: string; name: string };
    note: string | null;
    approval: { code: string; by: string; at: string } | null;
    stockOut: { id: string; invoiceNo: string } | null;
    lines: Array<Record<string, unknown> & { stones: Array<Record<string, string>> }>;
    totals: Record<string, string | number>;
  };
}

export async function estimateCount(h: EstimateHarness): Promise<number> {
  return Number((await h.pool.query('select count(*) from estimates where shop_id = $1', [h.shop.shopId])).rows[0].count);
}

export async function estimateAudit(h: EstimateHarness, kind: string) {
  const { rows } = await h.pool.query<{
    entity_type: string;
    entity_id: string;
    reference: string | null;
    summary: string;
    detail: string | null;
    before_value: Record<string, unknown> | null;
    after_value: Record<string, unknown> | null;
  }>(
    `select entity_type, entity_id, reference, summary, detail, before_value, after_value
       from audit_entries where shop_id = $1 and kind = $2 order by at, id`,
    [h.shop.shopId, kind],
  );
  return rows;
}
