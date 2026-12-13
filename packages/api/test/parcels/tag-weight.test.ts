/**
 * EP-21-S15 and EP-23-S15: the weight of a parcel's tags, weighed on their own, is stored on the
 * parcel and added to the pieces in the exact-match gate (pieces + tag weight = parcel). It never
 * blocks tagging; a mismatch it causes stops the parcel through the existing path and the owner
 * decides as before.
 */
import { PARCEL_MESSAGES, TAG_WEIGHT_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { entriesOf, kada11, linkJob, outboxOf, PARCEL, pendant, seedTags, storedParcel, TWELVE, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { notificationsOf, notifyConsumer } from '../notifications/notify-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { addHandedParcel, newParcelShop, type ParcelShop, parcelVersion, recordArrival, refused, setParcelStatus, weighedParcel } from './parcel-test-helpers.js';

describeDb('EP-21-S15 the parcel tag weight', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const record = async (s: ParcelShop, tagWeight: { value: string; unit: string }, extra: Record<string, unknown> = {}, session = s.staff) =>
    h.call('recordParcelTagWeight', { parcelId: PARCEL, version: await parcelVersion(h, s, PARCEL), tagWeight, ...extra }, { session });
  const readParcel = async (s: ParcelShop) => (await h.call('readParcel', { parcelId: PARCEL }, { session: s.staff })).body.parcel as Record<string, unknown>;
  const readVerdict = async (s: ParcelShop) => (await h.call('readParcelVerdict', { parcelId: PARCEL }, { session: s.staff })).body.verdict as Record<string, unknown>;
  const storedTag = async (s: ParcelShop) =>
    (
      await h.pool.query<{ tag_weight_units: number | null; weighing_count: number | null }>(
        'select tag_weight_units, weighing_count from parcels where shop_id = $1 and code = $2',
        [s.shop.shopId, PARCEL],
      )
    ).rows[0];

  it('1: 5 mg, 0.005 g and 0.025 ct each store 50 units; readParcel returns it; one audit entry; re-entering replaces it and bumps the version', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    expect(await readParcel(s)).toMatchObject({ tagWeight: null });
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
    expect((await storedTag(s)).tag_weight_units).toBe(50);
    const [first, ...rest] = await entriesOf(h, s, 'parcel_tag_weight_recorded');
    expect(rest).toEqual([]);
    expect(first).toMatchObject({ entity_id: PARCEL, after: { tagWeightG: 50, enteredValue: '5', enteredUnit: 'mg' } });
    expect(first.before).toMatchObject({ tagWeightG: null });
    for (const tagWeight of [
      { value: '0.005', unit: 'g' },
      { value: '0.025', unit: 'ct' },
    ]) {
      expect(await record(s, tagWeight)).toEqual({ status: 200, body: { ok: true } });
      expect((await storedTag(s)).tag_weight_units).toBe(50);
    }
    expect(await readParcel(s)).toMatchObject({ tagWeight: { weightG: '0.0050', text: '5 mg', scaleId: null, byName: 'Rajesh Verma', at: SERVER_NOW.toISOString() } });
    const version = await parcelVersion(h, s, PARCEL);
    expect(await record(s, { value: '6', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
    expect(await parcelVersion(h, s, PARCEL)).toBeGreaterThan(version);
    expect((await storedTag(s)).tag_weight_units).toBe(60);
    const changes = await entriesOf(h, s, 'parcel_tag_weight_recorded');
    expect(changes).toHaveLength(4);
    expect(changes.find((e) => (e.after as { tagWeightG?: number }).tagWeightG === 60)).toMatchObject({ before: { tagWeightG: 50 } });
  });

  it('2: pieces 50 units short plus a 5 mg tag weight is exact and the parcel stays open; without it the parcel stops', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
    const res = await h.call('saveTag', pendant(-50), { session: s.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'open', verdict: 'exact', gap_net_units: 0 });
    expect(await readVerdict(s)).toMatchObject({
      verdict: 'exact',
      tags: { grossG: '485.5000' },
      pieces: { grossG: '485.4950' },
      tagWeight: { weightG: '0.0050', text: '5 mg', entered: true },
    });
    const without = await newParcelShop(h, 'No tag weight shop');
    const other = await weighedParcel(h, without);
    await seedTags(h, without, other);
    expect((await h.call('saveTag', pendant(-50), { session: without.staff })).status).toBe(200);
    expect(await storedParcel(h, without)).toMatchObject({ status: 'stopped', verdict: 'mismatch', gap_net_units: -50 });
  });

  it('3: tagging is never refused for a tag-weight gap; the parcel stops only after the 12th tag', async () => {
    const s = await newParcelShop(h);
    await weighedParcel(h, s);
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
    for (const [i, kindId] of TWELVE.entries()) {
      const body = i === 11 ? pendant(0) : { ...kada11, tagNo: `TAG-${9101 + i}`, kindId, name: `Piece ${i + 1}` };
      const res = await h.call('saveTag', body, { session: s.staff });
      expect(res.status, `tag ${i + 1}: ${JSON.stringify(res.body)}`).toBe(200);
      const stored = await storedParcel(h, s);
      if (i < 11) expect(stored).toMatchObject({ status: 'open', verdict: 'incomplete' });
    }
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', gap_net_units: 50 });
    expect(await entriesOf(h, s, 'parcel_stopped')).toHaveLength(1);
  });

  it('4: a tag weight entered after tagging stops an exact parcel once and tells the owner', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'open', verdict: 'exact' });
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'stopped', verdict: 'mismatch', gap_net_units: 50 });
    expect(await entriesOf(h, s, 'parcel_stopped')).toHaveLength(1);
    expect(await outboxOf(h, s, 'parcel.stopped')).toHaveLength(1);
    expect(await entriesOf(h, s, 'parcel_tag_weight_recorded')).toHaveLength(1);
    await notifyConsumer(h.pool, manualClock(SERVER_NOW), s.shop).drain();
    expect((await notificationsOf(h.pool, s.shop, 'parcel_mismatch')).length).toBeGreaterThan(0);
  });

  it('5: the owner flow still works on a parcel the tag weight stopped', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    expect((await record(s, { value: '5', unit: 'mg' })).status).toBe(200);
    const res = await h.call(
      'ownerAcceptLoss',
      { parcelId: PARCEL, version: await parcelVersion(h, s, PARCEL), reason: 'tags were weighed twice' },
      { session: s.owner },
    );
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true } });
    const { rows } = await h.pool.query('select status, loss_units from parcels where shop_id = $1 and code = $2', [s.shop.shopId, PARCEL]);
    expect(rows[0]).toMatchObject({ status: 'released', loss_units: 50 });
  });

  it('5b: the owner can still send the stopped parcel back', async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    await linkJob(h, s, parcelId, { status: 'handed_over' });
    expect((await record(s, { value: '5', unit: 'mg' })).status).toBe(200);
    const res = await h.call('ownerSendBack', { parcelId: PARCEL, version: await parcelVersion(h, s, PARCEL) }, { session: s.owner });
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true } });
    expect((await h.pool.query('select resolution from parcels where shop_id = $1 and code = $2', [s.shop.shopId, PARCEL])).rows[0]).toEqual({ resolution: 'sent_back' });
  });

  it('6: a scale given counts as one more weighing in the ceiling; none adds nothing', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    expect((await storedTag(s)).weighing_count).toBe(13);
    expect(await record(s, { value: '0', unit: 'mg' }, { scaleId: 'SC-BENCH' })).toEqual({ status: 200, body: { ok: true } });
    expect((await storedTag(s)).weighing_count).toBe(14);
    expect(await readParcel(s)).toMatchObject({ tagWeight: { text: '0 mg', scaleId: 'SC-BENCH' } });
    const plain = await newParcelShop(h, 'Plain shop');
    await twelveTagged(h, plain);
    expect((await record(plain, { value: '0', unit: 'mg' })).status).toBe(200);
    expect((await storedTag(plain)).weighing_count).toBe(13);
  });

  it('7: it is allowed after tagging has started', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId, 3);
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual({ status: 200, body: { ok: true } });
  });

  it('8: refusals', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual(refused(PARCEL_MESSAGES.weighFirst));
    await recordArrival(h, s, PARCEL);
    expect(await record(s, { value: '  ', unit: 'mg' })).toEqual(refused(TAG_WEIGHT_MESSAGES.enter));
    expect(await record(s, { value: '0.05', unit: 'mg' })).toEqual(refused(TAG_WEIGHT_MESSAGES.tooFine));
    expect(await record(s, { value: 'abc', unit: 'mg' })).toEqual(refused(TAG_WEIGHT_MESSAGES.notNumber));
    expect((await record(s, { value: '5', unit: 'lb' })).status).toBe(400);
    const missing = await h.call('recordParcelTagWeight', { parcelId: PARCEL, version: await parcelVersion(h, s, PARCEL) }, { session: s.staff });
    expect(missing.status).toBe(400);
    const stale = await h.call('recordParcelTagWeight', { parcelId: PARCEL, version: 1, tagWeight: { value: '5', unit: 'mg' } }, { session: s.staff });
    expect(stale.status).toBe(409);
    const unknownScale = await record(s, { value: '5', unit: 'mg' }, { scaleId: 'SC-NOPE' });
    expect(unknownScale.status).toBeGreaterThanOrEqual(400);
    expect(JSON.stringify(unknownScale.body)).toContain('Pick the scale this was weighed on.');
    expect((await record(s, { value: '5', unit: 'mg' }, {}, s.karigar)).status).toBe(403);
    expect((await storedTag(s)).tag_weight_units).toBeNull();
    expect(await entriesOf(h, s, 'parcel_tag_weight_recorded')).toEqual([]);
    await setParcelStatus(h, s, PARCEL, 'stopped');
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual(refused(PARCEL_MESSAGES.stopped));
    await setParcelStatus(h, s, PARCEL, 'released');
    expect(await record(s, { value: '5', unit: 'mg' })).toEqual(refused(PARCEL_MESSAGES.released));
  });

  it('9: a parcel with no tag weight is judged as before', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s);
    const v = await readVerdict(s);
    expect(v).toMatchObject({ verdict: 'exact', tagWeight: { entered: false, weightG: '0.0000' } });
    expect(v.tags).toEqual(v.pieces);
  });
  it('arrival: a tag weight typed with the arrival is stored (5 mg = 50 units), blank stores none, a bad figure refuses the whole arrival', async () => {
    const s = await newParcelShop(h);
    await addHandedParcel(h, s);
    const bad = await recordArrival(h, s, PARCEL, { tagWeight: { value: 'abc', unit: 'mg' } });
    expect(bad.status).not.toBe(200);
    expect(await storedTag(s)).toMatchObject({ tag_weight_units: null });
    expect(await recordArrival(h, s, PARCEL, { tagWeight: { value: '5', unit: 'mg' } })).toMatchObject({ status: 200, body: { ok: true } });
    expect((await storedTag(s)).tag_weight_units).toBe(50);
    expect(await readParcel(s)).toMatchObject({ tagWeight: { weightG: '0.0050', text: '5 mg', byName: 'Rajesh Verma' } });
    const blank = await newParcelShop(h);
    await addHandedParcel(h, blank);
    expect(await recordArrival(h, blank, PARCEL, { tagWeight: { value: '  ', unit: 'mg' } })).toMatchObject({ status: 200 });
    expect((await storedTag(blank)).tag_weight_units).toBeNull();
  });
});
