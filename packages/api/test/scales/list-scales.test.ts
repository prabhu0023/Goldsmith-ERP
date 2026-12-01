/** listScales: the scale picker and registry list (EP-14-S1, S2 AC3). */
import { scaleOptionLabel } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { describeDb, newShop } from '../db/db-test-helpers.js';
import { FORBIDDEN_KARIGAR, type ScaleHarness, startScaleHarness } from './scale-test-helpers.js';

interface Item {
  id: string;
  name: string;
  readabilityUnits: number;
  readabilityG: string;
  capacityUnits: number;
  capacityG: string;
  status: string;
  counterKey: string | null;
  version: number;
}

describeDb('listScales (EP-14-S1)', () => {
  let h: ScaleHarness;
  beforeAll(async () => {
    h = await startScaleHarness();
    const other = await newShop(h.pool, 'Other shop');
    await insertScoped(h.pool, other, 'scales', { code: 'SC-X', name: 'Another balance', readability_units: 1, capacity_units: 1 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const list = (body: Record<string, unknown> = {}, session = h.session) => h.call('listScales', body, { session });
  const items = (res: { body: Record<string, unknown> }) => res.body.items as Item[];

  it('AC2: the bench balance comes back as integers and four-decimal grams', async () => {
    const bench = items(await list()).find((i) => i.id === 'SC-BENCH');
    expect(bench).toEqual({
      id: 'SC-BENCH',
      name: 'Bench balance',
      readabilityUnits: 1,
      readabilityG: '0.0001',
      capacityUnits: 6_000_000,
      capacityG: '600.0000',
      status: 'active',
      counterKey: null,
      version: 1,
    });
    expect(`reads to ${bench?.readabilityG} g · up to ${bench?.capacityG} g`).toBe('reads to 0.0001 g · up to 600.0000 g');
  });

  it('AC4: staff get only the active scales, in name order', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(items(res).map((i) => i.id)).toEqual(['SC-BENCH', 'SC-PLAT']);
    expect(res.body.nextCursor).toBeNull();
  });

  it('AC4: with includeRetired the owner gets all three with their status', async () => {
    const res = await list({ includeRetired: true }, h.owner);
    expect(items(res).map((i) => [i.id, i.status])).toEqual([
      ['SC-BENCH', 'active'],
      ['SC-OLD', 'retired'],
      ['SC-PLAT', 'active'],
    ]);
  });

  it('AC5: a karigar session answers 403', async () => {
    expect(await list({}, h.karigarSession)).toEqual(FORBIDDEN_KARIGAR);
  });

  it('S2 AC3: the picker labels read "Bench balance · 0.0001 g" and "Platform scale · 0.01 g"', async () => {
    expect(items(await list()).map((i) => scaleOptionLabel(i.name, i.readabilityUnits))).toEqual([
      'Bench balance · 0.0001 g',
      'Platform scale · 0.01 g',
    ]);
  });

  it('pages by name', async () => {
    const first = await list({ pageSize: 1 });
    expect(items(first).map((i) => i.id)).toEqual(['SC-BENCH']);
    const second = await list({ pageSize: 1, cursor: first.body.nextCursor });
    expect(items(second).map((i) => i.id)).toEqual(['SC-PLAT']);
    expect(second.body.nextCursor).toBeNull();
  });

  it("never lists another shop's scale", async () => {
    expect(items(await list({ includeRetired: true }, h.owner)).map((i) => i.id)).not.toContain('SC-X');
  });

  it('refuses an input of the wrong type', async () => {
    expect((await list({ includeRetired: 'yes' })).body).toMatchObject({ code: 'validation', field: 'includeRetired' });
  });
});
