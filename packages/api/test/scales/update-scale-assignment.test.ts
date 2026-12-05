/** updateScaleAssignment: the owner says which counter a scale sits at (EP-14-S8, S12 AC3). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { refused } from '../users/user-test-helpers.js';
import { scaleAudit, scaleRow, type ScaleHarness, startScaleHarness, validation } from './scale-test-helpers.js';
describeDb('updateScaleAssignment (EP-14-S8)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const fresh = async (name = 'Counter 2 balance'): Promise<string> => (await h.asOwner('createScale', { name, readability: '0.001', capacity: '200' })).body.id as string;
  const assign = (scaleId: string, counterKey: string | null, version = 1) => h.asOwner('updateScaleAssignment', { scaleId, version, counterKey });
  const assigned = async (code: string) => (await scaleAudit(h, code)).filter((e) => e.kind === 'scale_assigned');
  const listed = async (code: string) =>
    ((await h.call('listScales', {}, { session: h.session })).body.items as Array<{ id: string; counterKey: string | null }>).find((i) => i.id === code);
  it('AC1: assigning stores the counter, raises the version and audits before none and after "Counter 2"', async () => {
    const code = await fresh();
    expect(await assign(code, 'Counter 2')).toEqual({ status: 200, body: { ok: true } });
    expect(await scaleRow(h, code)).toMatchObject({ counter_key: 'Counter 2', version: 2 });
    const [entry] = await assigned(code);
    expect(entry).toMatchObject({ actor_name: 'Sanjay Seth', actor_role: 'owner', entity_type: 'scale' });
    expect(entry.before_value).toEqual({ counterKey: null });
    expect(entry.after_value).toEqual({ counterKey: 'Counter 2' });
  });
  it('the counter is trimmed and shows on the list', async () => {
    const code = await fresh();
    await assign(code, '  Counter 2  ');
    expect((await scaleRow(h, code))?.counter_key).toBe('Counter 2');
    expect((await listed(code))?.counterKey).toBe('Counter 2');
  });
  it('AC4: clearing sets the counter to null, audits before and after, and the scale is listed as before', async () => {
    const code = await fresh();
    await assign(code, 'Counter 2');
    expect(await assign(code, null, 2)).toEqual({ status: 200, body: { ok: true } });
    expect(await scaleRow(h, code)).toMatchObject({ counter_key: null, version: 3 });
    expect((await listed(code))?.counterKey).toBeNull();
    const clear = (await assigned(code)).find((e) => (e.after_value as { counterKey: unknown }).counterKey === null);
    expect(clear?.before_value).toEqual({ counterKey: 'Counter 2' });
  });
  it('a blank counter and one over 40 characters are validation errors and change nothing', async () => {
    const code = await fresh();
    expect(await assign(code, '   ')).toEqual(validation('counterKey', 'Name the counter this scale sits at, or clear the assignment.'));
    expect(await assign(code, 'x'.repeat(41))).toEqual(validation('counterKey', 'Use a counter name of 40 characters or fewer.'));
    expect(await scaleRow(h, code)).toMatchObject({ counter_key: null, version: 1 });
    expect(await assigned(code)).toEqual([]);
  });
  it('AC5: no branch, location or other field can be sent', async () => {
    const code = await fresh();
    for (const extra of [{ branch: 'B1' }, { locationId: 'x' }, { status: 'retired' }]) {
      const res = await h.asOwner('updateScaleAssignment', { scaleId: code, version: 1, counterKey: 'C', ...extra });
      expect(res.status).toBe(400);
    }
    expect((await scaleRow(h, code))?.counter_key).toBeNull();
  });
  it('saving the stored counter changes nothing: no entry and the version stays', async () => {
    const code = await fresh();
    expect((await assign(code, null)).status).toBe(200);
    await assign(code, 'Counter 2');
    expect((await assign(code, ' Counter 2 ', 2)).status).toBe(200);
    expect((await scaleRow(h, code))?.version).toBe(2);
    expect(await assigned(code)).toHaveLength(1);
  });
  it('a stale version is a conflict and nothing changes', async () => {
    const code = await fresh();
    await assign(code, 'Counter 2');
    const res = await assign(code, 'Counter 3', 1);
    expect(res).toEqual({ status: 409, body: { code: 'conflict', message: 'Someone else changed this scale. Reload and try again.' } });
    expect((await scaleRow(h, code))?.counter_key).toBe('Counter 2');
  });
  it('an unknown scale is not found; a retired scale is reactivated first', async () => {
    expect((await assign('SC-999', 'Counter 2')).status).toBe(404);
    const code = await fresh();
    await h.asOwner('updateScaleStatus', { scaleId: code, version: 1, status: 'retired' });
    expect(await assign(code, 'Counter 2', 2)).toEqual(refused('Reactivate the scale before changing it.'));
  });
  it('an open parcel on the scale does not block an assignment (it moves no ceiling)', async () => {
    const res = await assign('SC-PLAT', 'Counter 1');
    expect(res.status).toBe(200);
  });
  it('assignment does not restrict the picker: staff may still remember any active scale', async () => {
    const code = await fresh('Assigned elsewhere');
    await assign(code, 'Counter 9');
    expect((await h.call('setMyLastScale', { scaleId: code }, { session: h.session })).status).toBe(200);
  });
});
