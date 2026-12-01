/** checkWeighingScale: the server-side scale and capacity check for a weighing (EP-14-S11 AC4). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ValidationError } from '../../src/pipeline/api-errors.js';
import { checkWeighingScale } from '../../src/scales/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type ScaleHarness, startScaleHarness, UNKNOWN_SCALE } from './scale-test-helpers.js';

describeDb('checkWeighingScale (EP-14-S11)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const check = (code: string, grossUnits: number) => h.inTx((tx, ctx) => checkWeighingScale(tx, ctx, code, grossUnits));

  it('AC4: 612.3400 g on the bench balance returns the warning, with the capacity from the registry', async () => {
    expect(await check('SC-BENCH', 6_123_400)).toEqual({
      scaleUuid: h.ids['SC-BENCH'],
      readabilityUnits: 1,
      warning: 'The bench balance takes up to 600 g.',
    });
  });

  it('gives no warning at capacity or on the platform scale', async () => {
    expect((await check('SC-BENCH', 6_000_000)).warning).toBeNull();
    expect((await check('SC-PLAT', 6_123_400)).warning).toBeNull();
  });

  it('AC5: a raised capacity is read from the registry', async () => {
    await h.pool.query(`update scales set capacity_units = 6500000 where shop_id = $1 and code = 'SC-BENCH'`, [h.shop.shopId]);
    try {
      expect((await check('SC-BENCH', 6_123_400)).warning).toBeNull();
    } finally {
      await h.pool.query(`update scales set capacity_units = 6000000 where shop_id = $1 and code = 'SC-BENCH'`, [h.shop.shopId]);
    }
  });

  it('refuses an unknown or retired scale with the sentence', async () => {
    for (const code of ['SC-NOPE', 'SC-OLD']) {
      const err = await check(code, 1).catch((e: unknown) => e);
      expect(err, code).toBeInstanceOf(ValidationError);
      expect(err, code).toMatchObject({ message: UNKNOWN_SCALE, field: 'scaleId' });
    }
  });
});
