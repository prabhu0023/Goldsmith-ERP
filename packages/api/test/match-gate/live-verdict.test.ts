/**
 * The verdict live (EP-23-S3 AC1, S7 AC2, AC3). Rajesh Verma and Deepak Rao (staff) and Sanjay
 * Seth (owner) sign in for real with the shared LiveClient. Deepak's 12th tag reaches Rajesh as
 * "Tag saved on a shared parcel" and his readParcelVerdict refetch reads exact; a mismatched 12th
 * tag on another parcel reaches the owner and the staff on that parcel as "Parcel stopped".
 */
import type { LiveEnvelope } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, openBrowser, seedDraftPieces, seedWeighedParcel, until } from '../parcels/live-parcel-helpers.js';
import { MANIFEST_12, WHOLE_PARCEL } from '../parcels/parcel-test-helpers.js';
import { PARCEL, pendant, TWELVE } from './match-gate-helpers.js';

const STOPPING = 'BATCH-2026-045';
const STOPPED_EVENT = 'Parcel stopped (mismatch or raised problem)';

describeDb('EP-23 the verdict live', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    deepak = await openBrowser(h, 'Deepak Rao');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    const exactId = await seedWeighedParcel(h, rajesh.token);
    const karigar = await h.pool.query<{ id: string }>(`select id from karigars where shop_id = $1 and code = 'KG-02'`, [h.shop.shopId]);
    const { rows } = await h.pool.query<{ id: string }>(
      'insert into parcels (shop_id, location_id, code, karigar_id, arrived_at) values ($1, $2, $3, $4, now()) returning id',
      [h.shop.shopId, h.shop.locationId, STOPPING, karigar.rows[0].id],
    );
    const arrival = await h.call('recordParcelArrival', { parcelId: STOPPING, version: 1, weighings: WHOLE_PARCEL, manifest: MANIFEST_12 }, rajesh.token);
    expect(arrival.status, JSON.stringify(arrival.body)).toBe(200);
    for (const [parcelId, first] of [
      [exactId, 9101],
      [rows[0].id, 9201],
    ] as const) {
      await seedDraftPieces(h, parcelId, TWELVE.slice(0, 11), first);
      // 11 × 40.0000 g (3.0000 g stones) plus the 45.5000 g (5.2000 g) pendant weigh up exactly.
      await h.pool.query('update pieces set gross_units = 400000, stone_units = 30000 where parcel_id = $1', [parcelId]);
    }
    for (const b of [rajesh, deepak]) {
      b.client.joinPresence(PARCEL);
      b.client.joinPresence(STOPPING);
    }
    const onBoth = (b: Browser) => () =>
      h.live
        .connections()
        .some((c) => c.id === b.client.connectionId() && c.channels.includes(`parcel:${PARCEL}`) && c.channels.includes(`parcel:${STOPPING}`));
    await until(onBoth(rajesh), 2_000, 'Rajesh on both parcels');
    await until(onBoth(deepak), 2_000, 'Deepak on both parcels');
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak, sanjay]) b?.client.stop();
    await h?.close();
  });
  const event = (b: Browser, name: string, entityId: string) => (): LiveEnvelope | undefined =>
    b.events.find((e) => e.name === name && e.entityId === entityId);

  it('S3 AC1: Deepak saves the 12th tag; within 1 second Rajesh has the event and his verdict refetch reads exact, 12 of 12', async () => {
    const t0 = Date.now();
    expect((await h.call('saveTag', pendant(), deepak.token)).status).toBe(200);
    await until(() => event(rajesh, 'Tag saved on a shared parcel', 'TAG-9112')() !== undefined, 1_000, 'Rajesh receiving the 12th tag');
    expect(Date.now() - t0).toBeLessThan(1_000);
    const res = await h.call('readParcelVerdict', { parcelId: PARCEL }, rajesh.token);
    expect(res.status).toBe(200);
    expect(res.body.verdict).toMatchObject({ verdict: 'exact', tagged: 12, expected: 12, status: 'open' });
    expect(sanjay.events.some((e) => e.name === STOPPED_EVENT)).toBe(false);
  });

  it('S7 AC2, AC3: a mismatched 12th tag reaches the owner and both staff on the parcel as "Parcel stopped" within 1 second', async () => {
    const t0 = Date.now();
    const res = await h.call('saveTag', { ...pendant(-1380), parcelId: STOPPING, tagNo: 'TAG-9212' }, deepak.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    for (const [b, who] of [
      [sanjay, 'the owner'],
      [rajesh, 'Rajesh'],
      [deepak, 'Deepak'],
    ] as const) {
      await until(() => event(b, STOPPED_EVENT, STOPPING)() !== undefined, 1_000, `${who} receiving the stop`);
    }
    expect(Date.now() - t0).toBeLessThan(1_000);
    const stopped = event(sanjay, STOPPED_EVENT, STOPPING)() as LiveEnvelope;
    expect(JSON.stringify(stopped)).not.toMatch(/gross|stone|weight|units|grams/i);
    const read = await h.call('readParcelVerdict', { parcelId: STOPPING }, rajesh.token);
    expect(read.body.verdict).toMatchObject({ verdict: 'mismatch', status: 'stopped', worstMg: '138 mg' });
  });
});
