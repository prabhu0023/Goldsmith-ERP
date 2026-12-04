/** updateScaleStatus: retire and reactivate; a scale open parcels use is not retired (EP-14-S7, S12 AC3). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { checkWeighingScale } from '../../src/scales/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { refused } from '../users/user-test-helpers.js';
import { addParcelOnScale, scaleAudit, scaleRow, type ScaleHarness, startScaleHarness, validation } from './scale-test-helpers.js';
describeDb('updateScaleStatus (EP-14-S7)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const fresh = async (name = 'Counter 2 balance'): Promise<string> => {
    const res = await h.asOwner('createScale', { name, readability: '0.001', capacity: '200' });
    expect(res.status).toBe(200);
    return res.body.id as string;
  };
  const setStatus = (scaleId: string, status: string, version: number) => h.asOwner('updateScaleStatus', { scaleId, version, status });
  const ids = async (session: string, body: Record<string, unknown> = {}) =>
    ((await h.call('listScales', { pageSize: 200, ...body }, { session })).body.items as Array<{ id: string }>).map((i) => i.id);
  it('AC1: retiring sets status and the server time and audits active to retired', async () => {
    const code = await fresh();
    expect(await setStatus(code, 'retired', 1)).toEqual({ status: 200, body: { ok: true } });
    expect(await scaleRow(h, code)).toMatchObject({ status: 'retired', retired_at: SERVER_NOW, version: 2 });
    const entries = await scaleAudit(h, code);
    expect(entries.map((e) => e.kind).sort()).toEqual(['scale_added', 'scale_retired']);
    const entry = entries.find((e) => e.kind === 'scale_retired');
    expect(entry).toMatchObject({ actor_name: 'Sanjay Seth', actor_role: 'owner', entity_type: 'scale' });
    expect(entry?.before_value).toEqual({ status: 'active' });
    expect(entry?.after_value).toEqual({ status: 'retired' });
  });
  it('AC2: a retired scale is not offered to staff, who cannot remember it; the owner still lists it', async () => {
    const code = await fresh('Picker balance');
    expect(await ids(h.session)).toContain(code);
    await setStatus(code, 'retired', 1);
    expect(await ids(h.session)).not.toContain(code);
    expect(await ids(h.owner, { includeRetired: true })).toContain(code);
    expect(await h.call('setMyLastScale', { scaleId: code }, { session: h.session })).toEqual(validation('scaleId'));
  });
  it('AC3: an old weighing on a retired scale still shows its name and readability in the ceiling', async () => {
    const code = await fresh('Old counter balance');
    await setStatus(code, 'retired', 1);
    const res = await h.call('computeCeiling', { weighings: [{ scaleId: code }, { scaleId: code }] }, { session: h.session });
    expect(res.status).toBe(200);
    const ceiling = res.body.ceiling as { halfSteps: number; rows: Array<Record<string, unknown>> };
    expect(ceiling.halfSteps).toBe(20);
    expect(ceiling.rows[0]).toMatchObject({ scaleId: code, name: 'Old counter balance', readabilityG: '0.001', count: 2 });
  });
  it('AC4: a weighing saved with a retired scale is refused', async () => {
    const code = await fresh('Refused balance');
    await setStatus(code, 'retired', 1);
    await expect(h.inTx((tx, ctx) => checkWeighingScale(tx, ctx, code, 100))).rejects.toMatchObject({
      field: 'scaleId',
      message: 'Pick the scale this was weighed on.',
    });
  });
  it('AC5: reactivating offers it again, clears retired at and audits retired to active', async () => {
    const code = await fresh('Back balance');
    await setStatus(code, 'retired', 1);
    expect(await setStatus(code, 'active', 2)).toEqual({ status: 200, body: { ok: true } });
    expect(await scaleRow(h, code)).toMatchObject({ status: 'active', retired_at: null, version: 3 });
    expect(await ids(h.session)).toContain(code);
    const entry = (await scaleAudit(h, code)).find((e) => e.kind === 'scale_reactivated');
    expect(entry?.before_value).toEqual({ status: 'retired' });
    expect(entry?.after_value).toEqual({ status: 'active' });
  });
  it('S7 and S6: a scale an open parcel has a weighing on is not retired, and the refusal names the parcel', async () => {
    const code = await fresh('Parcel balance');
    await addParcelOnScale(h, 'BATCH-2026-101', code);
    const entries = (await scaleAudit(h)).length;
    expect(await setStatus(code, 'retired', 1)).toEqual(
      refused('Parcel balance is used by open parcel BATCH-2026-101. Retire it once it is released.'),
    );
    expect(await scaleRow(h, code)).toMatchObject({ status: 'active', retired_at: null, version: 1 });
    expect((await scaleAudit(h)).length).toBe(entries);
  });
  it('S7: once the parcel is released the scale can be retired', async () => {
    const code = await fresh('Released parcel balance');
    await addParcelOnScale(h, 'BATCH-2026-102', code, { status: 'released' });
    expect((await setStatus(code, 'retired', 1)).status).toBe(200);
  });
  it('S7: a stale version is a conflict and nothing changes', async () => {
    const code = await fresh('Stale balance');
    await setStatus(code, 'retired', 1);
    const res = await setStatus(code, 'active', 1);
    expect(res).toEqual({ status: 409, body: { code: 'conflict', message: 'Someone else changed this scale. Reload and try again.' } });
    expect((await scaleRow(h, code))?.status).toBe('retired');
  });
  it('S12 AC5: asking for the status the scale already has writes no entry and keeps the version', async () => {
    const code = await fresh('Same balance');
    expect((await setStatus(code, 'active', 1)).status).toBe(200);
    expect((await scaleRow(h, code))?.version).toBe(1);
    expect((await scaleAudit(h, code)).map((e) => e.kind)).toEqual(['scale_added']);
  });
  it('an unknown scale is not found and a status other than active or retired is a validation error', async () => {
    expect((await setStatus('SC-999', 'retired', 1)).status).toBe(404);
    const res = await setStatus('SC-BENCH', 'sold', 1);
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'status' });
  });
  it('a scale is never deleted: retired rows stay with their id', async () => {
    const code = await fresh('Kept balance');
    await setStatus(code, 'retired', 1);
    expect(await scaleRow(h, code)).toBeDefined();
  });
});
