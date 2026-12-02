/**
 * EP-23-S7: the tag save that leaves a parcel mismatched stops it in the same transaction: status
 * stopped at the server's clock, every piece with the owner, one parcel_stopped entry, one
 * piece_state_changed entry per piece and one "Parcel stopped" event for the owner and the
 * parcel's channel, which the notification rule turns into the owner's notice. A stopped parcel
 * evaluated again with the same verdict emits nothing. The parcel row lock makes two saves that
 * complete the list stop it once (S12).
 */
import { renderTemplate } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { lockParcel } from '../../src/parcels/parcel-store.js';
import { syncParcelVerdict } from '../../src/parcels/parcel-verdict.js';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { inTx, newParcelShop, weighedParcel } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { entriesOf, kada11, outboxOf, PARCEL, pendant, pieceStatuses, seedTags, storedParcel } from './match-gate-helpers.js';

describeDb('EP-23-S7 the automatic mismatch stop', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 weighed with 11 tags; the pendant saved with this gross gap. */
  const twelfth = async (grossGap: number) => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    const res = await h.call('saveTag', pendant(grossGap), { session: s.staff });
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true, id: 'TAG-9112' } });
    return { s, parcelId };
  };

  it('S7 AC1: the 12th tag of BATCH-2026-044 stops it at the server clock, moves the 12 pieces to the owner and is audited', async () => {
    const { s, parcelId } = await twelfth(-1380);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', gap_net_units: -1380, stopped_at: SERVER_NOW });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    const [stop, ...more] = await entriesOf(h, s, 'parcel_stopped');
    expect(more).toEqual([]);
    expect(stop).toMatchObject({
      entity_id: PARCEL,
      reference: PARCEL,
      reason: 'mismatch',
      before: { status: 'open' },
      after: { status: 'stopped', verdict: 'mismatch', grossGapG: -1380, stoneGapG: 0, netGapG: -1380, worstGapG: 1380, ceilingHalfSteps: 13, piecesMoved: 12 },
    });
    const moves = await entriesOf(h, s, 'piece_state_changed');
    expect(moves).toHaveLength(12);
    for (const m of moves) {
      expect(m).toMatchObject({ reference: PARCEL, before: { status: 'draft' }, after: { status: 'with_owner', operation: 'parcel_stop' } });
    }
    expect(moves.map((m) => m.entity_id).sort()).toEqual(Array.from({ length: 12 }, (_, i) => `TAG-${9101 + i}`));
  });

  it('S7 AC2: the stop records one "Parcel stopped" event and the owner gets "BATCH-2026-044 will not weigh up · 138 mg short"', async () => {
    const { s } = await twelfth(-1380);
    const events = await outboxOf(h, s, 'parcel.stopped');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_id: PARCEL, entity_version: (await storedParcel(h, s)).version });
    await notifyConsumer(h.pool, manualClock(SERVER_NOW), s.shop).drain();
    const notices = await notificationsOf(h.pool, s.shop, 'parcel_mismatch');
    expect(notices.length).toBeGreaterThan(0);
    const { rows } = await h.pool.query<{ id: string; text: string }>(
      `select u.id, t.text from users u, notification_templates t
        where u.shop_id = $1 and u.name = 'Sanjay Seth' and t.shop_id = $1 and t.kind = 'parcel_mismatch'`,
      [s.shop.shopId],
    );
    expect(new Set(notices.map((n) => n.recipient_user_id))).toEqual(new Set([rows[0].id]));
    expect(renderTemplate(rows[0].text, notices[0].variables as Record<string, string | number>)).toBe('BATCH-2026-044 will not weigh up · 138 mg short');
  });

  it('S7 AC4: a stopped parcel evaluated again keeps its stop time and records no second event', async () => {
    const { s } = await twelfth(-1380);
    const earlier = new Date('2026-11-20T08:00:00.000Z');
    await h.pool.query('update parcels set stopped_at = $2 where shop_id = $1 and code = $3', [s.shop.shopId, earlier, PARCEL]);
    const sync = await inTx(h, s, async (tx, ctx) => syncParcelVerdict(tx, ctx, await lockParcel(tx, ctx, PARCEL)));
    expect(sync).toMatchObject({ verdict: 'mismatch', status: 'stopped', stopped: false });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', stopped_at: earlier });
    expect(await outboxOf(h, s, 'parcel.stopped')).toHaveLength(1);
    expect(await entriesOf(h, s, 'parcel_stopped')).toHaveLength(1);
  });

  it('S7 AC5: the event goes to the owner and the parcel channel only, with no weight in it', async () => {
    const { s } = await twelfth(-1380);
    const [event] = await outboxOf(h, s, 'parcel.stopped');
    expect(event.audience.channels).toEqual(['role:owner', `parcel:${PARCEL}`]);
    expect(JSON.stringify(event)).not.toMatch(/karigar|gross|stone|weight|units|grams|1380|138/i);
  });

  it('boundary: at 13 half-steps a tag save leaving the worst gap at 7 units stops the parcel, 6 units does not', async () => {
    const seven = await twelfth(7);
    expect(await storedParcel(h, seven.s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', worst_gap_units: 7, ceiling_half_steps: 13 });
    const six = await twelfth(6);
    expect(await storedParcel(h, six.s)).toMatchObject({ status: 'open', verdict: 'last_digit', worst_gap_units: 6, ceiling_half_steps: 13 });
    expect(await outboxOf(h, six.s, 'parcel.stopped')).toEqual([]);
    expect(await pieceStatuses(h, six.s, six.parcelId)).toEqual(Array(12).fill('draft'));
  });

  it('S12 rule: two saves that complete a mismatched list at once both go through and stop the parcel once', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId, 10);
    const results = await releaseTogether([
      () => h.call('saveTag', kada11, { session: s.staff }),
      () => h.call('saveTag', pendant(-1380), { session: s.owner }),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', tagged_count: 12 });
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
    expect(await outboxOf(h, s, 'parcel.stopped')).toHaveLength(1);
    expect(await entriesOf(h, s, 'parcel_stopped')).toHaveLength(1);
  });
});
