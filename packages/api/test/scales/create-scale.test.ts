/** createScale: the owner registers a scale (EP-14-S3, S12 AC1). */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { scaleAudit, scaleCount, scaleRow, type ScaleHarness, startScaleHarness, validation } from './scale-test-helpers.js';
const NAME = 'Name the scale.';
const STEP = 'Enter the smallest step the scale reads.';
const LOAD = 'Enter the heaviest load the scale can take, in grams.';
describeDb('createScale (EP-14-S3)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const create = (body: Record<string, unknown>, key?: string) => h.asOwner('createScale', body, key);
  const counter2 = { name: 'Counter 2 balance', readability: '0.001', capacity: '200' };
  it('AC1: stores the scale as integers, returns its id, lists it for the picker and audits it', async () => {
    const res = await create(counter2);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'SC-001' } });
    expect(await scaleRow(h, 'SC-001')).toMatchObject({
      name: 'Counter 2 balance',
      readability_units: 10,
      capacity_units: 2_000_000,
      status: 'active',
      counter_key: null,
      version: 1,
      retired_at: null,
    });
    const list = await h.call('listScales', {}, { session: h.session });
    const item = (list.body.items as Array<Record<string, unknown>>).find((i) => i.id === 'SC-001');
    expect(item).toMatchObject({ readabilityG: '0.0010', capacityG: '200.0000', status: 'active' });
    const entries = await scaleAudit(h, 'SC-001');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ kind: 'scale_added', actor_name: 'Sanjay Seth', actor_role: 'owner', before_value: null });
    expect(entries[0].after_value).toEqual({ name: 'Counter 2 balance', readabilityG: 10, capacityG: 2_000_000, status: 'active' });
    expect(entries[0].at).toEqual(SERVER_NOW);
  });
  it('AC1: the name is trimmed and the next scale gets the next code', async () => {
    const res = await create({ ...counter2, name: '  Counter 3 balance  ' });
    expect(res.body.id).toBe('SC-002');
    expect((await scaleRow(h, 'SC-002'))?.name).toBe('Counter 3 balance');
  });
  it('S1 AC6: the location is the shop location the server sets', async () => {
    expect((await scaleRow(h, 'SC-001'))?.location_id).toBe(h.shop.locationId);
  });
  it.each(['', '   '])('AC2: the name %j is refused and nothing is stored', async (name) => {
    const before = await scaleCount(h);
    expect(await create({ ...counter2, name })).toEqual(validation('name', NAME));
    expect(await scaleCount(h)).toBe(before);
  });
  it.each(['0', '0.0000', '-0.001', '', '  ', 'abc', '0,001'])('AC3: the smallest step %j is refused and nothing is stored', async (readability) => {
    const before = await scaleCount(h);
    expect(await create({ ...counter2, readability })).toEqual(validation('readability', STEP));
    expect(await scaleCount(h)).toBe(before);
  });
  it.each(['0', '-5', '', 'heavy'])('AC4: the heaviest load %j is refused and nothing is stored', async (capacity) => {
    const before = await scaleCount(h);
    expect(await create({ ...counter2, capacity })).toEqual(validation('capacity', LOAD));
    expect(await scaleCount(h)).toBe(before);
  });
  it('AC5: a smallest step with more than four decimals is a validation error', async () => {
    const before = await scaleCount(h);
    const res = await create({ ...counter2, readability: '0.00005' });
    expect(res).toEqual(validation('readability', 'The smallest step can have at most four decimals, for example 0.0001.'));
    expect(await scaleCount(h)).toBe(before);
  });
  it('checks the fields in order: name, smallest step, heaviest load', async () => {
    expect(await create({ name: '', readability: '0', capacity: '0' })).toEqual(validation('name', NAME));
    expect(await create({ name: 'X', readability: '0', capacity: '0' })).toEqual(validation('readability', STEP));
  });
  it('the client cannot send the id, status, version or location', async () => {
    const before = await scaleCount(h);
    for (const extra of [{ id: 'SC-9' }, { status: 'retired' }, { version: 7 }, { locationId: 'x' }, { counterKey: 'C2' }]) {
      const res = await create({ ...counter2, ...extra });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('validation');
    }
    expect(await scaleCount(h)).toBe(before);
  });
  it('AC6: the same request sent twice with one idempotency key creates one scale', async () => {
    const before = await scaleCount(h);
    const body = { name: 'Key scale', readability: '0.01', capacity: '30000' };
    const first = await create(body, 'ep14-create-key-1');
    const second = await create(body, 'ep14-create-key-1');
    expect(second).toEqual(first);
    expect(first.status).toBe(200);
    expect(await scaleCount(h)).toBe(before + 1);
    expect(await scaleAudit(h, first.body.id as string)).toHaveLength(1);
  });
});
