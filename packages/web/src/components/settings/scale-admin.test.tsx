import { describe, expect, it } from 'vitest';
import { canOpenRoute, navFor } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { createQueryClient } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import type { ScaleItem } from '../parcels/scale-queries';
import { allScalesQuery, createScaleAction, formErrors, formOf, scaleLine, counterValue, updateScaleAction, updateScaleAssignmentAction, updateScaleStatusAction } from './scale-admin';
import { ScaleForm, ScalesRules } from './ScalesRules';
const scale = (over: Partial<ScaleItem> & Pick<ScaleItem, 'id' | 'name' | 'readabilityUnits' | 'capacityUnits'>): ScaleItem => ({
  readabilityG: '',
  capacityG: '',
  status: 'active',
  counterKey: null,
  version: 1,
  ...over,
});
const BENCH = scale({ counterKey: 'Counter 2', id: 'SC-BENCH', name: 'Bench balance', readabilityUnits: 1, readabilityG: '0.0001', capacityUnits: 6_000_000, capacityG: '600.0000' });
const PLAT = scale({ id: 'SC-PLAT', name: 'Platform scale', readabilityUnits: 100, readabilityG: '0.0100', capacityUnits: 300_000_000, capacityG: '30000.0000' });
const OLD = scale({ id: 'SC-OLD', name: 'Old balance', readabilityUnits: 10, readabilityG: '0.0010', capacityUnits: 2_000_000, capacityG: '200.0000', status: 'retired', version: 3 });
async function cacheWith(items: ScaleItem[] = [BENCH, PLAT, OLD]) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listScales', () => ok({ ok: true, items, nextCursor: null, pageSize: 200 }));
  queries.subscribe(allScalesQuery, () => {});
  await flush();
  return { fake, queries, clock };
}
describe('the scales screen (EP-14-S3, S5, S7)', () => {
  it('lists every scale with its figures, retired ones marked, from the server', async () => {
    const { queries } = await cacheWith();
    const html = renderAs('Sanjay Seth', 'owner', <ScalesRules />, { queries });
    expect(html).toContain('Bench balance');
    expect(html).toContain('reads to 0.0001 g · up to 600 g');
    expect(html).toContain('reads to 0.01 g · up to 30 kg');
    expect(html).toContain('½ step = 0.00005 g');
    expect(html).toContain('½ step = 0.005 g');
    expect(html).toContain('Retired');
  });
  it('S3, S5, S7: the owner gets Add a scale, Edit, Retire and Reactivate; a retired scale has no Edit', async () => {
    const { queries } = await cacheWith([BENCH, OLD]);
    const html = renderAs('Sanjay Seth', 'owner', <ScalesRules />, { queries });
    expect(html).toContain('Add a scale');
    expect(html.match(/>Edit</g)).toHaveLength(1);
    expect(html).toContain('>Retire<');
    expect(html).toContain('>Reactivate<');
  });
  it('S4: a person who cannot change scales sees the list and no controls', async () => {
    const { queries } = await cacheWith();
    const html = renderAs('Rajesh Verma', 'staff', <ScalesRules />, { queries });
    expect(html).toContain('Bench balance');
    expect(html).not.toContain('Add a scale');
    expect(html).not.toContain('>Edit<');
    expect(html).not.toContain('>Retire<');
    expect(html).toContain('Only the owner can add or change a scale.');
  });
  it('S4: the route is on the owner rail only', () => {
    expect(navFor('owner').flatMap((s) => s.items.map((i) => i.id))).toContain('scales');
    expect(canOpenRoute('staff', 'scales')).toBe(false);
    expect(canOpenRoute('karigar', 'scales')).toBe(false);
    expect(canOpenRoute('owner', 'scales')).toBe(true);
  });
  it('S3: the add form has the three fields and the add button; the edit form starts from the stored values', () => {
    const add = renderAs('Sanjay Seth', 'owner', <ScaleForm onDone={() => {}} />);
    expect(add).toContain('Scale name');
    expect(add).toContain('Smallest step (g)');
    expect(add).toContain('Heaviest load (g)');
    expect(add).toContain('Add this scale');
    const edit = renderAs('Sanjay Seth', 'owner', <ScaleForm scale={BENCH} onDone={() => {}} />);
    expect(edit).toContain('value="Bench balance"');
    expect(edit).toContain('value="0.0001"');
    expect(edit).toContain('value="600"');
    expect(edit).toContain('Save this scale');
  });
});
describe('the form checks (EP-14-S3 AC2 to AC4)', () => {
  it('formOf drops trailing zeros and scaleLine reads like the picker', () => {
    expect(formOf(PLAT)).toEqual({ name: 'Platform scale', readability: '0.01', capacity: '30000' });
    expect(scaleLine(BENCH)).toBe('reads to 0.0001 g · up to 600 g');
  });
  it('gives the server sentence for the first field with a problem', () => {
    expect(formErrors({ name: '', readability: '0.001', capacity: '200' })).toEqual({ name: 'Name the scale.' });
    expect(formErrors({ name: 'X', readability: '0', capacity: '200' })).toEqual({ readability: 'Enter the smallest step the scale reads.' });
    expect(formErrors({ name: 'X', readability: '0.001', capacity: '' })).toEqual({ capacity: 'Enter the heaviest load the scale can take, in grams.' });
    expect(formErrors({ name: 'X', readability: '0.00005', capacity: '200' }).readability).toContain('at most four decimals');
    expect(formErrors({ name: 'Counter 2 balance', readability: '0.001', capacity: '200' })).toEqual({});
  });
});
describe('the scale actions (EP-14-S3, S5, S7)', () => {
  it('S3: adding sends the typed fields and reads the scale lists again, so the picker offers it (AC1)', async () => {
    const { fake, queries } = await cacheWith();
    fake.on('createScale', () => ok({ ok: true, id: 'SC-001' }));
    const before = fake.callsOf('listScales').length;
    const controller = createActionController({ def: createScaleAction, api: fake.api, queries, newKey: () => 'k-1' });
    const result = await controller.run({ name: 'Counter 2 balance', readability: '0.001', capacity: '200' });
    expect(result).toMatchObject({ ok: true, data: { id: 'SC-001' } });
    expect(fake.callsOf('createScale')[0].input).toEqual({ name: 'Counter 2 balance', readability: '0.001', capacity: '200' });
    expect(fake.callsOf('listScales').length).toBeGreaterThan(before);
  });
  it('S3 AC6: a lost answer is retried with the same key, so one scale is added', async () => {
    const { fake, queries } = await cacheWith();
    fake.on('createScale', () => fail('internal', 'Cannot reach the server.', { network: true }));
    const controller = createActionController({ def: createScaleAction, api: fake.api, queries, newKey: () => 'k-1' });
    await controller.run({ name: 'Counter 2 balance', readability: '0.001', capacity: '200' });
    expect(controller.getSnapshot().maybeNotSaved).toBe(true);
    fake.on('createScale', () => ok({ ok: true, id: 'SC-001' }));
    await controller.retry();
    const keys = fake.callsOf('createScale').map((c) => c.opts?.idempotencyKey);
    expect(keys).toEqual(['k-1', 'k-1']);
  });
  it('S6: a refusal for a scale in use shows the sentence naming the parcel, and refetches nothing', async () => {
    const { fake, queries } = await cacheWith();
    const sentence = 'Bench balance is used by open parcel BATCH-2026-044. Change its smallest step once it is released.';
    fake.on('updateScale', () => fail('rule_refused', sentence));
    const controller = createActionController({ def: updateScaleAction, api: fake.api, queries, newKey: () => 'k-1' });
    const before = fake.callsOf('listScales').length;
    const result = await controller.run({ scaleId: 'SC-BENCH', version: 1, name: 'Bench balance', readability: '0.001', capacity: '600' });
    expect(result).toMatchObject({ ok: false, code: 'rule_refused', message: sentence });
    expect(fake.callsOf('listScales').length).toBe(before);
    const html = renderAs('Sanjay Seth', 'owner', <ScaleForm scale={BENCH} onDone={() => {}} />);
    expect(html).not.toContain(sentence);
  });
  it('S5 AC5: a conflict keeps the server sentence and reads the scales again', async () => {
    const { fake, queries, clock } = await cacheWith();
    fake.on('updateScale', () => fail('conflict', 'Someone else changed this scale. Reload and try again.'));
    const controller = createActionController({ def: updateScaleAction, api: fake.api, queries, newKey: () => 'k-1' });
    const before = fake.callsOf('listScales').length;
    const result = await controller.run({ scaleId: 'SC-BENCH', version: 1, name: 'Bench balance', readability: '0.0001', capacity: '650' });
    expect(result).toMatchObject({ ok: false, code: 'conflict', message: 'Someone else changed this scale. Reload and try again.' });
    await clock.advance(1000);
    expect(fake.callsOf('listScales').length).toBeGreaterThan(before);
  });
  it('S7: retire and reactivate send the version read and the new status', async () => {
    const { fake, queries } = await cacheWith();
    fake.on('updateScaleStatus', () => ok({ ok: true }));
    const controller = createActionController({ def: updateScaleStatusAction, api: fake.api, queries, newKey: () => 'k-1' });
    await controller.run({ scaleId: 'SC-OLD', version: 3, status: 'active' });
    expect(fake.callsOf('updateScaleStatus')[0].input).toEqual({ scaleId: 'SC-OLD', version: 3, status: 'active' });
  });
  it('S8: the counter shows beside the scale and the owner gets a field to set or clear it; staff do not', async () => {
    const { queries } = await cacheWith([BENCH, PLAT]);
    const owner = renderAs('Sanjay Seth', 'owner', <ScalesRules />, { queries });
    expect(owner).toContain('· at Counter 2');
    expect(owner).toContain('value="Counter 2"');
    expect(owner.match(/Save counter/g)).toHaveLength(2);
    const staff = renderAs('Rajesh Verma', 'staff', <ScalesRules />, { queries });
    expect(staff).toContain('· at Counter 2');
    expect(staff).not.toContain('Save counter');
  });
  it('S8: an empty counter field clears the assignment; text is trimmed', () => {
    expect(counterValue('')).toBeNull();
    expect(counterValue('  ')).toBeNull();
    expect(counterValue(' Counter 2 ')).toBe('Counter 2');
  });
  it('S8: saving sends the version read and reads the scales again', async () => {
    const { fake, queries } = await cacheWith();
    fake.on('updateScaleAssignment', () => ok({ ok: true }));
    const before = fake.callsOf('listScales').length;
    const controller = createActionController({ def: updateScaleAssignmentAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ scaleId: 'SC-BENCH', version: 1, counterKey: 'Counter 2' })).toMatchObject({ ok: true });
    expect(fake.callsOf('updateScaleAssignment')[0].input).toEqual({ scaleId: 'SC-BENCH', version: 1, counterKey: 'Counter 2' });
    expect(fake.callsOf('listScales').length).toBeGreaterThan(before);
  });
});
