/**
 * EP-24-S13 (clear half): every clear writes one problem_cleared entry in its transaction, naming
 * the owner, the problem and its target, the line "Raised by {name}: {text}" and the target's state
 * before and after. The audit screen's "problems" group lists raises and clears newest first, and a
 * raise and a clear on each of the three target kinds each write their entry.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { addOtherKarigar, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { PARCEL, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { newParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { clear, HALLMARK, LOOSE, raise, stockPiece, UNDER } from './problem-test-helpers.js';
const clock = manualClock('2026-11-21T10:00:00Z');
const entries = async (h: Harness, shopId: string, kind: string) =>
  (
    await h.pool.query(
      `select kind, entity_type, entity_id, reference, actor_name, actor_role, reason, before_value, after_value
         from audit_entries where shop_id = $1 and kind = $2 order by at, id`,
      [shopId, kind],
    )
  ).rows;
describeDb('EP-24-S13 every clear is audited', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8, clock });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S13 AC2: Sanjay clears PR on MO-2026-118; one problem_cleared names him, the job, "Raised by Vijay Kumar: …" and stopped true → false', async () => {
    const s = await newJobShop(h);
    const vijay = await addOtherKarigar(h, s);
    const jobId = await sendJob(h, s, { karigarId: 'KG-VK' });
    const code = (await raise(h, vijay.session, 'job', jobId, LOOSE)).body.id as string;
    expect((await clear(h, s.owner, code)).status).toBe(200);
    expect(await entries(h, s.shop.shopId, 'problem_cleared')).toEqual([
      {
        kind: 'problem_cleared',
        entity_type: 'problem',
        entity_id: code,
        reference: jobId,
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        reason: `Raised by Vijay Kumar: ${LOOSE}`,
        before_value: { problem: 'open', stopped: true, openProblems: null },
        after_value: { problem: 'cleared', stopped: false, openProblems: 0 },
      },
    ]);
  });
  it('S13 AC4: the "problems" group lists the clear and the raise, newest first', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const code = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    clock.advance(60_000);
    expect((await clear(h, s.owner, code)).status).toBe(200);
    const res = await h.call('listAuditEntries', { group: 'problems' }, { session: s.owner });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const items = res.body.items as Array<{ kind: string; entityId: string }>;
    expect(items.map((e) => [e.kind, e.entityId])).toEqual([
      ['problem_cleared', code],
      ['problem_raised', code],
    ]);
  });
  it('S13 AC5: a raise and a clear on a parcel, a job and a piece each write their entry', async () => {
    const parcelShop = await newParcelShop(h);
    await twelveTagged(h, parcelShop);
    await stockPiece(h, parcelShop.shop, 'TAG-8802');
    const jobShop = await newJobShop(h);
    const jobId = await sendJob(h, jobShop);
    const calls = [
      { s: parcelShop, kind: 'parcel', id: PARCEL, text: UNDER },
      { s: parcelShop, kind: 'piece', id: 'TAG-8802', text: HALLMARK },
      { s: jobShop, kind: 'job', id: jobId, text: LOOSE },
    ] as const;
    for (const { s, kind, id, text } of calls) {
      const raised = await raise(h, s.staff, kind, id, text);
      expect(raised.status, `${kind} raise`).toBe(200);
      const code = raised.body.id as string;
      expect((await entries(h, s.shop.shopId, 'problem_raised')).filter((e) => e.entity_id === code), `${kind} raise entry`).toHaveLength(1);
      expect((await clear(h, s.owner, code)).status, `${kind} clear`).toBe(200);
      const cleared = (await entries(h, s.shop.shopId, 'problem_cleared')).filter((e) => e.entity_id === code);
      expect(cleared, `${kind} clear entry`).toHaveLength(1);
      expect(cleared[0]).toMatchObject({ reference: id, reason: `Raised by Rajesh Verma: ${text}` });
    }
  });
});
