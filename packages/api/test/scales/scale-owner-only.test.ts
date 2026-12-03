/** createScale, updateScale and updateScaleStatus are the owner's, checked before anything else (EP-14-S4). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { OWNER_ONLY, scaleAudit, scaleCount, scaleRow, type ScaleHarness, startScaleHarness } from './scale-test-helpers.js';
describeDb('only the owner changes the scales (EP-14-S4)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const valid = {
    createScale: { name: 'Counter 2 balance', readability: '0.001', capacity: '200' },
    updateScale: { scaleId: 'SC-BENCH', version: 1, name: 'Bench balance', readability: '0.001', capacity: '600' },
    updateScaleStatus: { scaleId: 'SC-BENCH', version: 1, status: 'retired' },
    updateScaleAssignment: { scaleId: 'SC-BENCH', version: 1, counterKey: 'Counter 2' },
  } as const;
  const roles = (): Array<[string, string]> => [
    ['staff', h.session],
    ['karigar', h.karigarSession],
  ];
  it.each(['createScale', 'updateScale', 'updateScaleStatus', 'updateScaleAssignment'] as const)('AC1, AC3: %s is refused for staff and for a karigar', async (op) => {
    for (const [, session] of roles()) {
      const res = await h.call(op, valid[op], { session });
      expect(res.status).toBe(403);
      expect(res.body).toEqual({ code: 'forbidden', message: 'Only the owner can change the scales.' });
      expect(res).toEqual(OWNER_ONLY);
    }
  });
  it('AC1: staff create no scale', async () => {
    const before = await scaleCount(h);
    await h.call('createScale', valid.createScale, { session: h.session });
    expect(await scaleCount(h)).toBe(before);
  });
  it('AC2: staff cannot move the bench balance from 0.0001 g to 0.001 g', async () => {
    expect(await h.call('updateScale', valid.updateScale, { session: h.session })).toEqual(OWNER_ONLY);
    expect(await scaleRow(h, 'SC-BENCH')).toMatchObject({ readability_units: 1, version: 1 });
  });
  it('AC4: an invalid request from staff gets the role refusal, not the validation sentence', async () => {
    for (const [, session] of roles()) {
      expect(await h.call('createScale', { name: '', readability: '0', capacity: '' }, { session })).toEqual(OWNER_ONLY);
      expect(await h.call('updateScale', {}, { session })).toEqual(OWNER_ONLY);
      expect(await h.call('updateScaleStatus', { scaleId: 'SC-NONE', version: 1, status: 'sold' }, { session })).toEqual(OWNER_ONLY);
      expect(await h.call('updateScaleAssignment', { scaleId: 'SC-NONE', counterKey: ' ' }, { session })).toEqual(OWNER_ONLY);
    }
  });
  it('AC5: a refused request leaves no audit entry and no change to the scales', async () => {
    for (const op of ['createScale', 'updateScale', 'updateScaleStatus', 'updateScaleAssignment'] as const) {
      for (const [, session] of roles()) await h.call(op, valid[op], { session });
    }
    expect(await scaleAudit(h)).toEqual([]);
    expect(await scaleRow(h, 'SC-BENCH')).toMatchObject({ status: 'active', version: 1, readability_units: 1 });
    expect(await scaleRow(h, 'SC-PLAT')).toMatchObject({ status: 'active', version: 1 });
  });
  it('the owner is let in', async () => {
    const res = await h.asOwner('createScale', valid.createScale);
    expect(res.status).toBe(200);
  });
  it('setMyLastScale is not a scale change and stays open to staff', async () => {
    expect((await h.call('setMyLastScale', { scaleId: 'SC-BENCH' }, { session: h.session })).status).toBe(200);
  });
});
