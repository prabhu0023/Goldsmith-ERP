/**
 * Two staff tag one parcel live (EP-21-S11, epic AC3), with the send-back (S9 AC2) and the stop
 * (S13 AC2) reaching the open forms. Rajesh Verma and Deepak Rao sign in for real and both have
 * BATCH-2026-044 open (joinParcelPresence, which subscribes them to parcel:BATCH-2026-044) with
 * 7 of 12 tagged. "Tag saved on a shared parcel" carries only the strict envelope; the kind and
 * tagger reach the other browser through the readParcel refetch (FU-EP21-03).
 */
import type { LiveEnvelope } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, ITEM_8, openBrowser, PARCEL, seedDraftPieces, seedWeighedParcel, until } from './live-parcel-helpers.js';
import { KINDS as K, SEVEN_TAGGED } from './parcel-test-helpers.js';
describeDb('EP-21-S11 two staff tag one parcel live', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let parcelId: string;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    // Rajesh is the checker here, so the owner has QC on for him; Deepak only tags.
    await h.pool.query('update users set can_qc = true where id = $1', [rajesh.userId]);
    deepak = await openBrowser(h, 'Deepak Rao');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    parcelId = await seedWeighedParcel(h, rajesh.token);
    await seedDraftPieces(h, parcelId, SEVEN_TAGGED);
    // 7 × 9.0000 g (1.1000 g stones) and the 5 tags these tests save at 84.5000 g (6.1000 g) weigh
    // up to 485.5000 g (38.2000 g) exactly, so EP-23's gate keeps the parcel open at 12 of 12.
    await h.pool.query('update pieces set gross_units = 90000, stone_units = 11000 where parcel_id = $1', [parcelId]);
    rajesh.client.joinPresence(PARCEL);
    deepak.client.joinPresence(PARCEL);
    await until(() => (rajesh.presence.get(PARCEL) ?? []).some((o) => o.name === 'Deepak Rao'), 2_000, 'Rajesh seeing Deepak on the parcel');
    await until(() => (deepak.presence.get(PARCEL) ?? []).some((o) => o.name === 'Rajesh Verma'), 2_000, 'Deepak seeing Rajesh on the parcel');
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak, sanjay]) b?.client.stop();
    await h?.close();
  });
  const read = async (b: Browser) => {
    const res = await h.call('readParcel', { parcelId: PARCEL }, b.token);
    expect(res.status).toBe(200);
    return res.body.parcel as {
      status: string;
      progress: { tagged: number; expected: number };
      manifest: Array<{ kind: string; left: number }>;
      pieces: Array<{ tagNo: string; kind: string; taggedByName: string; version: number; retag: { byName: string } | null }>;
    };
  };
  const savedEvent = (b: Browser, tagNo: string) => (): LiveEnvelope | undefined =>
    b.events.find((e) => e.name === 'Tag saved on a shared parcel' && e.entityId === tagNo);
  it('S11 AC1: Deepak saves item 8 as the last Temple Haram; within 1 second Rajesh has the event, then reads 8 of 12 with Temple Haram gone from STILL TO TAG (epic AC3)', async () => {
    const t0 = Date.now();
    const res = await h.call('saveTag', ITEM_8, deepak.token);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    await until(() => savedEvent(rajesh, 'TAG-9108')() !== undefined, 1_000, 'Rajesh receiving Deepak\'s tag');
    expect(Date.now() - t0).toBeLessThan(1_000);
    const parcel = await read(rajesh);
    expect(parcel.progress).toMatchObject({ tagged: 8, expected: 12 });
    const stillToTag = parcel.manifest.filter((r) => r.left > 0).map((r) => r.kind);
    expect(stillToTag).not.toContain(K.haram.name);
    expect(stillToTag).toEqual([K.kada.name, K.pendant.name]);
    // The saver gets his answer from the API, not the event.
    await sleep(100);
    expect(savedEvent(deepak, 'TAG-9108')()).toBeUndefined();
  });
  it('S11 AC2 server: a Temple Haram sent anyway after Deepak filled the kind is accepted, because only the list total caps the tags', async () => {
    const res = await h.call('saveTag', { ...ITEM_8, tagNo: 'TAG-9120' }, rajesh.token);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'TAG-9120' } });
    expect((await read(rajesh)).progress).toMatchObject({ tagged: 9, expected: 12 });
    // Take the extra piece out again, so the tests below keep their counts (8 of 12 before them).
    await h.pool.query(`delete from pieces where shop_id = $1 and tag_no = 'TAG-9120'`, [h.shop.shopId]);
    expect((await read(rajesh)).progress).toMatchObject({ tagged: 8, expected: 12 });
  });
  it('S11 AC3 server: when Deepak takes the number Rajesh reserved, the refetch shows it taken and the next reservation is another number', async () => {
    const reserved = (await h.call('reserveTagNumber', {}, rajesh.token)).body.tagNo as string;
    const kada = { ...ITEM_8, kindId: K.kada.code, name: 'Polki Kada', tagNo: reserved };
    expect((await h.call('saveTag', kada, deepak.token)).status).toBe(200);
    await until(() => savedEvent(rajesh, reserved)() !== undefined, 1_000, 'Rajesh receiving the taken number');
    expect((await read(rajesh)).pieces.map((p) => p.tagNo)).toContain(reserved);
    const next = (await h.call('reserveTagNumber', {}, rajesh.token)).body.tagNo as string;
    expect(next).not.toBe(reserved);
    expect(await h.call('saveTag', { ...kada, tagNo: reserved }, rajesh.token)).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'tagNo', message: `${reserved} is already used on another piece.` },
    });
  });
  it('S11 AC4: Rajesh\'s connection drops while Deepak saves two tags; when it returns the refetch has both and his live events flow again', async () => {
    rajesh.stream.cutOff(600);
    await until(() => rajesh.client.status() === 'reconnecting', 1_000, 'Rajesh noticing the cut');
    for (const tagNo of ['TAG-9131', 'TAG-9132']) {
      expect((await h.call('saveTag', { ...ITEM_8, kindId: K.kada.code, name: 'Polki Kada', tagNo }, deepak.token)).status).toBe(200);
    }
    await until(() => rajesh.client.status() === 'open', 3_000, 'Rajesh reconnecting');
    // The catch-up read (EP-08-S10): both tags are on the parcel.
    const parcel = await read(rajesh);
    expect(parcel.progress.tagged).toBe(11);
    expect(parcel.pieces.map((p) => p.tagNo)).toEqual(expect.arrayContaining(['TAG-9131', 'TAG-9132']));
    // The re-join after the reconnect puts him back on the parcel's channel: the next tag reaches him live.
    const onParcel = () =>
      h.live.connections().some((c) => c.id === rajesh.client.connectionId() && c.channels.includes(`parcel:${PARCEL}`));
    await until(onParcel, 2_000, 'Rajesh back on the parcel');
    const pendant = { ...ITEM_8, kindId: K.pendant.code, name: 'Meenakari Pendant', tagNo: 'TAG-9133' };
    expect((await h.call('saveTag', pendant, deepak.token)).status).toBe(200);
    await until(() => savedEvent(rajesh, 'TAG-9133')() !== undefined, 1_000, 'Rajesh receiving the next tag');
  });
  it('S11 AC5: the event has exactly the 7 envelope fields, no weight, the tag and piece version; kind and tagger come from the refetch', async () => {
    const event = savedEvent(rajesh, 'TAG-9108')() as LiveEnvelope;
    expect(Object.keys(event).sort()).toEqual(['audience', 'emittedAt', 'entityId', 'entityType', 'entityVersion', 'name', 'seq']);
    expect(JSON.stringify(event)).not.toMatch(/gross|stone|weight|units|grams|Deepak/i);
    expect(event).toMatchObject({ entityType: 'piece', entityId: 'TAG-9108', audience: { channels: [`parcel:${PARCEL}`] } });
    const piece = (await read(rajesh)).pieces.find((p) => p.tagNo === 'TAG-9108');
    expect(piece).toMatchObject({ kind: K.haram.name, taggedByName: 'Deepak Rao', version: event.entityVersion });
  });
  it('S9 AC2: Rajesh sends TAG-9108 back; within 1 second Deepak has the event and reads it "Sent back by Rajesh Verma"', async () => {
    const version = (await read(rajesh)).pieces.find((p) => p.tagNo === 'TAG-9108')?.version;
    const t0 = Date.now();
    const res = await h.call('sendTagBack', { parcelId: PARCEL, tagNo: 'TAG-9108', version, reason: 'Re-weigh' }, rajesh.token);
    expect(res).toEqual({ status: 200, body: { ok: true } });
    await until(() => deepak.events.some((e) => e.entityId === 'TAG-9108' && e.entityVersion === (version ?? 0) + 1), 1_000, 'Deepak receiving the send-back');
    expect(Date.now() - t0).toBeLessThan(1_000);
    const piece = (await read(deepak)).pieces.find((p) => p.tagNo === 'TAG-9108');
    expect(piece?.retag).toMatchObject({ byName: 'Rajesh Verma' });
  });
  it('S13 AC2: the parcel stops; within 1 second "Parcel stopped" reaches Rajesh\'s and Deepak\'s open forms, and the refetch reads stopped', async () => {
    await h.pool.query(`update parcels set status = 'stopped' where shop_id = $1 and code = $2`, [h.shop.shopId, PARCEL]);
    const t0 = Date.now();
    const res = await h.devEmit({ event: 'parcel.stopped', entityId: PARCEL }, sanjay.token);
    expect(res).toEqual({ status: 200, body: { ok: true } });
    const stopped = (b: Browser) => () => b.events.some((e) => e.name === 'Parcel stopped (mismatch or raised problem)' && e.entityId === PARCEL);
    await until(stopped(rajesh), 1_000, 'Rajesh receiving the stop');
    await until(stopped(deepak), 1_000, 'Deepak receiving the stop');
    expect(Date.now() - t0).toBeLessThan(1_000);
    await until(stopped(sanjay), 1_000, 'the owner receiving the stop');
    expect((await read(rajesh)).status).toBe('stopped');
  });
});
