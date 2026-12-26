/**
 * Create Estimate (touch estimates): the figures of a line (touch, add-on, charged touch, fine gold,
 * stones, hallmark), the totals, the refusals and the snapshot.
 */
import { ESTIMATE_MESSAGES, TEAM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addCustomer } from '../customers/customer-test-helpers.js';
import {
  addEstimatePiece,
  type EstimateHarness,
  estimateAudit,
  estimateCount,
  makeEstimate,
  readSheet,
  refusedWith,
  setTerms,
  startEstimateHarness,
} from './estimate-test-helpers.js';

describeDb('createEstimate', () => {
  let h: EstimateHarness;
  beforeAll(async () => {
    h = await startEstimateHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  it('a 22K piece of 70.8200 g net with the customer figure 7.4 gets touch 91.6, add-on 7.4, charged 99 and fine gold 70.1118 g', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E101' });
    const res = await makeEstimate(h, ['TAG-E101'], { note: 'Diwali order' });
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'EST-2026-001' } });
    const sheet = await readSheet(h, 'EST-2026-001');
    expect(sheet).toMatchObject({ status: 'pending', approval: null, stockOut: null, note: 'Diwali order', customer: { id: h.ravi.code } });
    expect(sheet.lines).toEqual([
      expect.objectContaining({
        position: 1,
        tagNo: 'TAG-E101',
        categoryName: 'Nakas',
        purity: '22K',
        grossG: '70.8200',
        stoneG: '0.0000',
        netG: '70.8200',
        touch: '91.6',
        addOn: '7.4',
        addOnSource: 'customer',
        chargedTouch: '99',
        fineGold: '70.1118',
        stones: [],
        stoneAmount: '0.00',
        hallmarkCharge: '0.00',
      }),
    ]);
    expect(sheet.totals).toMatchObject({ count: 1, netG: '70.8200', fineGold: '70.1118' });
    const [entry] = await estimateAudit(h, 'estimate_created');
    expect(entry).toMatchObject({ entity_type: 'estimate', entity_id: 'EST-2026-001' });
    expect(JSON.stringify(entry)).not.toMatch(/Ravi|98000/);
  });

  it('an 18K piece gets charged touch 82.4', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E102', purity: 'PUR-002' });
    const id = (await makeEstimate(h, ['TAG-E102'])).body.id as string;
    expect((await readSheet(h, id)).lines[0]).toMatchObject({ touch: '75', addOn: '7.4', chargedTouch: '82.4', fineGold: '58.3557' });
  });

  it('two categories on one estimate use their own figures, and two customers hold different figures', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E103', category: 'CAT-001' });
    await addEstimatePiece(h, { tagNo: 'TAG-E104', category: 'CAT-002' });
    const ravi = (await makeEstimate(h, ['TAG-E103', 'TAG-E104'])).body.id as string;
    expect((await readSheet(h, ravi)).lines.map((l) => [l.tagNo, l.addOn, l.chargedTouch])).toEqual([
      ['TAG-E103', '7.4', '99'],
      ['TAG-E104', '5', '96.6'],
    ]);
    const meena = (await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-E103'] }, { session: h.session })).body.id as string;
    expect((await readSheet(h, meena)).lines[0]).toMatchObject({ addOn: '2.5', chargedTouch: '94.1' });
  });

  it('a piece with no category, or a category the customer has no figure for, gets add-on 0 with source none and the estimate is still made', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E105', category: null });
    await addEstimatePiece(h, { tagNo: 'TAG-E106', category: 'CAT-002' });
    const res = await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-E105', 'TAG-E106'] }, { session: h.session });
    expect(res.status).toBe(200);
    const sheet = await readSheet(h, res.body.id as string);
    expect(sheet.lines.map((l) => [l.categoryName, l.addOn, l.addOnSource, l.chargedTouch])).toEqual([
      [null, '0', 'none', '91.6'],
      ['Deep Nakas', '0', 'none', '91.6'],
    ]);
  });

  it('a stored add-on of 0 is the customer source, not none', async () => {
    const zero = (await addCustomer(h, { name: 'Zero Traders', phone: '+919800005003' })).id;
    await setTerms(h, zero, { addOns: { 'CAT-001': 0 } });
    await addEstimatePiece(h, { tagNo: 'TAG-E107' });
    const row = await h.pool.query<{ code: string }>('select code from customers where id = $1', [zero]);
    const res = await h.call('createEstimate', { customerId: row.rows[0].code, tagNos: ['TAG-E107'] }, { session: h.session });
    expect((await readSheet(h, res.body.id as string)).lines[0]).toMatchObject({ addOn: '0', addOnSource: 'customer' });
  });

  it('stone amounts follow the customer rates: 5397.00 and 2816.00 from the sample sheet, and the totals are sums of the lines', async () => {
    await addEstimatePiece(h, {
      tagNo: 'TAG-E108',
      grossUnits: 1_089_300,
      stoneUnits: 98_100,
      stones: [
        { type: 'INC-001', weightUnits: 73_500 },
        { type: 'INC-002', weightUnits: 24_600 },
      ],
    });
    await addEstimatePiece(h, {
      tagNo: 'TAG-E109',
      huid: 'HUID01',
      grossUnits: 500_000,
      stoneUnits: 47_000,
      stones: [
        { type: 'INC-001', weightUnits: 32_700 },
        { type: 'INC-002', weightUnits: 13_100 },
        { type: 'INC-003', weightUnits: 2_200 },
      ],
    });
    const id = (await makeEstimate(h, ['TAG-E108', 'TAG-E109'])).body.id as string;
    const sheet = await readSheet(h, id);
    expect(sheet.lines[0]).toMatchObject({ stoneAmount: '5397.00', hallmarkCharge: '0.00' });
    expect(sheet.lines[0].stones).toEqual([
      { type: 'Pearl', weightG: '7.3500', rate: '500.00', amount: '3675.00' },
      { type: 'Ruby', weightG: '2.4600', rate: '700.00', amount: '1722.00' },
    ]);
    expect(sheet.lines[1]).toMatchObject({ stoneAmount: '2816.00', hallmarkCharge: '25.00', huid: 'HUID01' });
    const fine = sheet.lines.map((l) => Number(String(l.fineGold).replace('.', '')));
    expect(sheet.totals).toMatchObject({
      count: 2,
      stoneAmount: '8213.00',
      hallmarkPieces: 1,
      hallmarkCharge: '25.00',
      grossG: '158.9300',
      stoneG: '14.5100',
      netG: '144.4200',
    });
    expect(sheet.totals.fineGold).toBe(`${Math.trunc((fine[0] + fine[1]) / 10000)}.${String((fine[0] + fine[1]) % 10000).padStart(4, '0')}`);
  });

  it('a used stone type with no customer rate refuses once, naming every missing type, and stores nothing', async () => {
    await addEstimatePiece(h, {
      tagNo: 'TAG-E110',
      stoneUnits: 30_000,
      stones: [
        { type: 'INC-001', weightUnits: 10_000 },
        { type: 'INC-002', weightUnits: 10_000 },
        { type: 'INC-003', weightUnits: 10_000 },
      ],
    });
    const before = await estimateCount(h);
    const res = await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-E110'] }, { session: h.session });
    expect(res).toEqual(refusedWith(ESTIMATE_MESSAGES.missingRates('Meena Gold House', ['Ruby', 'Emerald'])));
    expect(res.body.message).toBe("Set Meena Gold House's rate for Ruby and Emerald on the customer record before making this estimate.");
    expect(await estimateCount(h)).toBe(before);
    expect(Number((await h.pool.query('select count(*) from estimate_lines where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-E110'])).rows[0].count)).toBe(0);
  });

  it('a stone type with weight 0 is not used, and a stored rate of 0 counts as entered', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E111', stones: [{ type: 'INC-002', weightUnits: 0 }] });
    expect((await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-E111'] }, { session: h.session })).status).toBe(200);
    await addEstimatePiece(h, { tagNo: 'TAG-E112', stoneUnits: 20_000, stones: [{ type: 'INC-002', weightUnits: 20_000 }] });
    await setTerms(h, h.meena.id, { addOns: { 'CAT-001': 250 }, rates: { 'INC-001': 40_000, 'INC-002': 0 } });
    const res = await h.call('createEstimate', { customerId: h.meena.code, tagNos: ['TAG-E112'] }, { session: h.session });
    expect(res.status).toBe(200);
    expect((await readSheet(h, res.body.id as string)).lines[0]).toMatchObject({ stoneAmount: '0.00', stones: [{ type: 'Ruby', weightG: '2.0000', rate: '0.00', amount: '0.00' }] });
  });

  it('rounds the fine gold half-up at four decimals', async () => {
    // 10 units at 95.00 touch is 9.5 units: half-up gives 10.
    await addEstimatePiece(h, { tagNo: 'TAG-E113', purity: 'PUR-003', category: null, grossUnits: 10 });
    const id = (await makeEstimate(h, ['TAG-E113'])).body.id as string;
    expect((await readSheet(h, id)).lines[0]).toMatchObject({ netG: '0.0010', chargedTouch: '95', fineGold: '0.0010' });
    // 5 units at 99.00 is 4.95 units: rounds to 5.
    await addEstimatePiece(h, { tagNo: 'TAG-E114', grossUnits: 5 });
    const second = (await makeEstimate(h, ['TAG-E114'])).body.id as string;
    expect((await readSheet(h, second)).lines[0]).toMatchObject({ chargedTouch: '99', fineGold: '0.0005' });
  });

  it('reads the purity by label when the piece has no purity id', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E115', purity: null, purityLabel: '18K' });
    const id = (await makeEstimate(h, ['TAG-E115'])).body.id as string;
    expect((await readSheet(h, id)).lines[0]).toMatchObject({ purity: '18K', touch: '75' });
  });

  it('refuses a piece with no purity, a piece that is not in stock, an empty list and a blank customer; an unknown tag or customer is not found', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E116', purity: null, purityLabel: null });
    await addEstimatePiece(h, { tagNo: 'TAG-E117', status: 'draft' });
    const before = await estimateCount(h);
    expect(await makeEstimate(h, ['TAG-E116'])).toEqual(refusedWith(ESTIMATE_MESSAGES.noPurity('TAG-E116')));
    expect(await makeEstimate(h, ['TAG-E117'])).toEqual(refusedWith(ESTIMATE_MESSAGES.notInStock('TAG-E117')));
    expect(await makeEstimate(h, [])).toEqual(refusedWith(ESTIMATE_MESSAGES.noPieces));
    expect(await h.call('createEstimate', { customerId: '  ', tagNos: ['TAG-E101'] }, { session: h.session })).toEqual(refusedWith(ESTIMATE_MESSAGES.pickCustomer));
    expect((await makeEstimate(h, ['TAG-NOPE'])).status).toBe(404);
    expect((await h.call('createEstimate', { customerId: 'CU-9999', tagNos: ['TAG-E101'] }, { session: h.session })).status).toBe(404);
    expect(await estimateCount(h)).toBe(before);
  });

  it('validation: an unknown field such as a price, an empty tag text or a missing customer is refused as 400 and nothing is stored', async () => {
    const before = await estimateCount(h);
    expect((await h.call('createEstimate', { customerId: h.ravi.code, tagNos: ['TAG-E101'], price: 100 }, { session: h.session })).status).toBe(400);
    expect((await h.call('createEstimate', { customerId: h.ravi.code, tagNos: [''] }, { session: h.session })).status).toBe(400);
    expect((await h.call('createEstimate', { tagNos: ['TAG-E101'] }, { session: h.session })).status).toBe(400);
    expect(await estimateCount(h)).toBe(before);
  });

  it('a tag entered twice is one line, matched ignoring case', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E118' });
    const id = (await makeEstimate(h, ['TAG-E118', 'tag-e118'])).body.id as string;
    expect((await readSheet(h, id)).lines).toHaveLength(1);
  });

  it('only the owner and the sales team make an estimate: finance-only staff and a karigar are refused', async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E119' });
    const before = await estimateCount(h);
    expect(await makeEstimate(h, ['TAG-E119'], {}, h.financeOnly.session)).toEqual(refusedWith(TEAM_MESSAGES.estimateSales));
    expect((await makeEstimate(h, ['TAG-E119'], {}, h.karigar)).status).toBe(403);
    expect(await estimateCount(h)).toBe(before);
    expect((await makeEstimate(h, ['TAG-E119'], {}, h.salesOnly.session)).status).toBe(200);
    expect((await h.asOwner('createEstimate', { customerId: h.ravi.code, tagNos: ['TAG-E119'] })).status).toBe(200);
  });

  it("a later change of the customer's figures leaves the stored estimate unchanged", async () => {
    await addEstimatePiece(h, { tagNo: 'TAG-E120', stoneUnits: 10_000, stones: [{ type: 'INC-001', weightUnits: 10_000 }] });
    const id = (await makeEstimate(h, ['TAG-E120'])).body.id as string;
    const before = await readSheet(h, id);
    await setTerms(h, h.ravi.id, { addOns: { 'CAT-001': 100 }, rates: { 'INC-001': 99_900 } });
    await h.pool.query(`update pieces set purity_id = (select id from purities where shop_id = $1 and code = 'PUR-002') where shop_id = $1 and tag_no = 'TAG-E120'`, [h.shop.shopId]);
    await h.pool.query(`update categories set name = 'Renamed' where shop_id = $1 and code = 'CAT-001'`, [h.shop.shopId]);
    expect(await readSheet(h, id)).toEqual(before);
    expect(before.lines[0]).toMatchObject({ addOn: '7.4', categoryName: 'Nakas', stoneAmount: '500.00' });
  });
});
