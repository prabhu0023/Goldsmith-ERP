/**
 * EP-26-S11 and S13 live: the real sale (POST /api/ops/stockOut) seen from other browsers. Each
 * browser is the shared LiveClient (the code the web app runs) on a Node Server-Sent Events
 * stream, signed in through the real POST /api/auth/signIn, against the real app on port 0.
 * Rajesh records the sale, Deepak is the seller and watches the stock screen, Sanjay is the owner
 * and Lakshmi a karigar. The model is test/stock/live-stock.test.ts; the difference is that the
 * sale is the real operation, not the dev route.
 */
import {
  createLiveClient,
  gramsToUnits,
  LIVE_CATALOGUE,
  type LiveClient,
  type LiveEnvelope,
  type LiveTimers,
} from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type NodeLiveStream, nodeLiveStream } from '../live/node-live-stream.js';
import { sessionCookie, tokenFrom } from '../support/api-harness.js';
import { addStockPiece } from './stock-test-helpers.js';
import { SALE } from './stock-out-test-helpers.js';
const PASSWORD = 'counter-2026!';
const BILLED = LIVE_CATALOGUE['piece.billed'].name;
const STOCK_NAMES = (['piece.billed', 'piece.scrapped', 'problem.raised', 'problem.cleared', 'parcel.released'] as const).map(
  (t) => LIVE_CATALOGUE[t].name,
);
const timers: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
};
interface Browser {
  name: string;
  userId: string;
  token: string;
  stream: NodeLiveStream;
  client: LiveClient;
  events: LiveEnvelope[];
}
/** What Deepak's stock screen shows, read from the server. */
interface Screen {
  canSell: string[];
  inStockCount: number;
  pureGoldUnits: number;
  piece: { status: string; soldBy: string | null; stockOut: { id: string; invoiceNo: string } | null };
  today: { piecesOut: number; pureGoldUnits: number };
}
async function until(check: () => boolean, ms: number, what: string): Promise<number> {
  const t0 = Date.now();
  while (!check()) {
    if (Date.now() - t0 > ms) throw new Error(`${what} did not happen within ${ms} ms`);
    await sleep(5);
  }
  return Date.now() - t0;
}
const units = (g: string): number => {
  const parsed = gramsToUnits(g);
  if (!parsed.ok) throw new Error(`not grams: ${g}`);
  return parsed.units;
};
describeDb('EP-26 live stock-out: the sale seen from other browsers', () => {
  let h: LiveHarness;
  const browsers: Browser[] = [];
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let lakshmi: Browser;
  async function browser(name: string, role: 'owner' | 'staff' | 'karigar'): Promise<Browser> {
    const user = await h.user(name, role, { password: PASSWORD });
    const { rows } = await h.pool.query<{ phone: string }>('select phone from users where id = $1', [user.id]);
    const res = await fetch(`${h.base}/api/auth/signIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone: rows[0].phone, password: PASSWORD }),
    });
    expect(res.status).toBe(200);
    const token = tokenFrom(res.headers.get('set-cookie'));
    if (!token) throw new Error('signIn set no session cookie');
    const stream = nodeLiveStream({ base: h.base, cookie: sessionCookie(token) });
    const client = createLiveClient({
      source: stream.source,
      timers,
      ops: { call: async (op, input) => ((await h.call(op, input, token)).status === 200 ? { ok: true } : { ok: false }) },
      checkSession: async () => {
        if (stream.isCut()) throw new Error('network is cut');
        const check = await fetch(`${h.base}/api/auth/readCurrentSession`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: sessionCookie(token) },
          body: '{}',
        });
        await check.body?.cancel();
        return check.status === 200;
      },
      backoff: { initialMs: 50, factor: 2, maxMs: 400 },
      presenceHeartbeatMs: 100,
    });
    const b: Browser = { name, userId: user.id, token, stream, client, events: [] };
    client.onEvent((e) => b.events.push(e));
    client.start();
    browsers.push(b);
    await until(() => client.status() === 'open', 2_000, `${name}'s connection`);
    return b;
  }
  const read = async (op: string, input: unknown, b: Browser) => {
    const res = await h.call(op, input, b.token);
    expect(res.status, `${op} ${JSON.stringify(res.body)}`).toBe(200);
    return res.body;
  };
  async function readScreen(b: Browser): Promise<Screen> {
    const [canSell, totals, piece, today] = await Promise.all([
      read('listPieces', { filter: 'can_sell', pageSize: 200 }, b),
      read('readStockTotals', {}, b),
      read('readPiece', { tagNo: 'TAG-8841' }, b),
      read('readStockOutToday', {}, b),
    ]);
    return {
      canSell: (canSell.items as Array<{ tagNo: string }>).map((p) => p.tagNo),
      inStockCount: totals.inStockCount as number,
      pureGoldUnits: units(totals.pureGoldG as string),
      piece: piece.piece as Screen['piece'],
      today: { piecesOut: today.piecesOut as number, pureGoldUnits: units(today.pureGoldG as string) },
    };
  }
  const sell = (by: Browser, tagNos: string[], extra: Record<string, unknown> = {}) =>
    h.call('stockOut', { tagNos, ...SALE, ...extra }, by.token);
  const outboxCount = async (tag: string) =>
    Number(
      (
        await h.pool.query<{ n: string }>(
          `select count(*) as n from outbox_events where shop_id = $1 and topic = 'piece.billed' and entity_id = $2`,
          [h.shop.shopId, tag],
        )
      ).rows[0].n,
    );
  const billedTags = (b: Browser) => b.events.filter((e) => e.name === BILLED).map((e) => e.entityId);
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await browser('Rajesh Verma', 'staff');
    deepak = await browser('Deepak Rao', 'staff');
    sanjay = await browser('Sanjay Seth', 'owner');
    lakshmi = await browser('Lakshmi Devi', 'karigar');
    // TAG-8841 is 41.5900 g pure and TAG-9040 12.6000 g: 54.1900 g together.
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8841', name: 'Antique Kundan Choker', inStockAt: new Date('2026-11-01T05:50:00Z') });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9040', grossUnits: 150_000, stoneUnits: 24_000, inStockAt: new Date('2026-11-01T05:40:00Z') });
    for (const tagNo of ['TAG-9041', 'TAG-9050']) await addStockPiece(h.pool, h.shop, { tagNo });
    for (let i = 1; i <= 4; i += 1) await addStockPiece(h.pool, h.shop, { tagNo: `TAG-60${i}0`, inStockAt: new Date(Date.UTC(2026, 9, 1, 5, i)) });
  });
  afterAll(async () => {
    for (const b of browsers) b.client.stop();
    await h?.close();
  });
  it('S11 AC1, AC2, S13 AC2: Rajesh records the sale with Deepak as seller; Deepak gets both events within 1.5 s, his stock drops by 2 pieces and 54.1900 g, the drawer says who sold it and today rises', async () => {
    const before = await readScreen(deepak);
    expect(before.canSell).toEqual(expect.arrayContaining(['TAG-8841', 'TAG-9040']));
    expect(before.piece).toMatchObject({ status: 'in_stock', soldBy: null, stockOut: null });
    expect(before.today).toEqual({ piecesOut: 0, pureGoldUnits: 0 });
    const res = await sell(rajesh, ['TAG-8841', 'TAG-9040'], { sellerId: deepak.userId });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const answered = Date.now();
    await until(() => billedTags(deepak).includes('TAG-8841') && billedTags(deepak).includes('TAG-9040'), 1_500, 'Deepak receiving both events');
    expect(Date.now() - answered).toBeLessThan(1_500);
    expect(billedTags(deepak).sort()).toEqual(['TAG-8841', 'TAG-9040']);
    const after = await readScreen(deepak);
    expect(after.canSell).not.toContain('TAG-8841');
    expect(after.canSell).not.toContain('TAG-9040');
    expect(before.inStockCount - after.inStockCount).toBe(2);
    expect(before.pureGoldUnits - after.pureGoldUnits).toBe(541_900);
    expect(after.piece).toMatchObject({
      status: 'billed',
      soldBy: 'Deepak Rao',
      stockOut: { id: res.body.id, invoiceNo: SALE.invoiceNo },
    });
    expect(after.today).toEqual({ piecesOut: 2, pureGoldUnits: 541_900 });
    // The recorder takes his answer from the API: no event comes back to him. The owner gets both.
    await until(() => billedTags(sanjay).length === 2, 1_500, 'the owner receiving both events');
    await sleep(150);
    expect(rajesh.events.filter((e) => STOCK_NAMES.includes(e.name))).toEqual([]);
  });
  it('S11 AC3: Deepak is cut off while a third piece is sold; after reconnect the event is replayed once and the piece is gone', async () => {
    deepak.stream.cutOff(600);
    await until(() => deepak.client.status() === 'reconnecting', 1_000, 'Deepak noticing the cut');
    const res = await sell(rajesh, ['TAG-9041']);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await until(() => deepak.client.status() === 'open', 3_000, 'Deepak reconnecting');
    await until(() => billedTags(deepak).includes('TAG-9041'), 3_000, 'the replayed event');
    await sleep(200);
    expect(billedTags(deepak).filter((tag) => tag === 'TAG-9041')).toHaveLength(1);
    expect(billedTags(deepak).sort()).toEqual(['TAG-8841', 'TAG-9040', 'TAG-9041']);
    expect((await readScreen(deepak)).canSell).not.toContain('TAG-9041');
    expect(await outboxCount('TAG-9041')).toBe(1);
  });
  it('S11 AC4: the karigar receives none of the stock events, and cannot read the stock-out reads', async () => {
    await sleep(150);
    expect(sanjay.events.some((e) => STOCK_NAMES.includes(e.name))).toBe(true);
    expect(lakshmi.events.filter((e) => STOCK_NAMES.includes(e.name))).toEqual([]);
    for (const op of ['listStockOuts', 'readStockOutToday']) expect((await h.call(op, {}, lakshmi.token)).status).toBe(403);
  });
  it('S3: two browsers sell the same piece at once; one wins, the other is refused, and one "Piece billed" event is published', async () => {
    const results = await Promise.all([sell(rajesh, ['TAG-9050']), sell(deepak, ['TAG-9050'])]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    const loser = results.find((r) => r.status === 422);
    expect(loser?.body).toMatchObject({ code: 'rule_refused', message: 'TAG-9050 is already taken. It was billed a moment ago.' });
    await until(() => sanjay.events.some((e) => e.entityId === 'TAG-9050'), 1_500, 'the owner receiving the event');
    await sleep(200);
    expect(await outboxCount('TAG-9050')).toBe(1);
    expect(sanjay.events.filter((e) => e.entityId === 'TAG-9050')).toHaveLength(1);
  });
});
