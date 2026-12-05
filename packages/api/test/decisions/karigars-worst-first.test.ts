/** EP-32-S10: List Karigars worst first: over the allowance first, the rest in one line, no rating. */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import type { Harness } from '../support/api-harness.js';
import {
  addFinished,
  addJob,
  addKarigarNamed,
  FORBIDDEN_KEY,
  keysOf,
  newDecisionsShop,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32-S10 karigars worst first', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (s: Awaited<ReturnType<typeof newDecisionsShop>>, session = s.owner) => h.call('listKarigarsWorstFirst', {}, { session });

  it('AC1: Mahesh at 142 bp against 80, 3 open jobs and 3 days late reads as a row; AC3 ordering by loss minus allowance', async () => {
    const s = await newDecisionsShop(h);
    // KG-02 Mahesh Soni already exists (allowance 70 from the shop default); set it to 80.
    await h.pool.query(`update karigars set wastage_bp = 80 where id = $1`, [s.karigarId]);
    await h.pool.query(`insert into karigar_specialties (shop_id, karigar_id, specialty, position) values ($1, $2, 'Kundan', 1), ($1, $2, 'Polki', 2)`, [
      s.shop.shopId,
      s.karigarId,
    ]);
    await addFinished(h, s, { code: 'MO-2026-201', karigarId: s.karigarId, issuedUnits: 4_473_000, lossUnits: 63_500, daysLate: 3 });
    for (const n of [1, 2, 3]) await addJob(h, s, { code: `MO-2026-30${n}`, dueDate: '2026-11-30' });
    const worse = await addKarigarNamed(h, s, { code: 'KG-07', name: 'Worse Hand', wastageBp: 60, specialties: ['Temple'] });
    await addFinished(h, s, { code: 'MO-2026-202', karigarId: worse, issuedUnits: 1_000_000, lossUnits: 20_000 });
    const res = await read(s);
    expect(res.status).toBe(200);
    expect(res.body.over).toEqual([
      { id: 'KG-07', name: 'Worse Hand', specialties: ['Temple'], openJobs: 0, metalLossBp: 200, wastageBp: 60, daysLate: 0 },
      { id: 'KG-02', name: 'Mahesh Soni', specialties: ['Kundan', 'Polki'], openJobs: 3, metalLossBp: 142, wastageBp: 80, daysLate: 3 },
    ]);
  });

  it('AC2: karigars inside their allowance are listed by name for the one line', async () => {
    const s = await newDecisionsShop(h);
    const lakshmi = await addKarigarNamed(h, s, { code: 'KG-01', name: 'Lakshmi Devi', wastageBp: 80 });
    const vijay = await addKarigarNamed(h, s, { code: 'KG-04', name: 'Vijay Kumar', wastageBp: 80 });
    await addFinished(h, s, { code: 'MO-2026-211', karigarId: lakshmi, issuedUnits: 1_000_000, lossUnits: 5_000 });
    await addFinished(h, s, { code: 'MO-2026-212', karigarId: vijay, issuedUnits: 1_000_000, lossUnits: 8_000 });
    const body = (await read(s)).body;
    expect(body.over).toEqual([]);
    expect(body.inside).toEqual([
      // Closest to the allowance first (the directory rule).
      { id: 'KG-04', name: 'Vijay Kumar' },
      { id: 'KG-01', name: 'Lakshmi Devi' },
    ]);
  });

  it('AC3: no rating or money key anywhere; a karigar with no finished job is counted unmeasured, in neither list', async () => {
    const s = await newDecisionsShop(h);
    const res = await read(s);
    expect(res.body).toMatchObject({ total: 1, unmeasured: 1, over: [], inside: [] });
    expect(keysOf(res.body).filter((k) => FORBIDDEN_KEY.test(k))).toEqual([]);
  });

  it('a deactivated karigar is not listed but is in the total', async () => {
    const s = await newDecisionsShop(h);
    const gone = await addKarigarNamed(h, s, { code: 'KG-08', name: 'Left The Shop', wastageBp: 60, status: 'deactivated' });
    await addFinished(h, s, { code: 'MO-2026-221', karigarId: gone, issuedUnits: 1_000_000, lossUnits: 90_000 });
    const body = (await read(s)).body;
    expect(body).toMatchObject({ total: 2, unmeasured: 1, over: [], inside: [] });
  });
});
