/**
 * EP-21-S12: who else has an item open. joinParcelPresence takes the tag number of the item open
 * on the form (`pieceId`); the others on the parcel see it next to the name, a move to another
 * item updates the list, and an entry without heartbeats expires (300 ms in the harness, 30 s in
 * production). Presence only shows names: it never blocks a save (delegated answer).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, ITEM_8, openBrowser, PARCEL, seedWeighedParcel, until } from './live-parcel-helpers.js';
describeDb('EP-21-S12 who else has an item open', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    deepak = await openBrowser(h, 'Deepak Rao');
    await seedWeighedParcel(h, rajesh.token);
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak]) b?.client.stop();
    await h?.close();
  });
  const sees = (b: Browser, others: Array<{ name: string; pieceId?: string }>) => () =>
    JSON.stringify((b.presence.get(PARCEL) ?? []).map((o) => ({ name: o.name, pieceId: o.pieceId }))) ===
    JSON.stringify(others.map((o) => ({ name: o.name, pieceId: o.pieceId })));
  it('S12 AC1: Deepak and Rajesh on item 8 (TAG-9108) each see the other\'s name and item within 1 second', async () => {
    deepak.client.joinPresence(PARCEL, 'TAG-9108');
    const t0 = Date.now();
    rajesh.client.joinPresence(PARCEL, 'TAG-9108');
    await until(sees(rajesh, [{ name: 'Deepak Rao', pieceId: 'TAG-9108' }]), 1_000, 'Rajesh seeing Deepak on TAG-9108');
    await until(sees(deepak, [{ name: 'Rajesh Verma', pieceId: 'TAG-9108' }]), 1_000, 'Deepak seeing Rajesh on TAG-9108');
    expect(Date.now() - t0).toBeLessThan(1_000);
    // Heartbeats keep the item past the server's timeout.
    await new Promise((r) => setTimeout(r, 500));
    expect(sees(rajesh, [{ name: 'Deepak Rao', pieceId: 'TAG-9108' }])()).toBe(true);
  });
  it('S12 AC2: Deepak moves to item 9 and then closes the form; Rajesh\'s list follows', async () => {
    deepak.client.joinPresence(PARCEL, 'TAG-9109');
    await until(sees(rajesh, [{ name: 'Deepak Rao', pieceId: 'TAG-9109' }]), 1_000, 'Rajesh seeing Deepak move to TAG-9109');
    deepak.client.leavePresence(PARCEL);
    await until(sees(rajesh, []), 1_000, 'Deepak leaving Rajesh\'s list');
  });
  it('S12 AC3: a browser that stops sending heartbeats without leaving is removed after the timeout', async () => {
    const meena = await h.user('Meena Iyer');
    const stream = await h.connect(meena.token);
    const join = await h.call('joinParcelPresence', { connectionId: stream.hello?.connectionId, parcelId: PARCEL, pieceId: 'TAG-9110' }, meena.token);
    expect(join.status).toBe(200);
    await until(sees(rajesh, [{ name: 'Meena Iyer', pieceId: 'TAG-9110' }]), 1_000, 'Rajesh seeing Meena');
    // No heartbeat follows: the 300 ms harness timeout (30 s in production) and the sweep remove her.
    await until(sees(rajesh, []), 2_000, 'Meena expiring');
    stream.close();
  });
  it('S12 AC4: with both on item 8, presence blocks neither save; the tagging rules decide', async () => {
    deepak.client.joinPresence(PARCEL, 'TAG-9108');
    await until(sees(rajesh, [{ name: 'Deepak Rao', pieceId: 'TAG-9108' }]), 1_000, 'Rajesh seeing Deepak on TAG-9108');
    expect(await h.call('saveTag', ITEM_8, rajesh.token)).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    expect(await h.call('saveTag', ITEM_8, deepak.token)).toEqual({
      status: 400,
      body: { code: 'validation', field: 'tagNo', message: 'TAG-9108 is already used on another piece.' },
    });
    expect((await h.call('saveTag', { ...ITEM_8, tagNo: 'TAG-9109' }, deepak.token)).status).toBe(200);
  });
  it('S12 AC5: a karigar session sending presence for an item is refused', async () => {
    const karigar = await h.user('Mahesh Soni', 'karigar');
    const stream = await h.connect(karigar.token);
    const res = await h.call('joinParcelPresence', { connectionId: stream.hello?.connectionId, parcelId: PARCEL, pieceId: 'TAG-9108' }, karigar.token);
    expect(res).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    stream.close();
  });
});
