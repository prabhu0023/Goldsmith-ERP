/** updateScale: the owner edits a scale; a changed smallest step waits for open parcels (EP-14-S5, S6, S12 AC2, AC5). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkWeighingScale } from '../../src/scales/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { refused } from '../users/user-test-helpers.js';
import {
  addParcelOnScale,
  scaleAudit,
  scaleRow,
  type ScaleHarness,
  startScaleHarness,
  validation,
} from './scale-test-helpers.js';
describeDb('updateScale (EP-14-S5, S6)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  /** A new active scale; returns its code (version 1). */
  const fresh = async (name = 'Counter 2 balance', readability = '0.001', capacity = '200'): Promise<string> => {
    const res = await h.asOwner('createScale', { name, readability, capacity });
    expect(res.status).toBe(200);
    return res.body.id as string;
  };
  const edit = (scaleId: string, patch: Record<string, unknown> = {}, version = 1) =>
    h.asOwner('updateScale', { scaleId, version, name: 'Counter 2 balance', readability: '0.001', capacity: '200', ...patch });
  const edits = async (code: string) => (await scaleAudit(h, code)).filter((e) => e.kind === 'scale_edited');
  it('S5 AC1: a rename saves with the version, raises it to 2 and audits before and after', async () => {
    const code = await fresh();
    expect(await edit(code, { name: 'Counter 2 bench balance' })).toEqual({ status: 200, body: { ok: true } });
    expect(await scaleRow(h, code)).toMatchObject({ name: 'Counter 2 bench balance', version: 2, readability_units: 10, capacity_units: 2_000_000 });
    const [entry] = await edits(code);
    expect(entry).toMatchObject({ actor_name: 'Sanjay Seth', actor_role: 'owner', entity_type: 'scale', at: SERVER_NOW });
    expect(entry.before_value).toEqual({ name: 'Counter 2 balance' });
    expect(entry.after_value).toEqual({ name: 'Counter 2 bench balance' });
  });
  it('S5 AC2: a capacity of 220 g is stored as 2200000 and the next capacity warning uses it', async () => {
    const code = await fresh();
    expect((await edit(code, { capacity: '220' })).status).toBe(200);
    expect((await scaleRow(h, code))?.capacity_units).toBe(2_200_000);
    const warn = (grossUnits: number) => h.inTx((tx, ctx) => checkWeighingScale(tx, ctx, code, grossUnits));
    expect((await warn(2_200_000)).warning).toBeNull();
    expect((await warn(2_200_001)).warning).toBe('The counter 2 balance takes up to 220 g.');
  });
  it('S12 AC2: a readability change from 0.0001 g to 0.001 g is audited as integer units 1 and 10', async () => {
    const code = await fresh('Bench balance copy', '0.0001', '600');
    expect((await edit(code, { name: 'Bench balance copy', readability: '0.001', capacity: '600' })).status).toBe(200);
    const [entry] = await edits(code);
    expect(entry.before_value).toEqual({ readabilityG: 1 });
    expect(entry.after_value).toEqual({ readabilityG: 10 });
  });
  it('S5 AC4: an empty name or a smallest step of 0 is refused and nothing changes', async () => {
    const code = await fresh();
    expect(await edit(code, { name: '  ' })).toEqual(validation('name', 'Name the scale.'));
    expect(await edit(code, { readability: '0' })).toEqual(validation('readability', 'Enter the smallest step the scale reads.'));
    expect(await edit(code, { capacity: '-1' })).toEqual(validation('capacity', 'Enter the heaviest load the scale can take, in grams.'));
    expect(await scaleRow(h, code)).toMatchObject({ name: 'Counter 2 balance', version: 1, readability_units: 10 });
    expect(await edits(code)).toEqual([]);
  });
  it('S5 AC5: saving with version 1 after another save raised it to 2 is a conflict and changes nothing', async () => {
    const code = await fresh();
    expect((await edit(code, { name: 'First edit' })).status).toBe(200);
    const stale = await edit(code, { name: 'Second edit' }, 1);
    expect(stale).toEqual({ status: 409, body: { code: 'conflict', message: 'Someone else changed this scale. Reload and try again.' } });
    expect(await scaleRow(h, code)).toMatchObject({ name: 'First edit', version: 2 });
    expect(await edits(code)).toHaveLength(1);
  });
  it('an unknown scale is not found', async () => {
    expect((await edit('SC-999')).status).toBe(404);
  });
  it('S5: a retired scale is edited only after it is reactivated', async () => {
    const code = await fresh();
    expect((await h.asOwner('updateScaleStatus', { scaleId: code, version: 1, status: 'retired' })).status).toBe(200);
    expect(await edit(code, { name: 'Renamed' }, 2)).toEqual(refused('Reactivate the scale before changing it.'));
    expect((await h.asOwner('updateScaleStatus', { scaleId: code, version: 2, status: 'active' })).status).toBe(200);
    expect((await edit(code, { name: 'Renamed' }, 3)).status).toBe(200);
  });
  it('S12 AC5: saving the stored values changes nothing: no entry and the version stays', async () => {
    const code = await fresh();
    expect(await edit(code)).toEqual({ status: 200, body: { ok: true } });
    expect(await edit(code, { readability: '0.0010', capacity: '200.0000', name: ' Counter 2 balance ' })).toEqual({ status: 200, body: { ok: true } });
    expect((await scaleRow(h, code))?.version).toBe(1);
    expect(await edits(code)).toEqual([]);
  });
  it('S12 AC5: a no-change save with an old version is still a conflict', async () => {
    const code = await fresh();
    expect((await edit(code, { name: 'Moved on' })).status).toBe(200);
    expect((await edit(code, { name: 'Moved on' }, 1)).status).toBe(409);
  });
  describe('S6: open parcels that use the scale', () => {
    it('AC1, AC3: BATCH-2026-044 open with 13 weighings on the scale blocks a smallest-step change, naming the parcel', async () => {
      const code = await fresh('Bench balance in use', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-044', code, { extraPieces: 12 });
      const res = await edit(code, { name: 'Bench balance in use', readability: '0.001', capacity: '600' });
      expect(res).toEqual(refused('Bench balance in use is used by open parcel BATCH-2026-044. Change its smallest step once it is released.'));
      expect(await scaleRow(h, code)).toMatchObject({ readability_units: 1, version: 1 });
      expect(await scaleAudit(h, code)).toHaveLength(1);
      const ceiling = await h.call('computeCeiling', { weighings: Array.from({ length: 13 }, () => ({ scaleId: code })) }, { session: h.session });
      expect((ceiling.body.ceiling as { halfSteps: number }).halfSteps).toBe(13);
    });
    it('a parcel whose only use of the scale is its tag weight blocks a smallest-step change (EP-21-S15)', async () => {
      const code = await fresh('Tag balance', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-095', 'SC-PLAT');
      await h.pool.query(
        'update parcels set tag_weight_units = 50, tag_weight_scale_id = (select id from scales where shop_id = $1 and code = $2) where shop_id = $1 and code = $3',
        [h.shop.shopId, code, 'BATCH-2026-095'],
      );
      const res = await edit(code, { name: 'Tag balance', readability: '0.001', capacity: '600' });
      expect(res).toEqual(refused('Tag balance is used by open parcel BATCH-2026-095. Change its smallest step once it is released.'));
    });
    it('AC3: a stopped parcel and a parcel with only a tagged piece count as open; several are named', async () => {
      const code = await fresh('Shared balance', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-051', code, { status: 'stopped' });
      await addParcelOnScale(h, 'BATCH-2026-052', code, { via: 'piece' });
      const res = await edit(code, { name: 'Shared balance', readability: '0.01', capacity: '600' });
      expect(res).toEqual(
        refused('Shared balance is used by open parcels BATCH-2026-051 and BATCH-2026-052. Change its smallest step once they are released.'),
      );
    });
    it('AC3: a refusal names five parcels and counts the rest', async () => {
      const code = await fresh('Busy balance', '0.0001', '600');
      for (let i = 1; i <= 7; i++) await addParcelOnScale(h, `BATCH-2026-06${i}`, code);
      const res = await edit(code, { name: 'Busy balance', readability: '0.01', capacity: '600' });
      expect(res.body.message).toBe(
        'Busy balance is used by open parcels BATCH-2026-061, BATCH-2026-062, BATCH-2026-063, BATCH-2026-064, BATCH-2026-065 and 2 more. Change its smallest step once they are released.',
      );
    });
    it('AC3: a refusal writes no audit entry', async () => {
      const code = await fresh('Quiet balance', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-071', code);
      const entries = (await scaleAudit(h)).length;
      expect((await edit(code, { name: 'Quiet balance', readability: '0.01', capacity: '600' })).status).toBe(422);
      expect((await scaleAudit(h)).length).toBe(entries);
    });
    it('AC4: with no open parcel on the scale the change commits (a released parcel does not count)', async () => {
      const code = await fresh('Released balance', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-081', code, { status: 'released' });
      await addParcelOnScale(h, 'BATCH-2026-082', 'SC-PLAT');
      const res = await edit(code, { name: 'Released balance', readability: '0.001', capacity: '600' });
      expect(res).toEqual({ status: 200, body: { ok: true } });
      expect((await scaleRow(h, code))?.readability_units).toBe(10);
    });
    it('AC5: a name or capacity change on a scale in use is not blocked', async () => {
      const code = await fresh('Named balance', '0.0001', '600');
      await addParcelOnScale(h, 'BATCH-2026-091', code);
      const res = await edit(code, { name: 'Renamed balance', readability: '0.0001', capacity: '650' });
      expect(res).toEqual({ status: 200, body: { ok: true } });
      expect(await scaleRow(h, code)).toMatchObject({ name: 'Renamed balance', capacity_units: 6_500_000, readability_units: 1 });
    });
    it('an open parcel on another scale does not block', async () => {
      const code = await fresh('Other balance', '0.0001', '600');
      expect((await edit(code, { name: 'Other balance', readability: '0.001', capacity: '600' })).status).toBe(200);
    });
  });
});
