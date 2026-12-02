/**
 * Read Suggested gold (EP-19-S4): qty × target gross × (10,000 + the karigar's allowance) ÷
 * 10,000, half up, in integers. Owner and staff only; it changes nothing.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { type JobShop, newJobShop, sendCounts } from './job-api-helpers.js';

describeDb('EP-19-S4 the suggested gold hint', () => {
  let h: Harness;
  let s: JobShop;
  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newJobShop(h);
  });
  afterAll(async () => {
    await h?.close();
  });

  const suggest = (body: Record<string, unknown>, session = s.staff) => h.call('readSuggestedGold', body, { session });

  it('AC1: Lakshmi Devi at 0.7% and 2 pieces at 80.0000 g suggests 161.1200 g on a 160.0000 g target', async () => {
    const before = await sendCounts(h, s);
    expect(await suggest({ karigarId: s.karigarCode, qty: 2, targetGrossG: '80.0000' })).toEqual({
      status: 200,
      body: { ok: true, suggestedG: '161.1200', targetG: '160.0000', allowanceBp: 70 },
    });
    expect(await sendCounts(h, s)).toEqual(before);
  });

  it('rounds half up to one unit and follows the allowance in force now', async () => {
    await h.pool.query('update karigars set wastage_bp = 100 where id = $1', [s.karigarId]);
    try {
      // 1 × 0.0050 g × 1.01 = 0.00505 g → 0.0051 g
      expect((await suggest({ karigarId: s.karigarCode, qty: 1, targetGrossG: '0.0050' })).body).toMatchObject({
        suggestedG: '0.0051',
        allowanceBp: 100,
      });
    } finally {
      await h.pool.query('update karigars set wastage_bp = 70 where id = $1', [s.karigarId]);
    }
  });

  it('AC5 rule: an inactive karigar gets the EP-16 sentence; an unknown one is a validation on karigarId', async () => {
    const other = await newJobShop(h);
    await h.pool.query(`update karigars set status = 'deactivated' where id = $1`, [other.karigarId]);
    expect(await h.call('readSuggestedGold', { karigarId: other.karigarCode, qty: 2, targetGrossG: '80.0000' }, { session: other.owner })).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'Lakshmi Devi is no longer active. Pick another karigar.' },
    });
    expect(await suggest({ karigarId: 'KG-404', qty: 2, targetGrossG: '80.0000' })).toEqual({
      status: 400,
      body: { code: 'validation', field: 'karigarId', message: 'Say which karigar it came from.' },
    });
  });

  it('refuses a karigar caller', async () => {
    expect(await suggest({ karigarId: s.karigarCode, qty: 2, targetGrossG: '80.0000' }, s.karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });

  it('refuses a weight with more than four decimals and a quantity below one', async () => {
    expect((await suggest({ karigarId: s.karigarCode, qty: 2, targetGrossG: '80.00005' })).body).toMatchObject({
      code: 'validation',
      field: 'targetGrossG',
    });
    expect((await suggest({ karigarId: s.karigarCode, qty: 0, targetGrossG: '80.0000' })).body).toMatchObject({ code: 'validation', field: 'qty' });
  });
});
