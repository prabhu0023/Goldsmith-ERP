/** computeCeiling: the match ceiling from the registry (EP-14-S10, G10 half-steps). */
import { ceilingFromRegistry } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { computeCeilingFor } from '../../src/scales/index.js';
import { loadScalesByCode, toRegistryScale } from '../../src/scales/scale-store.js';
import { describeDb } from '../db/db-test-helpers.js';
import { FORBIDDEN_KARIGAR, type ScaleHarness, startScaleHarness, validation } from './scale-test-helpers.js';

const on = (scaleId: string, n: number) => Array.from({ length: n }, () => ({ scaleId }));

describeDb('computeCeiling (EP-14-S10)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const compute = (weighings: { scaleId: string }[], session = h.session) =>
    h.call('computeCeiling', { weighings }, { session });
  const ceilingOf = async (weighings: { scaleId: string }[]) => {
    const res = await compute(weighings);
    expect(res.status).toBe(200);
    return res.body.ceiling as { halfSteps: number; ceilingG: string; line: string; weighings: number };
  };

  it('AC1: 13 bench weighings give 0.00065 g, shown exactly', async () => {
    const c = await ceilingOf(on('SC-BENCH', 13));
    expect(c).toMatchObject({ halfSteps: 13, ceilingG: '0.00065', weighings: 13 });
    expect(c.line).toContain('13 weighings × ½ × 0.0001 g');
  });

  it('AC2: one platform weighing and 300 bench weighings give 0.0200 g', async () => {
    const c = await ceilingOf([...on('SC-PLAT', 1), ...on('SC-BENCH', 300)]);
    expect(c.ceilingG).toBe('0.0200');
    expect(c.line).toContain('300 × 0.00005 + 1 × 0.005');
  });

  it('AC3: 320 bench weighings give 0.0160 g', async () => {
    expect((await ceilingOf(on('SC-BENCH', 320))).ceilingG).toBe('0.0160');
  });

  it('AC4: an unknown scale is refused with the sentence at its index', async () => {
    expect(await compute([{ scaleId: 'SC-BENCH' }, { scaleId: 'SC-NOPE' }])).toEqual(validation('weighings.1.scaleId'));
  });

  it('AC5: the result equals the shared function run on the same registry rows', async () => {
    const weighings = [...on('SC-PLAT', 2), ...on('SC-BENCH', 7)];
    const res = await compute(weighings);
    const scales = await h.inTx((tx, ctx) => loadScalesByCode(tx, ctx, ['SC-PLAT', 'SC-BENCH']));
    const expected = ceilingFromRegistry(weighings, [...scales.values()].map(toRegistryScale));
    expect(expected.ok).toBe(true);
    expect(res.body).toEqual({ ok: true, ceiling: expected.ok ? expected.ceiling : null });
  });

  it('counts a retired scale, so old weighings stay valid', async () => {
    expect((await ceilingOf(on('SC-OLD', 3))).halfSteps).toBe(30);
  });

  it('a karigar session answers 403', async () => {
    expect(await compute(on('SC-BENCH', 1), h.karigarSession)).toEqual(FORBIDDEN_KARIGAR);
  });

  it('refuses more than 5000 weighings', async () => {
    expect((await compute(on('SC-BENCH', 5001))).body).toMatchObject({ code: 'validation' });
  });

  it('AC6: computeCeilingFor takes under 10 ms for 500 weighings', async () => {
    const weighings = [...on('SC-BENCH', 480), ...on('SC-PLAT', 20)];
    const ms = await h.inTx(async (tx, ctx) => {
      await computeCeilingFor(tx, ctx, weighings);
      const start = performance.now();
      const c = await computeCeilingFor(tx, ctx, weighings);
      const elapsed = performance.now() - start;
      expect(c.halfSteps).toBe(480 + 2000);
      return elapsed;
    });
    expect(ms).toBeLessThan(10);
  });
});
