/**
 * EP-24-S13 (raise half): every raise writes one problem_raised entry in its own transaction, with
 * the actor, role, the problem and its target, the text and the state before and after. A piece
 * raise also writes EP-22's piece_state_changed. When the audit write fails the raise rolls back
 * whole; a refused raise writes nothing.
 */
import { OPERATION_AUDIT_KINDS } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { PARCEL, storedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { HALLMARK, LOOSE, pieceState, problemsOf, raise, stockPiece, UNDER } from './problem-test-helpers.js';
const entries = async (h: Harness, shopId: string, kind?: string) =>
  (
    await h.pool.query(
      `select kind, entity_type, entity_id, reference, actor_name, actor_role, at, reason, detail, before_value, after_value
         from audit_entries where shop_id = $1 and ($2::text is null or kind = $2) order by at, id`,
      [shopId, kind ?? null],
    )
  ).rows;
describeDb('EP-24-S13 every raise is audited', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S13 AC1: Rajesh raises on BATCH-2026-044; one problem_raised names him, staff, the problem and the parcel, the text, open before and stopped after', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    const res = await h.call('raiseProblem', { targetKind: 'parcel', targetId: PARCEL, text: UNDER }, { session: s.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await entries(h, s.shop.shopId, 'problem_raised')).toEqual([
      {
        kind: 'problem_raised',
        entity_type: 'problem',
        entity_id: res.body.id,
        reference: PARCEL,
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        at: SERVER_NOW,
        reason: null,
        detail: null,
        before_value: { status: 'open', targetKind: null, targetId: null, text: null },
        after_value: { status: 'stopped', targetKind: 'parcel', targetId: PARCEL, text: UNDER },
      },
    ]);
  });
  it('S13 rule: a job raise records stopped false before and true after', async () => {
    const s = await newJobShop(h);
    const jobId = await sendJob(h, s);
    const res = await raise(h, s.karigar, 'job', jobId, LOOSE);
    expect(await entries(h, s.shop.shopId, 'problem_raised')).toMatchObject([
      {
        entity_id: res.body.id,
        reference: jobId,
        actor_name: 'Lakshmi Devi',
        actor_role: 'karigar',
        before_value: { stopped: false },
        after_value: { stopped: true, targetKind: 'job', targetId: jobId, text: LOOSE },
      },
    ]);
  });
  it('S13 rule: a piece raise writes problem_raised with the state it had, and EP-22 piece_state_changed for the move', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const res = await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK);
    const all = await entries(h, s.shop.shopId);
    expect(all.map((e) => e.kind).sort()).toEqual(['piece_state_changed', 'problem_raised']);
    expect(all.find((e) => e.kind === 'problem_raised')).toMatchObject({
      entity_id: res.body.id,
      reference: 'TAG-8802',
      before_value: { status: 'in_stock', prevStatus: null },
      after_value: { status: 'stopped', prevStatus: 'in_stock', targetKind: 'piece', targetId: 'TAG-8802', text: HALLMARK },
    });
    expect(all.find((e) => e.kind === 'piece_state_changed')).toMatchObject({
      entity_type: 'piece',
      entity_id: 'TAG-8802',
      reason: HALLMARK,
      detail: JSON.stringify({ operation: 'problem_raised' }),
      after_value: { status: 'stopped', prevStatus: 'in_stock' },
    });
  });
  it('S13 rule: refused raises write nothing', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    await stockPiece(h, s.shop, 'TAG-8802');
    const before = (await entries(h, s.shop.shopId)).length;
    expect((await raise(h, s.staff, 'parcel', PARCEL, 'ok')).status).toBe(400);
    expect((await raise(h, s.karigar, 'piece', 'TAG-8802', HALLMARK)).status).toBe(403);
    expect((await raise(h, s.staff, 'parcel', 'BATCH-2026-999', UNDER)).status).toBe(404);
    expect(await entries(h, s.shop.shopId)).toHaveLength(before);
  });
});
describe('EP-24-S13 AC3', () => {
  describeDb('a raise whose audit write fails', () => {
    let h: Harness;
    beforeAll(async () => {
      // raiseProblem declares only setting_changed here, so its problem_raised entry is refused after the writes.
      h = await startHarness({ production: true, auditKinds: { ...OPERATION_AUDIT_KINDS, raiseProblem: ['setting_changed'] } });
    });
    afterAll(async () => {
      await h?.close();
    });
    const nothingLeft = async (s: ParcelShop) => {
      expect(await problemsOf(h, s.shop)).toEqual([]);
      const { rows } = await h.pool.query('select topic from outbox_events where shop_id = $1', [s.shop.shopId]);
      expect(rows.map((r) => r.topic)).not.toContain('parcel.stopped');
      expect(rows.map((r) => r.topic)).not.toContain('problem.raised');
    };
    it('S13 AC3: the problem is not stored and the parcel is not stopped; the caller gets internal', async () => {
      const s = await newParcelShop(h);
      await twelveTagged(h, s);
      expect(await raise(h, s.staff, 'parcel', PARCEL, UNDER)).toMatchObject({ status: 500, body: { code: 'internal' } });
      expect((await storedParcel(h, s)).status).toBe('open');
      await nothingLeft(s);
    });
    it('S13 AC3: on a piece neither the problem nor the stop stays', async () => {
      const s = await newParcelShop(h);
      await stockPiece(h, s.shop, 'TAG-8802');
      expect(await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).toMatchObject({ status: 500, body: { code: 'internal' } });
      expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'in_stock', prev_status: null });
      await nothingLeft(s);
    });
  });
});
