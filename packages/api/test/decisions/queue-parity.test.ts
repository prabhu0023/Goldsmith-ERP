/**
 * EP-32-S1 rule and S12 AC4 (server half): the rail badge for the owner (readRailBadges
 * `decisions`) and the queue `total` are two reads of the same rule and must never differ.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { stoppedParcel } from '../match-gate/match-gate-helpers.js';
import { SERVER_NOW, type Harness } from '../support/api-harness.js';
import {
  addApproval,
  addInStock,
  addJob,
  addLateLead,
  addParcelProblem,
  addScrapRequest,
  addStoppedParcel,
  badgesOf,
  type DecisionsShop,
  hoursBefore,
  newDecisionsShop,
  proposeEdit,
  queueOf,
  raised,
  startDecisionsHarness,
} from './decisions-test-helpers.js';

describeDb('EP-32 the Decisions badge equals the queue total', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startDecisionsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  async function expectParity(s: DecisionsShop, total: number): Promise<void> {
    const q = await queueOf(h, s);
    expect(q.total).toBe(total);
    expect((await badgesOf(h, s)).decisions).toBe(q.total);
  }

  it('an empty shop: 0 and 0', async () => {
    await expectParity(await newDecisionsShop(h), 0);
  });

  it('parcels and problems: two mismatches, a parcel with a raised problem and a piece problem make 4', async () => {
    const s = await newDecisionsShop(h);
    await stoppedParcel(h, s);
    await addStoppedParcel(h, s, 'BATCH-2026-045', { stoppedAt: hoursBefore(2) });
    const withProblem = await addStoppedParcel(h, s, 'BATCH-2026-046', { stoppedAt: hoursBefore(3) });
    await addParcelProblem(h, s, withProblem, { code: 'PR-046' });
    await addInStock(h, s, 'TAG-8802');
    await raised(h, s.staff, 'piece', 'TAG-8802');
    await expectParity(s, 4);
  });

  it('edits and scrap: three edits and two scrap requests make 2', async () => {
    const s = await newDecisionsShop(h);
    for (const tag of ['TAG-1', 'TAG-2', 'TAG-3']) {
      await addInStock(h, s, tag);
      await proposeEdit(h, s.staff, tag, 'grossG', '48.6100');
    }
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-4'), { code: 'SR-4' });
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-5'), { code: 'SR-5' });
    await expectParity(s, 2);
  });

  it('memos on approval: a memo with a held line is a card, one overdue card covers every overdue memo', async () => {
    const s = await newDecisionsShop(h);
    await stoppedParcel(h, s);
    await addInStock(h, s, 'TAG-A1');
    await addInStock(h, s, 'TAG-A2');
    await addInStock(h, s, 'TAG-A3');
    await addApproval(h, s, 'APR-2026-901', { tags: ['TAG-A1'], dueDate: '2026-11-25', heldTags: ['TAG-A1'] });
    await addApproval(h, s, 'APR-2026-902', { tags: ['TAG-A2'], dueDate: '2026-11-10' });
    await addApproval(h, s, 'APR-2026-903', { tags: ['TAG-A3'], dueDate: '2026-11-15', heldTags: ['TAG-A3'] });
    // One parcel, two held memos (one of them also overdue) and one more overdue memo: 1 + 2 + 1.
    await expectParity(s, 4);
  });
  it('running late: four late leads, two late jobs and one open lead make 2; everything together makes 6', async () => {
    const s = await newDecisionsShop(h);
    for (let i = 0; i < 4; i++) await addLateLead(h, s, `LD-2026-35${i}`, `Lead ${i}`, 9 + i);
    await addLateLead(h, s, 'LD-2026-360', 'Fresh', 1);
    await addJob(h, s, { code: 'MO-2026-150', dueDate: '2026-11-18', remindedAt: SERVER_NOW });
    await addJob(h, s, { code: 'MO-2026-151', dueDate: '2026-11-19' });
    await expectParity(s, 2);
    await stoppedParcel(h, s);
    await addInStock(h, s, 'TAG-9');
    await proposeEdit(h, s.staff, 'TAG-9', 'grossG', '48.6100');
    await addScrapRequest(h, s, await addInStock(h, s, 'TAG-10'), { code: 'SR-10' });
    await raised(h, s.staff, 'piece', 'TAG-10');
    await expectParity(s, 6);
  });
});
