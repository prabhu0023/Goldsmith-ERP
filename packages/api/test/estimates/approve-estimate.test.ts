/**
 * Approve Estimate: a second person approves a pending estimate; the maker cannot, a karigar cannot,
 * and an estimate is approved once.
 */
import { ESTIMATE_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import {
  addEstimatePiece,
  approveAs,
  type EstimateHarness,
  estimateAudit,
  makeEstimate,
  readSheet,
  refusedWith,
  startEstimateHarness,
} from './estimate-test-helpers.js';

describeDb('approveEstimate', () => {
  let h: EstimateHarness;
  let seq = 0;
  beforeAll(async () => {
    h = await startEstimateHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const pending = async (session = h.session): Promise<string> => {
    const tagNo = `TAG-A${++seq}`;
    await addEstimatePiece(h, { tagNo });
    const res = await makeEstimate(h, [tagNo], {}, session);
    return res.body.id as string;
  };

  it('another staff member approves: EA-2026-001, status approved, one estimate_approved entry', async () => {
    const id = await pending();
    const res = await approveAs(h, id);
    expect(res).toEqual({ status: 200, body: { ok: true, approvalId: 'EA-2026-001' } });
    const sheet = await readSheet(h, id);
    expect(sheet).toMatchObject({ status: 'approved', approval: { code: 'EA-2026-001', by: 'Deepak Rao' } });
    const entries = await estimateAudit(h, 'estimate_approved');
    expect(entries).toEqual([
      expect.objectContaining({
        entity_type: 'estimate',
        entity_id: id,
        reference: 'EA-2026-001',
        before_value: { status: 'pending' },
        after_value: { status: 'approved', approvalId: 'EA-2026-001' },
      }),
    ]);
  });

  it('the maker cannot approve, as staff or as owner, and the estimate stays pending', async () => {
    const byStaff = await pending();
    expect(await approveAs(h, byStaff, h.session)).toEqual(refusedWith(ESTIMATE_MESSAGES.ownEstimate));
    expect((await readSheet(h, byStaff)).status).toBe('pending');
    await addEstimatePiece(h, { tagNo: 'TAG-A900' });
    const byOwner = (await h.asOwner('createEstimate', { customerId: h.ravi.code, tagNos: ['TAG-A900'] })).body.id as string;
    expect(await approveAs(h, byOwner, h.owner)).toEqual(refusedWith(ESTIMATE_MESSAGES.ownEstimate));
  });

  it('the owner approves an estimate made by staff, and staff approve one made by the owner', async () => {
    const id = await pending();
    expect((await approveAs(h, id, h.owner)).status).toBe(200);
    await addEstimatePiece(h, { tagNo: 'TAG-A901' });
    const byOwner = (await h.asOwner('createEstimate', { customerId: h.ravi.code, tagNos: ['TAG-A901'] })).body.id as string;
    expect((await approveAs(h, byOwner, h.session)).status).toBe(200);
  });

  it('any other active staff member approves, whatever their team', async () => {
    const id = await pending();
    const plain = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Plain Pat', teams: [] }));
    expect((await approveAs(h, id, plain)).status).toBe(200);
  });

  it('a karigar cannot approve', async () => {
    const id = await pending();
    expect((await approveAs(h, id, h.karigar)).status).toBe(403);
    expect((await readSheet(h, id)).status).toBe('pending');
  });

  it('a second approval is refused and writes nothing', async () => {
    const id = await pending();
    await approveAs(h, id);
    const before = Number((await h.pool.query('select count(*) from estimate_approvals where shop_id = $1', [h.shop.shopId])).rows[0].count);
    expect(await approveAs(h, id, h.owner)).toEqual(refusedWith(ESTIMATE_MESSAGES.alreadyApproved(id)));
    expect(Number((await h.pool.query('select count(*) from estimate_approvals where shop_id = $1', [h.shop.shopId])).rows[0].count)).toBe(before);
  });

  it('an unknown estimate is not found', async () => {
    expect((await approveAs(h, 'EST-2026-999')).status).toBe(404);
  });
});
