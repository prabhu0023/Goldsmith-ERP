/**
 * EP-21-S14 for tags, re-tags, checks and send-backs (the arrival entry, S14 AC1, is in
 * parcel-audit.test.ts). Each entry is written in the operation's transaction with integer
 * weights, names the piece as its entity and the parcel as its reference, so the owner's log
 * filtered by BATCH-2026-044 lists the parcel's whole story in time order.
 */
import { OPERATION_AUDIT_KINDS } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { mutableClock } from '../support/test-clock.js';
import {
  addCheck,
  addDraftPiece,
  addHandedParcel,
  addStaff,
  auditOf,
  KINDS,
  newParcelShop,
  pieceVersion,
  recordArrival,
  saveTag,
  TAG_9108,
  weighedParcel,
} from './parcel-test-helpers.js';
describeDb('EP-21-S14 audit of tags, checks and send-backs', () => {
  const clock = mutableClock(SERVER_NOW);
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, clock });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S14 AC2: Deepak re-tags TAG-9110 from 14.8500 g to 14.8300 g: tag_saved with gross 148500 before, 148300 after, and the check cleared', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s, 'BATCH-2026-043');
    await addDraftPiece(h, s, parcelId, 'TAG-9110', { categoryCode: KINDS.kada.code, grossUnits: 148_500, stoneUnits: 12_000 });
    await addCheck(h, s, parcelId, 'TAG-9110');
    const deepak = await addStaff(h, s);
    const body = {
      ...TAG_9108,
      parcelId: 'BATCH-2026-043',
      tagNo: 'TAG-9110',
      kindId: KINDS.kada.code,
      name: 'Jadau Uncut Emerald Cocktail Ring',
      grossG: '14.8300',
      stoneG: '1.2000',
      version: await pieceVersion(h, s, 'TAG-9110'),
    };
    expect((await h.call('updateTag', body, { session: deepak.session })).status).toBe(200);
    const entries = await auditOf(h, s, 'TAG-9110');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'tag_saved',
      reference: 'BATCH-2026-043',
      actor_name: 'Deepak Rao',
      before: { grossG: 148_500, checked: true },
      after: { grossG: 148_300, checked: false, checkCleared: true },
    });
    // Only the fields that changed are kept: the stones stayed at 1.2000 g.
    expect(entries[0].after).not.toHaveProperty('stoneG');
  });
  it('S14 AC4: Sanjay\'s log filtered by BATCH-2026-044 lists the arrival, each tag, the check and the send-back in time order', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const step = async <T>(fn: () => Promise<T>): Promise<T> => {
      clock.advance(60_000);
      return fn();
    };
    await step(() => recordArrival(h, s, 'BATCH-2026-044'));
    await step(() => saveTag(h, s));
    await step(() => saveTag(h, s, { tagNo: 'TAG-9109' }));
    await step(() =>
      h.call(
        'qcTick',
        { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', reweighG: '84.5000', scaleAgrees: true, hallmark: true, deductions: true },
        { session: s.staff },
      ),
    );
    await step(async () =>
      h.call('sendTagBack', { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9109', version: await pieceVersion(h, s, 'TAG-9109') }, { session: s.staff }),
    );
    const res = await h.call('listAuditEntries', { entity: 'BATCH-2026-044' }, { session: s.owner });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const items = (res.body.items as Array<{ kind: string; entityId: string; ref: string | null }>).reverse();
    expect(items.map((e) => [e.kind, e.entityId])).toEqual([
      ['parcel_arrival_recorded', 'BATCH-2026-044'],
      ['tag_saved', 'TAG-9108'],
      ['tag_saved', 'TAG-9109'],
      ['qc_checked', 'TAG-9108'],
      ['tag_sent_back', 'TAG-9109'],
    ]);
    expect(items.slice(1).every((e) => e.ref === 'BATCH-2026-044')).toBe(true);
  });
  it('S14 AC5: a staff member asking for the audit log is refused', async () => {
    const s = await newParcelShop(h);
    expect(await h.call('listAuditEntries', { entity: 'BATCH-2026-044' }, { session: s.staff })).toMatchObject({
      status: 403,
      body: { code: 'forbidden' },
    });
  });
});
describe('EP-21-S14 AC3', () => {
  describeDb('a tag save whose audit write fails', () => {
    let h: Harness;
    beforeAll(async () => {
      // saveTag declares only qc_checked here, so its tag_saved entry is refused after the piece is written.
      h = await startHarness({ production: true, auditKinds: { ...OPERATION_AUDIT_KINDS, saveTag: ['qc_checked'] } });
    });
    afterAll(async () => {
      await h?.close();
    });
    it('S14 AC3: the transaction rolls back, so neither the piece nor an entry exists and the caller gets internal', async () => {
      const s = await newParcelShop(h);
      await weighedParcel(h, s);
      const res = await saveTag(h, s);
      expect(res).toMatchObject({ status: 500, body: { code: 'internal' } });
      const pieces = await h.pool.query('select 1 from pieces where shop_id = $1', [s.shop.shopId]);
      expect(pieces.rows).toEqual([]);
      expect((await auditOf(h, s, 'TAG-9108')).length).toBe(0);
      const events = await h.pool.query(`select 1 from outbox_events where shop_id = $1 and topic = 'tag.saved'`, [s.shop.shopId]);
      expect(events.rows).toEqual([]);
    });
  });
});
