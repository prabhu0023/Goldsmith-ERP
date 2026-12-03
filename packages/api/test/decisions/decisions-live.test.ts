/**
 * EP-32-S12 live, server side (epic AC3): the owner holds one live stream and Rajesh Verma and
 * Deepak Rao (staff) act on their own signed-in sessions. Each "browser" is the shared LiveClient
 * (the code the web app runs) on a Node Server-Sent Events stream, signed in through the real
 * POST /api/auth/signIn, against the real app on port 0 with the production handlers (pattern of
 * test/live/two-clients.test.ts and test/edits/live-edits.test.ts). After each event the owner
 * reads what the web event map refetches: readOwnerQueue, readRailBadges, readGoldLocations and
 * readWentThroughToday. No dev server and no real browser.
 */
import { gramsToUnits, LIVE_CATALOGUE, type LiveEnvelope } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { FakeEditTokenSender } from '../edits/fake-edit-token-sender.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, openBrowser, seedDraftPieces, seedWeighedParcel, until } from '../parcels/live-parcel-helpers.js';
import { MANIFEST_12, WHOLE_PARCEL } from '../parcels/parcel-test-helpers.js';
import { pendant, TWELVE } from '../match-gate/match-gate-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { SALE } from '../stock/stock-out-test-helpers.js';
const PROPOSED = LIVE_CATALOGUE['edit.proposed'].name;
const STOPPED = LIVE_CATALOGUE['parcel.stopped'].name;
const BILLED = LIVE_CATALOGUE['piece.billed'].name;
const RAISED = LIVE_CATALOGUE['problem.raised'].name;
const CLEARED = LIVE_CATALOGUE['problem.cleared'].name;
const FIRST_STOP = 'BATCH-2026-045';
const SECOND_STOP = 'BATCH-2026-046';
interface Card {
  key: string;
  kind: string;
  title: string;
  detail: string;
  problemId: string | null;
}
const units = (g: string): number => {
  const parsed = gramsToUnits(g);
  if (!parsed.ok) throw new Error(`not grams: ${g}`);
  return parsed.units;
};
describeDb('EP-32-S12 the owner\'s Decisions cards live, from two staff sessions', () => {
  let h: LiveHarness;
  const browsers: Browser[] = [];
  const tokens = new FakeEditTokenSender();
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let karigarId: string;
  const call = async (op: string, input: unknown, b: Browser) => {
    const res = await h.call(op, input, b.token);
    expect(res.status, `${op} ${JSON.stringify(res.body)}`).toBe(200);
    return res.body;
  };
  const queue = async () => {
    const body = await call('readOwnerQueue', {}, sanjay);
    return { cards: body.cards as Card[], total: body.total as number };
  };
  const badge = async (b: Browser): Promise<number | undefined> =>
    ((await call('readRailBadges', {}, b)).badges as Record<string, number>).decisions;
  const eventsOf = (b: Browser, name: string, entityId?: string): LiveEnvelope[] =>
    b.events.filter((e) => e.name === name && (entityId === undefined || e.entityId === entityId));
  /** A parcel from KG-02 with 11 exact tags; Deepak saves the 12th, 1.3800 g short, and the parcel stops. */
  async function stopParcel(code: string, first: number): Promise<number> {
    const { rows } = await h.pool.query<{ id: string }>(
      'insert into parcels (shop_id, location_id, code, karigar_id, arrived_at) values ($1, $2, $3, $4, now()) returning id',
      [h.shop.shopId, h.shop.locationId, code, karigarId],
    );
    await call('recordParcelArrival', { parcelId: code, version: 1, weighings: WHOLE_PARCEL, manifest: MANIFEST_12 }, rajesh);
    await seedDraftPieces(h, rows[0].id, TWELVE.slice(0, 11), first);
    await h.pool.query('update pieces set gross_units = 400000, stone_units = 30000 where parcel_id = $1', [rows[0].id]);
    const t0 = Date.now();
    await call('saveTag', { ...pendant(-1380), parcelId: code, tagNo: `TAG-${first + 11}` }, deepak);
    return t0;
  }
  beforeAll(async () => {
    h = await startLiveHarness({ editTokens: tokens });
    rajesh = await openBrowser(h, 'Rajesh Verma', 'staff');
    deepak = await openBrowser(h, 'Deepak Rao', 'staff');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    browsers.push(rajesh, deepak, sanjay);
    await seedWeighedParcel(h, rajesh.token);
    karigarId = (await h.pool.query<{ id: string }>(`select id from karigars where shop_id = $1 and code = 'KG-02'`, [h.shop.shopId])).rows[0].id;
    // TAG-8841 (the edit), TAG-8802 (the problem) and TAG-9040 (the sale) are on the floor; TAG-9040 is 12.6000 g pure.
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8841', name: 'Antique Kundan Choker' });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8802', name: 'Floral Polki Bangles', grossUnits: 640_000, stoneUnits: 65_100 });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9040', grossUnits: 150_000, stoneUnits: 24_000 });
  });
  afterAll(async () => {
    for (const b of browsers) b?.client.stop();
    await h?.close();
  });
  it('the owner starts with an empty queue and a badge of 0', async () => {
    expect(await queue()).toEqual({ cards: [], total: 0 });
    expect(await badge(sanjay)).toBe(0);
  });
  it('S12 AC1, AC2: Rajesh proposes an edit; within about 1 s the owner has the event, the edits card and the badge up by 1', async () => {
    const before = (await badge(sanjay)) as number;
    const t0 = Date.now();
    await call('proposeEdit', { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100', reason: 'Re-weighed on the shop scale' }, rajesh);
    await until(() => eventsOf(sanjay, PROPOSED).length === 1, 1_000, 'the owner receiving Edit proposed');
    const cards = (await queue()).cards;
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(cards.filter((c) => c.kind === 'edits')).toHaveLength(1);
    expect(cards.find((c) => c.kind === 'edits')?.detail).toBe('Rajesh wants 40 mg off TAG-8841');
    expect(await badge(sanjay)).toBe(before + 1);
  });
  it('S12 AC1, AC2: a mismatch stop adds the mismatch card and the badge goes up by 1; the owner clears a raised problem and its card goes', async () => {
    const before = (await badge(sanjay)) as number;
    const t0 = await stopParcel(FIRST_STOP, 9201);
    await until(() => eventsOf(sanjay, STOPPED, FIRST_STOP).length === 1, 1_000, 'the owner receiving Parcel stopped');
    const stopped = (await queue()).cards;
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(stopped.find((c) => c.kind === 'parcel_mismatch')).toMatchObject({ key: FIRST_STOP });
    expect(await badge(sanjay)).toBe(before + 1);
    const problem = await call('raiseProblem', { targetKind: 'piece', targetId: 'TAG-8802', text: 'Hallmark stamp does not match the HUID' }, rajesh);
    await until(() => eventsOf(sanjay, RAISED).length >= 1, 1_000, 'the owner receiving Problem raised');
    const raised = (await queue()).cards.find((c) => c.kind === 'problem');
    expect(raised).toMatchObject({ key: problem.id, problemId: problem.id });
    expect(await badge(sanjay)).toBe(before + 2);
    await call('clearProblem', { problemId: problem.id }, sanjay);
    await until(() => eventsOf(sanjay, CLEARED).length >= 1, 1_000, 'the owner receiving Problem cleared');
    expect((await queue()).cards.some((c) => c.kind === 'problem')).toBe(false);
    expect(await badge(sanjay)).toBe(before + 1);
  });
  it('S12 AC3: Deepak stocks out TAG-9040; the owner gets Piece billed, floor gold falls by its 12.6000 g and pieces out rises by 1', async () => {
    const floorBefore = await call('readGoldLocations', {}, sanjay);
    const todayBefore = await call('readWentThroughToday', {}, sanjay);
    const piece = (await call('readPiece', { tagNo: 'TAG-9040' }, sanjay)).piece as { pureGoldG: string };
    const t0 = Date.now();
    await call('stockOut', { tagNos: ['TAG-9040'], ...SALE }, deepak);
    await until(() => eventsOf(sanjay, BILLED, 'TAG-9040').length === 1, 1_000, 'the owner receiving Piece billed');
    const floorAfter = await call('readGoldLocations', {}, sanjay);
    const todayAfter = await call('readWentThroughToday', {}, sanjay);
    expect(Date.now() - t0).toBeLessThan(1_000);
    const gold = (r: Record<string, unknown>) => units((r.floor as { pureGoldG: string }).pureGoldG);
    expect(piece.pureGoldG).toBe('12.6000');
    expect(gold(floorBefore) - gold(floorAfter)).toBe(units(piece.pureGoldG));
    expect((floorBefore.floor as { pieceCount: number }).pieceCount - (floorAfter.floor as { pieceCount: number }).pieceCount).toBe(1);
    expect((todayAfter.piecesOut as number) - (todayBefore.piecesOut as number)).toBe(1);
    expect((floorAfter.outToday as { pieceCount: number }).pieceCount).toBe(1);
  });
  it('S12 AC5: the owner is cut off while a second parcel stops; after the reconnect the stop arrives and the queue has the card', async () => {
    const before = (await badge(sanjay)) as number;
    sanjay.stream.cutOff(600);
    await until(() => sanjay.client.status() === 'reconnecting', 1_000, 'the owner noticing the cut');
    await stopParcel(SECOND_STOP, 9301);
    await sleep(100);
    expect(eventsOf(sanjay, STOPPED, SECOND_STOP)).toEqual([]);
    await until(() => sanjay.client.status() === 'open', 3_000, 'the owner reconnecting');
    await until(() => eventsOf(sanjay, STOPPED, SECOND_STOP).length === 1, 3_000, 'the replayed Parcel stopped');
    const cards = (await queue()).cards;
    expect(cards.filter((c) => c.kind === 'parcel_mismatch').map((c) => c.key)).toEqual([FIRST_STOP, SECOND_STOP]);
    expect(await badge(sanjay)).toBe(before + 1);
  });
  it('S13 AC2 (live): Rajesh\'s rail badges have no decisions, and he cannot read the owner queue', async () => {
    const badges = (await call('readRailBadges', {}, rajesh)).badges as Record<string, number>;
    expect(Object.keys(badges)).not.toContain('decisions');
    expect((await h.call('readOwnerQueue', {}, rajesh.token)).status).toBe(403);
    expect((await h.call('readOwnerQueue', {}, deepak.token)).status).toBe(403);
  });
});
