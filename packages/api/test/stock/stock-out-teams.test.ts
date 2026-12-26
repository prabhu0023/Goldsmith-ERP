/**
 * Stock-out is for the finance team and the owner: staff with no team, or without finance, are refused
 * on every path (plain sale, sellSet, lead sale, memo sale) with the finance sentence and nothing is stored.
 * Finance staff and the owner sell; a karigar is refused by the central permission check.
 */
import { TEAM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addLineLead, addKindPiece, routeLineToPiece } from '../leads/lead-routing-helpers.js';
import { sendOut, startApprovalHarness, stockTags, type ApprovalHarness } from '../approvals/approval-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeSet, setRow, setWith, startSetsHarness, stockOutCount, type SetsHarness } from '../sets/set-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { pieceRow, refused, seedPiece } from './stock-test-helpers.js';
import { SALE, startStockOutHarness, stockOutRows, type StockOutHarness } from './stock-out-test-helpers.js';
const FINANCE = refused(TEAM_MESSAGES.stockOutFinance);
describeDb('Stock-out is for the finance team and the owner', () => {
  let h: StockOutHarness;
  let noTeam: string;
  let salesOnly: string;
  beforeAll(async () => {
    h = await startStockOutHarness();
    noTeam = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Nisha Pai', role: 'staff' }));
    salesOnly = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Sunil Das', role: 'staff', teams: ['sales', 'order_tagging'] }));
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tagNos: string[], session: string) => h.call('stockOut', { tagNos, ...SALE }, { session });
  it('refuses staff with no team, and staff without finance, and stores nothing', async () => {
    await seedPiece(h, 'TAG-TM-101');
    const before = (await stockOutRows(h)).length;
    expect(await sell(['TAG-TM-101'], noTeam)).toEqual(FINANCE);
    expect(await sell(['TAG-TM-101'], salesOnly)).toEqual(FINANCE);
    expect((await stockOutRows(h)).length).toBe(before);
    expect((await pieceRow(h, 'TAG-TM-101')).status).toBe('in_stock');
  });
  it('the gate comes before the other checks', async () => {
    expect(await h.call('stockOut', { tagNos: [], ...SALE }, { session: noTeam })).toEqual(FINANCE);
  });
  it('lets finance staff and the owner sell', async () => {
    await seedPiece(h, 'TAG-TM-102');
    await seedPiece(h, 'TAG-TM-103');
    expect((await sell(['TAG-TM-102'], h.session)).status).toBe(200);
    expect((await sell(['TAG-TM-103'], h.owner)).status).toBe(200);
    expect((await pieceRow(h, 'TAG-TM-102')).status).toBe('billed');
    expect((await pieceRow(h, 'TAG-TM-103')).status).toBe('billed');
  });
  it('a team given later takes effect on the next sale, with no new sign-in', async () => {
    await seedPiece(h, 'TAG-TM-104');
    expect(await sell(['TAG-TM-104'], noTeam)).toEqual(FINANCE);
    await h.pool.query(`update users set teams = '{finance}' where shop_id = $1 and name = 'Nisha Pai'`, [h.shop.shopId]);
    expect((await sell(['TAG-TM-104'], noTeam)).status).toBe(200);
  });
  it('refuses a karigar', async () => {
    await seedPiece(h, 'TAG-TM-105');
    const res = await sell(['TAG-TM-105'], h.karigar.session);
    expect(res.status).toBe(403);
    expect((await pieceRow(h, 'TAG-TM-105')).status).toBe('in_stock');
  });
});
describeDb('Sell Set is for the finance team and the owner', () => {
  let h: SetsHarness;
  let noTeam: string;
  beforeAll(async () => {
    h = await startSetsHarness();
    noTeam = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Nisha Pai', role: 'staff' }));
  });
  afterAll(async () => {
    await h?.close();
  });
  it('refuses staff with no team and leaves the set open; finance staff and the owner sell', async () => {
    const code = await setWith(h, ['TAG-TM-S01', 'TAG-TM-S02']);
    const before = await stockOutCount(h);
    expect(await h.call('sellSet', { setId: code, ...SALE }, { session: noTeam })).toEqual(FINANCE);
    expect(await stockOutCount(h)).toBe(before);
    expect(await setRow(h, code)).toMatchObject({ status: 'open', stock_out: null });
    expect((await pieceRow(h, 'TAG-TM-S01')).status).toBe('in_stock');
    expect((await h.call('sellSet', { setId: code, ...SALE }, { session: h.session })).status).toBe(200);
    const other = await setWith(h, ['TAG-TM-S03'], 'Festival set');
    expect((await h.call('sellSet', { setId: other, ...SALE }, { session: h.owner })).status).toBe(200);
  });
  it('a karigar is refused', async () => {
    const code = await makeSet(h, 'Gift set');
    expect((await h.call('sellSet', { setId: code, ...SALE }, { session: h.karigar.session })).status).toBe(403);
  });
});
describeDb('Lead and memo sales are for the finance team and the owner', () => {
  let h: ApprovalHarness;
  let noTeam: string;
  beforeAll(async () => {
    h = await startApprovalHarness();
    noTeam = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Nisha Pai', role: 'staff' }));
    await stockTags(h, 'TAG-TM-M1', 'TAG-TM-M2');
  });
  afterAll(async () => {
    await h?.close();
  });
  const stockOuts = async () => (await h.pool.query('select 1 from stock_outs where shop_id = $1', [h.shop.shopId])).rowCount;
  it('refuses a lead sale from staff with no team, then lets finance staff sell it', async () => {
    await addLineLead(h, 'LD-2026-701', [{ name: 'Ring' }], 'being_worked', h.userId);
    await routeLineToPiece(h, 'LD-2026-701', 0, await addKindPiece(h, 'TAG-TM-L1', 'Ring'));
    await h.pool.query(`update leads set customer_id = (select id from customers where shop_id = $1 and code = $2) where shop_id = $1 and code = 'LD-2026-701'`, [
      h.shop.shopId,
      h.customer,
    ]);
    const before = await stockOuts();
    expect(await h.call('stockOut', { tagNos: ['TAG-TM-L1'], ...SALE, leadId: 'LD-2026-701' }, { session: noTeam })).toEqual(FINANCE);
    expect(await stockOuts()).toBe(before);
    expect((await pieceRow(h, 'TAG-TM-L1')).status).toBe('in_stock');
    expect((await h.asStaff('stockOut', { tagNos: ['TAG-TM-L1'], ...SALE, leadId: 'LD-2026-701' })).status).toBe(200);
  });
  it('refuses a memo sale from staff with no team, then lets finance staff sell it', async () => {
    const code = (await sendOut(h, ['TAG-TM-M1', 'TAG-TM-M2'])).body.id as string;
    const before = await stockOuts();
    const body = { tagNos: ['TAG-TM-M1'], ...SALE, approvalId: code };
    expect(await h.call('stockOut', body, { session: noTeam })).toEqual(FINANCE);
    expect(await stockOuts()).toBe(before);
    expect((await pieceRow(h, 'TAG-TM-M1')).status).toBe('on_approval');
    expect((await h.asStaff('stockOut', body)).status).toBe(200);
  });
});
