/**
 * Customer terms (touch estimates): a touch add-on per category and a rate per stone type, held per
 * customer. readCustomerTerms and setCustomerTerms: the figures, replace semantics, who may set them,
 * the audit entry. Plus business name and GSTIN on the customer.
 */
import { TEAM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEntry, addInclusionType } from '../reference/reference-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { addCustomer, auditCount, type CustomersHarness, customerAudit, customerRow, startCustomersHarness } from './customer-test-helpers.js';
const CATEGORIES = [
  'Light weight semi Nakas',
  'Light weight semi Nakas with casting',
  'Semi Nakas',
  'Semi Nakas Special',
  'Semi Nakas With EF',
  'Chettinad',
  'Nakas',
  'Deep Nakas',
];
describeDb('customer terms (touch estimates)', () => {
  let h: CustomersHarness;
  let ravi: string;
  let meena: string;
  let financeStaff: string;
  let salesStaff: string;
  let noTeamStaff: string;
  const cat = (i: number) => `CAT-${String(i + 1).padStart(3, '0')}`;
  const setTerms = (session: string, body: Record<string, unknown>) => h.call('setCustomerTerms', body, { session });
  const readTerms = async (customerId: string) => (await h.asOwner('readCustomerTerms', { customerId })).body;
  const figures = async (customerId: string) => {
    const body = (await readTerms(customerId)) as {
      addOns: Array<{ categoryId: string; name: string; addOn: string | null; retired: boolean }>;
      stoneRates: Array<{ inclusionTypeId: string; name: string; ratePerGram: string | null; retired: boolean }>;
    };
    return {
      addOns: Object.fromEntries(body.addOns.map((a) => [a.name, a.addOn])),
      rates: Object.fromEntries(body.stoneRates.map((r) => [r.name, r.ratePerGram])),
    };
  };
  beforeAll(async () => {
    h = await startCustomersHarness();
    for (const [i, name] of CATEGORIES.entries()) await addEntry(h.pool, h.shop, 'categories', { code: cat(i), name, sortOrder: i + 1 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-001', name: 'Pearl', unit: 'g', sortOrder: 1 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-002', name: 'Ruby', unit: 'g', sortOrder: 2 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-003', name: 'Emerald', unit: 'g', sortOrder: 3 });
    ravi = (await addCustomer(h, { name: 'Ravi Jewellers', phone: '+919800001001' })).code;
    meena = (await addCustomer(h, { name: 'Meena Gold House', phone: '+919800001002' })).code;
    financeStaff = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Finance Fiona', teams: ['finance'] }));
    noTeamStaff = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Plain Pat', teams: [] }));
    salesStaff = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Sales Sam', teams: ['sales'] }));
  });
  afterAll(async () => {
    await h?.close();
  });
  it('a customer with no terms reads every category and stone type with no figure', async () => {
    expect(await readTerms(ravi)).toEqual({
      ok: true,
      addOns: CATEGORIES.map((name, i) => ({ categoryId: cat(i), name, addOn: null, retired: false })),
      stoneRates: [
        { inclusionTypeId: 'INC-001', name: 'Pearl', ratePerGram: null, retired: false },
        { inclusionTypeId: 'INC-002', name: 'Ruby', ratePerGram: null, retired: false },
        { inclusionTypeId: 'INC-003', name: 'Emerald', ratePerGram: null, retired: false },
      ],
    });
  });
  it('the owner stores one figure per category and a rate per stone type, and they read back as typed', async () => {
    const addOns = CATEGORIES.map((_, i) => ({ categoryId: cat(i), addOn: ['7.4', '6.5', '5', '4.25', '3', '2', '1', '0'][i] }));
    const res = await h.asOwner('setCustomerTerms', {
      customerId: ravi,
      addOns,
      stoneRates: [
        { inclusionTypeId: 'INC-001', ratePerGram: '500' },
        { inclusionTypeId: 'INC-002', ratePerGram: '1250.5' },
      ],
    });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(await figures(ravi)).toEqual({
      addOns: Object.fromEntries(CATEGORIES.map((name, i) => [name, ['7.4', '6.5', '5', '4.25', '3', '2', '1', '0'][i]])),
      rates: { Pearl: '500.00', Ruby: '1250.50', Emerald: null },
    });
    const stored = await h.pool.query('select addon_bp from customer_category_addons a join customers c on c.shop_id = a.shop_id and c.id = a.customer_id where c.shop_id = $2 and c.code = $1 order by addon_bp desc', [ravi, h.shop.shopId]);
    expect(stored.rows.map((r) => r.addon_bp)).toEqual([740, 650, 500, 425, 300, 200, 100, 0]);
  });
  it('two customers hold different figures, and changing one never changes the other', async () => {
    const before = await figures(ravi);
    expect(
      (
        await h.asOwner('setCustomerTerms', {
          customerId: meena,
          addOns: [
            { categoryId: cat(6), addOn: '-2.5' },
            { categoryId: cat(2), addOn: '8' },
          ],
          stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram: '450' }],
        })
      ).status,
    ).toBe(200);
    const meenaFigures = await figures(meena);
    expect(meenaFigures.addOns).toMatchObject({ Nakas: '-2.5', 'Semi Nakas': '8', 'Deep Nakas': null });
    expect(meenaFigures.rates).toEqual({ Pearl: '450.00', Ruby: null, Emerald: null });
    expect(await figures(ravi)).toEqual(before);
    expect(before.addOns.Nakas).toBe('1');
    expect(before.rates.Pearl).toBe('500.00');
  });
  it('a save replaces the customer\'s terms: what is left out loses its figure', async () => {
    expect(
      (
        await h.asOwner('setCustomerTerms', {
          customerId: meena,
          addOns: [{ categoryId: cat(6), addOn: '0' }],
          stoneRates: [{ inclusionTypeId: 'INC-003', ratePerGram: '0' }],
        })
      ).status,
    ).toBe(200);
    const after = await figures(meena);
    expect(Object.entries(after.addOns).filter(([, v]) => v !== null)).toEqual([['Nakas', '0']]);
    expect(Object.entries(after.rates).filter(([, v]) => v !== null)).toEqual([['Emerald', '0.00']]);
    expect((await h.asOwner('setCustomerTerms', { customerId: meena, addOns: [], stoneRates: [] })).status).toBe(200);
    expect(Object.values((await figures(meena)).addOns).every((v) => v === null)).toBe(true);
    expect((await figures(ravi)).addOns['Semi Nakas']).toBe('5');
  });
  it('an unknown category or stone type is refused and nothing changes', async () => {
    const before = await figures(ravi);
    const unknownCategory = await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [{ categoryId: 'CAT-999', addOn: '1' }], stoneRates: [] });
    expect(unknownCategory).toEqual({ status: 400, body: { code: 'validation', message: 'Pick a category from the list.', field: 'addOns' } });
    const unknownStone = await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [], stoneRates: [{ inclusionTypeId: 'INC-999', ratePerGram: '1' }] });
    expect(unknownStone.status).toBe(400);
    expect(unknownStone.body).toMatchObject({ code: 'validation', field: 'stoneRates' });
    expect(await figures(ravi)).toEqual(before);
  });
  it('a retired category is refused unless the customer already holds a figure for it, and that figure stays listed', async () => {
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-090', name: 'Old Nakas', status: 'retired' });
    const refusal = await h.asOwner('setCustomerTerms', { customerId: meena, addOns: [{ categoryId: 'CAT-090', addOn: '1' }], stoneRates: [] });
    expect(refusal.status).toBe(400);
    expect(refusal.body).toMatchObject({ code: 'validation', field: 'addOns', message: 'Old Nakas is no longer on the category list.' });
    await h.pool.query(
      `insert into customer_category_addons (shop_id, customer_id, category_id, addon_bp)
       select $1, c.id, k.id, 300 from customers c, categories k where c.shop_id = $1 and c.code = $2 and k.shop_id = $1 and k.code = 'CAT-090'`,
      [h.shop.shopId, meena],
    );
    expect((await figures(meena)).addOns['Old Nakas']).toBe('3');
    expect((await readTerms(ravi)).addOns).not.toContainEqual(expect.objectContaining({ name: 'Old Nakas' }));
    const keep = await h.asOwner('setCustomerTerms', { customerId: meena, addOns: [{ categoryId: 'CAT-090', addOn: '3.5' }], stoneRates: [] });
    expect(keep.status).toBe(200);
    expect((await readTerms(meena)).addOns).toContainEqual({ categoryId: 'CAT-090', name: 'Old Nakas', addOn: '3.5', retired: true });
  });
  it('a figure out of range, badly written or repeated is refused', async () => {
    const before = await figures(ravi);
    for (const addOn of ['100.01', '-101', 'abc', '', '7.123']) {
      const res = await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [{ categoryId: cat(0), addOn }], stoneRates: [] });
      expect(res.status, addOn).toBe(400);
      expect(res.body, addOn).toMatchObject({ code: 'validation', field: 'addOns' });
    }
    for (const ratePerGram of ['-1', 'abc', '', '1.234', '1,000']) {
      const res = await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [], stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram }] });
      expect(res.status, ratePerGram).toBe(400);
      expect(res.body, ratePerGram).toMatchObject({ code: 'validation', field: 'stoneRates' });
    }
    const twice = await h.asOwner('setCustomerTerms', {
      customerId: ravi,
      addOns: [
        { categoryId: cat(0), addOn: '1' },
        { categoryId: cat(0), addOn: '2' },
      ],
      stoneRates: [],
    });
    expect(twice).toEqual({ status: 400, body: { code: 'validation', message: 'Each category can have only one add-on figure.', field: 'addOns' } });
    expect(await figures(ravi)).toEqual(before);
  });
  it('a stray field or a rupee-named field is a validation error', async () => {
    for (const extra of [{ priceINR: 1 }, { shopId: 'x' }]) {
      expect((await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [], stoneRates: [], ...extra })).status).toBe(400);
    }
    expect((await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [{ categoryId: cat(0), addOn: '1', extra: 1 }], stoneRates: [] })).status).toBe(400);
  });
  it('an unknown or erased customer is not_found', async () => {
    expect((await h.asOwner('setCustomerTerms', { customerId: 'CU-999', addOns: [], stoneRates: [] })).status).toBe(404);
    expect((await h.asOwner('readCustomerTerms', { customerId: 'CU-999' })).status).toBe(404);
    const erased = await addCustomer(h, { name: 'Erased customer', phone: null, status: 'erased', code: 'CU-903' });
    expect((await h.asOwner('readCustomerTerms', { customerId: erased.code })).status).toBe(404);
  });
  it('the owner and a finance staff member (the harness staff member too) may set terms; a sales-only staff member, a staff member with no team and a karigar may not', async () => {
    const body = { customerId: meena, addOns: [{ categoryId: cat(5), addOn: '9' }], stoneRates: [] };
    expect((await setTerms(financeStaff, body)).status).toBe(200);
    expect((await setTerms(h.session, body)).status).toBe(200);
    expect((await h.asOwner('setCustomerTerms', body)).status).toBe(200);
    expect((await figures(meena)).addOns.Chettinad).toBe('9');
    const before = await figures(meena);
    const refusal = { status: 422, body: { code: 'rule_refused', message: TEAM_MESSAGES.customerTermsFinance } };
    const changed = { ...body, addOns: [{ categoryId: cat(5), addOn: '1' }] };
    expect(await setTerms(salesStaff, changed)).toEqual(refusal);
    expect(await setTerms(noTeamStaff, changed)).toEqual(refusal);
    expect((await setTerms(h.karigar, changed)).status).toBe(403);
    expect(await figures(meena)).toEqual(before);
  });
  it('every staff member and the owner can read terms; a karigar cannot', async () => {
    for (const session of [h.owner, h.session, salesStaff, financeStaff]) {
      expect((await h.call('readCustomerTerms', { customerId: ravi }, { session })).status).toBe(200);
    }
    expect((await h.call('readCustomerTerms', { customerId: ravi }, { session: h.karigar })).status).toBe(403);
  });
  it('a team change takes effect on the next call, with no new sign-in', async () => {
    const id = await newUser(h.pool, h.shop, { name: 'Later Finance', teams: [] });
    const session = await newSession(h.pool, h.shop, id);
    const body = { customerId: ravi, addOns: [{ categoryId: cat(0), addOn: '1' }], stoneRates: [] };
    expect((await setTerms(session, body)).status).toBe(422);
    await h.pool.query(`update users set teams = '{finance}' where id = $1`, [id]);
    expect((await setTerms(session, body)).status).toBe(200);
  });
  it('writes one customer_terms_changed entry with the figures before and after as text, no name or phone', async () => {
    const c = await addCustomer(h, { name: 'Audit Subject', phone: '+919800001003', code: 'CU-902' });
    const entries0 = await auditCount(h);
    await h.asOwner('setCustomerTerms', { customerId: c.code, addOns: [{ categoryId: cat(6), addOn: '7.4' }], stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram: '500' }] });
    await h.asOwner('setCustomerTerms', { customerId: c.code, addOns: [{ categoryId: cat(6), addOn: '8' }], stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram: '500' }] });
    expect(await auditCount(h)).toBe(entries0 + 2);
    const entries = await customerAudit(h, 'customer_terms_changed', c.code);
    expect(entries).toHaveLength(2);
    // Both entries carry the same server time, so they are told apart by their before figures.
    const beforeCount = (e: (typeof entries)[number]) => ((e.before_value as { addOns: unknown[] }).addOns).length;
    const [first, second] = [...entries].sort((a, b) => beforeCount(a) - beforeCount(b));
    expect(first).toMatchObject({
      actor_id: h.ownerId,
      actor_role: 'owner',
      entity_type: 'customer',
      entity_id: c.code,
      summary: `Customer ${c.code} touch figures and stone rates changed`,
      before_value: { addOns: [], stoneRates: [] },
      after_value: { addOns: [{ category: 'Nakas', addOn: '7.4' }], stoneRates: [{ stoneType: 'Pearl', ratePerGram: '500.00' }] },
    });
    expect(second).toMatchObject({
      before_value: { addOns: [{ category: 'Nakas', addOn: '7.4' }] },
      after_value: { addOns: [{ category: 'Nakas', addOn: '8' }] },
    });
    expect(second.after_value).not.toHaveProperty('stoneRates');
    expect(JSON.stringify(entries)).not.toMatch(/Audit Subject|9800001003/);
  });
  it('saving the figures the customer already has changes nothing and writes no entry', async () => {
    const same = {
      customerId: ravi,
      addOns: [{ categoryId: cat(0), addOn: '1' }],
      stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram: '500.00' }],
    };
    expect((await h.asOwner('setCustomerTerms', same)).status).toBe(200);
    const entries = await auditCount(h);
    expect((await h.asOwner('setCustomerTerms', same)).status).toBe(200);
    expect(await auditCount(h)).toBe(entries);
  });
  it('a refused save writes no audit entry', async () => {
    const entries = await auditCount(h);
    await setTerms(salesStaff, { customerId: ravi, addOns: [{ categoryId: cat(0), addOn: '3' }], stoneRates: [] });
    await h.asOwner('setCustomerTerms', { customerId: ravi, addOns: [{ categoryId: 'CAT-999', addOn: '3' }], stoneRates: [] });
    expect(await auditCount(h)).toBe(entries);
  });
  it('business name and GSTIN: stored trimmed, the GSTIN upper-cased, read back, kept in the audit value; more than 15 characters is refused', async () => {
    const created = await h.asStaff('createCustomer', {
      name: 'Gst Buyer',
      phone: '98000 01004',
      group: 'Wholesale',
      businessName: '  Sri Lakshmi Jewellers ',
      gstin: ' 33aabcu9603r1zx ',
    });
    expect(created.status).toBe(200);
    const code = created.body.id as string;
    expect(await customerRow(h, code)).toMatchObject({ business_name: 'Sri Lakshmi Jewellers', gstin: '33AABCU9603R1ZX' });
    expect((await h.asStaff('readCustomer', { customerId: code })).body).toMatchObject({
      customer: { businessName: 'Sri Lakshmi Jewellers', gstin: '33AABCU9603R1ZX' },
    });
    const added = await customerAudit(h, 'customer_added', code);
    expect(added[0].after_value).toMatchObject({ businessName: 'Sri Lakshmi Jewellers', gstin: '33AABCU9603R1ZX' });
    const tooLong = await h.asStaff('createCustomer', { name: 'Too Long', phone: '98000 01005', group: 'Regular', gstin: '1234567890123456' });
    expect(tooLong).toEqual({ status: 400, body: { code: 'validation', message: 'A GSTIN has at most 15 characters.', field: 'gstin' } });
  });
  it('editing sets and clears the business name and GSTIN; an edit that changes neither writes nothing', async () => {
    const c = await addCustomer(h, { name: 'Edit Gst', phone: '+919800001006', code: 'CU-901' });
    const form = { customerId: c.code, name: 'Edit Gst', phone: '98000 01006', group: 'Regular' };
    expect((await h.asStaff('updateCustomer', { ...form, version: 1, businessName: 'Edit Traders', gstin: '29abcde1234f1z5' })).status).toBe(200);
    expect(await customerRow(h, c.code)).toMatchObject({ business_name: 'Edit Traders', gstin: '29ABCDE1234F1Z5', version: 2 });
    const edited = await customerAudit(h, 'customer_edited', c.code);
    expect(edited[0].before_value).toEqual({ businessName: null, gstin: null });
    expect(edited[0].after_value).toEqual({ businessName: 'Edit Traders', gstin: '29ABCDE1234F1Z5' });
    const entries = await auditCount(h);
    expect((await h.asStaff('updateCustomer', { ...form, version: 2, businessName: 'Edit Traders', gstin: '29ABCDE1234F1Z5' })).status).toBe(200);
    expect(await auditCount(h)).toBe(entries);
    expect((await h.asStaff('updateCustomer', { ...form, version: 2, businessName: '  ', gstin: '' })).status).toBe(200);
    expect(await customerRow(h, c.code)).toMatchObject({ business_name: null, gstin: null, version: 3 });
    expect((await h.asStaff('updateCustomer', { ...form, version: 3, gstin: 'x'.repeat(16) })).status).toBe(400);
  });
});
