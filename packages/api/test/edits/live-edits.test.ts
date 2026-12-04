/**
 * EP-25-S12 live, server side: Rajesh Verma (staff, the proposer), Deepak Rao (staff), Sanjay Seth
 * (owner) and a karigar are signed in through the real app on port 0, each as the shared
 * LiveClient on a Node Server-Sent Events stream (pattern of test/stock/live-stock.test.ts). Rajesh
 * proposes 48.6500 → 48.6100 g on TAG-8841, the owner sends the token and applies it with the
 * digits the fake sender kept. Rajesh's drawer holds what the web drawer reads (Read Piece, the
 * piece's edit history, Read Stock totals) and reads them again on every event, as the web event
 * map does.
 */
import { gramsToUnits, LIVE_CATALOGUE } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, openBrowser, until } from '../parcels/live-parcel-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { FakeEditTokenSender } from './fake-edit-token-sender.js';
const EDIT_NAMES = [LIVE_CATALOGUE['edit.applied'].name, LIVE_CATALOGUE['edit.proposed'].name];
interface HistoryItem {
  editId: string;
  status: string;
  from: string;
  to: string;
  decidedBy: { name: string } | null;
}
/** What Rajesh's drawer on TAG-8841 shows, read from the server. */
interface Drawer {
  grossG: string;
  pureGoldG: string;
  version: number;
  history: HistoryItem[];
  open: unknown;
  floorPureUnits: number;
}
const units = (g: string): number => {
  const parsed = gramsToUnits(g);
  if (!parsed.ok) throw new Error(`not grams: ${g}`);
  return parsed.units;
};
describeDb('EP-25-S12 live edits: the applied change reaches the stock screens', () => {
  let h: LiveHarness;
  const tokens = new FakeEditTokenSender();
  const browsers: Browser[] = [];
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let karigar: Browser;
  let drawer: Drawer;
  let reads = 0;
  const call = async (op: string, input: unknown, b: Browser) => {
    const res = await h.call(op, input, b.token);
    expect(res.status, `${op} ${JSON.stringify(res.body)}`).toBe(200);
    return res.body;
  };
  async function readDrawer(b: Browser): Promise<Drawer> {
    const [piece, history, totals] = await Promise.all([
      call('readPiece', { tagNo: 'TAG-8841' }, b),
      call('listPieceEditHistory', { tagNo: 'TAG-8841', pageSize: 50 }, b),
      call('readStockTotals', {}, b),
    ]);
    const p = piece.piece as { grossG: string; pureGoldG: string; version: number };
    return {
      grossG: p.grossG,
      pureGoldG: p.pureGoldG,
      version: p.version,
      history: history.items as HistoryItem[],
      open: history.open,
      floorPureUnits: units(totals.pureGoldG as string),
    };
  }
  /** Reads the drawer again; a later read never loses to an earlier one that answers after it. */
  async function refresh() {
    const mine = ++reads;
    const next = await readDrawer(rajesh);
    if (mine === reads) drawer = next;
  }
  /** Rajesh proposes the 40 mg shave on TAG-8841 and the owner sends the token; returns the edit code. */
  async function proposeAndSend(to: string): Promise<string> {
    const proposed = await call('proposeEdit', { tagNo: 'TAG-8841', field: 'grossG', to, reason: 'Re-weighed on the shop scale' }, rajesh);
    const editId = proposed.id as string;
    const agreed = await call('ownerAgreeEdit', { editId }, sanjay);
    expect(agreed).toMatchObject({ ok: true, sent: true });
    return editId;
  }
  const apply = (editId: string) => call('applyEdit', { editId, token: tokens.digitsFor(editId) }, sanjay);
  const editEventsOf = (b: Browser, from = 0) => b.events.slice(from).filter((e) => EDIT_NAMES.includes(e.name));
  beforeAll(async () => {
    h = await startLiveHarness({ editTokens: tokens });
    rajesh = await openBrowser(h, 'Rajesh Verma', 'staff');
    deepak = await openBrowser(h, 'Deepak Rao', 'staff');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    karigar = await openBrowser(h, 'Lakshmi Devi', 'karigar');
    browsers.push(rajesh, deepak, sanjay, karigar);
    // TAG-8841: 48.6500 g on the scale, 7.0600 g of stones, 41.5900 g pure; TAG-8802 is also on the floor.
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8841', name: 'Antique Kundan Choker' });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8802', name: 'Floral Polki Bangles', grossUnits: 640_000, stoneUnits: 65_100 });
    drawer = await readDrawer(rajesh);
    rajesh.client.onEvent(() => void refresh());
  });
  afterAll(async () => {
    for (const b of browsers) b.client.stop();
    await h?.close();
  });
  it('the drawer opens on 48.6500 g gross, 41.5900 g pure and no edits', () => {
    expect(drawer).toMatchObject({ grossG: '48.6500', pureGoldG: '41.5900', history: [], open: null });
  });
  it('AC1: Sanjay applies the edit; within about 1 s Rajesh\'s drawer shows 48.6100 g, 41.5500 g pure and the applied entry', async () => {
    const editId = await proposeAndSend('48.6100');
    await until(() => drawer.open !== null, 1_000, 'the open proposal reaching Rajesh');
    const before = drawer;
    const from = rajesh.events.length;
    const t0 = Date.now();
    await apply(editId);
    await until(() => drawer.grossG === '48.6100' && drawer.history.length === 1, 1_000, 'the applied change reaching Rajesh\'s drawer');
    expect(Date.now() - t0).toBeLessThan(1_000);
    const applied = rajesh.events.slice(from).filter((e) => e.name === LIVE_CATALOGUE['edit.applied'].name);
    expect(applied.map((e) => e.entityId)).toEqual(['TAG-8841']);
    expect(applied[0].entityVersion).toBeGreaterThan(before.version);
    expect(drawer).toMatchObject({ grossG: '48.6100', pureGoldG: '41.5500', open: null });
    expect(drawer.history).toEqual([
      expect.objectContaining({ editId, status: 'applied', from: '48.6500', to: '48.6100', decidedBy: { name: 'Sanjay Seth' } }),
    ]);
    expect(before.floorPureUnits - drawer.floorPureUnits).toBe(400);
    // Every staff member gets it too, not only the proposer.
    await until(() => deepak.events.some((e) => e.name === LIVE_CATALOGUE['edit.applied'].name), 1_000, 'Deepak receiving Edit applied');
  });
  it('AC4: the karigar\'s connection receives no edit event', async () => {
    await sleep(150);
    expect(editEventsOf(sanjay).length).toBeGreaterThan(0);
    expect(editEventsOf(karigar)).toEqual([]);
  });
  it('AC5: Rajesh is cut off while the next edit is applied; after reconnect he catches up and shows the new weight', async () => {
    const editId = await proposeAndSend('48.6000');
    await until(() => drawer.open !== null, 1_000, 'the second proposal reaching Rajesh');
    const from = rajesh.events.length;
    rajesh.stream.cutOff(600);
    await until(() => rajesh.client.status() === 'reconnecting', 1_000, 'Rajesh noticing the cut');
    await apply(editId);
    await sleep(100);
    expect(drawer.grossG).toBe('48.6100');
    await until(() => rajesh.client.status() === 'open', 3_000, 'Rajesh reconnecting');
    await until(() => drawer.grossG === '48.6000' && drawer.history.length === 2, 3_000, 'the new weight after catch-up');
    const caught = rajesh.events.slice(from).filter((e) => e.name === LIVE_CATALOGUE['edit.applied'].name);
    expect(caught.map((e) => e.entityId)).toEqual(['TAG-8841']);
    expect(drawer).toMatchObject({ grossG: '48.6000', pureGoldG: '41.5400', open: null });
  });
  it('EP-40-S9 AC4: no connection, staff, owner or karigar, received a token value in any event', () => {
    const sent = tokens.allDigits();
    expect(sent.length).toBeGreaterThanOrEqual(2);
    for (const b of browsers) {
      const received = JSON.stringify(b.events);
      for (const digits of sent) expect(received, `${digits} reached a connection`).not.toMatch(new RegExp(`(?<!\\d)${digits}(?!\\d)`));
    }
    expect(editEventsOf(sanjay).length).toBeGreaterThan(0);
    expect(editEventsOf(rajesh).length).toBeGreaterThan(0);
  });
});
