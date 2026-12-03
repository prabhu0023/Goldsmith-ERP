/** EP-32-S9: Read Gold locations: floor, karigars, pool and pieces out today, all integer sums. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import {
  addInStock,
  addJob,
  addStockOut,
  FORBIDDEN_KEY,
  keysOf,
  newDecisionsShop,
  openPool,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32-S9 where the gold is right now', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (s: Awaited<ReturnType<typeof newDecisionsShop>>) => h.call('readGoldLocations', {}, { session: s.owner });

  it('AC1: 42 in-stock pieces of 18472000 units read 1847.2000 g and 42 pieces', async () => {
    const s = await newDecisionsShop(h);
    for (let i = 1; i <= 42; i++) {
      await addInStock(h, s, `TAG-${i}`, { grossUnits: i === 42 ? 18_472_000 - 41 * 439_800 : 439_800, stoneUnits: 0 });
    }
    // Pieces that are not in stock do not count.
    await addInStock(h, s, 'TAG-B', { status: 'billed', grossUnits: 999_999, stoneUnits: 0 });
    expect((await read(s)).body.floor).toEqual({ pieceCount: 42, pureGoldG: '1847.2000' });
  });

  it('AC2: 7 open jobs issued 6120000 units, 2 past their date, read 612.0000 g, 7 open jobs, 2 past date', async () => {
    const s = await newDecisionsShop(h);
    for (let i = 1; i <= 7; i++) {
      await addJob(h, s, { code: `MO-2026-20${i}`, dueDate: i <= 2 ? '2026-11-15' : '2026-11-30', goldIssuedUnits: i === 7 ? 6_120_000 - 6 * 900_000 : 900_000 });
    }
    await addJob(h, s, { code: 'MO-2026-299', dueDate: '2026-11-01', status: 'handed_over', goldIssuedUnits: 5_000_000 });
    expect((await read(s)).body.withKarigars).toEqual({ goldG: '612.0000', openJobs: 7, pastDateJobs: 2 });
  });

  it('AC3: a pool of 12505000 units reads 1250.5000 g; pieces out today follow readStockOutToday', async () => {
    const s = await newDecisionsShop(h);
    await openPool(h, s, 12_505_000);
    const a = await addInStock(h, s, 'TAG-1', { grossUnits: 415_900, stoneUnits: 0 });
    const old = await addInStock(h, s, 'TAG-2', { grossUnits: 100_000, stoneUnits: 0 });
    await addStockOut(h, s, 'SO-1', [a], new Date('2026-11-21T03:00:00Z'));
    await addStockOut(h, s, 'SO-2', [old], new Date('2026-11-20T10:00:00Z'));
    const body = (await read(s)).body;
    expect(body.pool).toEqual({ balanceG: '1250.5000' });
    expect(body.outToday).toEqual({ pieceCount: 1, pureGoldG: '41.5900' });
  });

  it('AC4: only counts and four-decimal gram strings, no money and no "metal lost" figure', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-1');
    const body = (await read(s)).body;
    expect(keysOf(body).filter((k) => FORBIDDEN_KEY.test(k) || /lost|loss/i.test(k))).toEqual([]);
    expect(body).toEqual({
      ok: true,
      floor: { pieceCount: 1, pureGoldG: '41.5900' },
      withKarigars: { goldG: '0.0000', openJobs: 0, pastDateJobs: 0 },
      pool: { balanceG: '0.0000' },
      outToday: { pieceCount: 0, pureGoldG: '0.0000' },
    });
  });

  it('AC5: a piece sold lowers the floor on the next read', async () => {
    const s = await newDecisionsShop(h);
    await addInStock(h, s, 'TAG-1', { grossUnits: 415_900, stoneUnits: 0 });
    const second = await addInStock(h, s, 'TAG-2', { grossUnits: 100_000, stoneUnits: 0 });
    await h.pool.query(`update pieces set status = 'billed' where id = $1`, [second]);
    expect((await read(s)).body.floor).toEqual({ pieceCount: 1, pureGoldG: '41.5900' });
  });

  it('is scoped to the shop', async () => {
    const mine = await newDecisionsShop(h);
    const other = await newDecisionsShop(h, 'Another shop');
    await addInStock(h, other, 'TAG-1');
    expect((await read(mine)).body.floor).toEqual({ pieceCount: 0, pureGoldG: '0.0000' });
  });
});
