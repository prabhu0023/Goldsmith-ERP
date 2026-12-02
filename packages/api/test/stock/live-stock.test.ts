/**
 * EP-22-S7, S8, S9, S10 live: two staff "browsers" on `stock` see each other's stock changes
 * within about a second, through the real app on port 0. Each browser is the shared LiveClient
 * (the code the web app runs) on a Node Server-Sent Events stream, signed in through the real
 * POST /api/auth/signIn. Its stock screen holds what the web screen reads (List Pieces, Read Stock
 * totals, List Sold-out designs and the open drawer's Read Piece) and reads them again when an
 * event arrives, as the web event map does. Until EP-26 (sale), EP-27 (scrap) and EP-24 (stop and
 * clear) exist, the changes go through the dev route POST /api/dev/stock/transition, which runs
 * Update Piece state. Release is EP-23's; here released pieces are moved from draft by the same route.
 */
import {
  createLiveClient,
  gramsToUnits,
  LIVE_CATALOGUE,
  type LiveClient,
  type LiveEnvelope,
  type LiveTimers,
  type PieceState,
} from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEV_STOCK_PATH } from '../../src/stock/dev-stock-router.js';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { addParcel, type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type NodeLiveStream, nodeLiveStream } from '../live/node-live-stream.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { sessionCookie, tokenFrom } from '../support/api-harness.js';
import { insertScoped } from '../../src/db/shop-context.js';
import { addStockPiece } from './stock-test-helpers.js';
const PASSWORD = 'counter-2026!';
const STOCK_EVENTS = ['piece.billed', 'piece.scrapped', 'problem.raised', 'problem.cleared', 'parcel.released'] as const;
const STOCK_NAMES = STOCK_EVENTS.map((t) => LIVE_CATALOGUE[t].name);
const timers: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (h) => clearInterval(h as NodeJS.Timeout),
};
interface Browser {
  name: string;
  token: string;
  stream: NodeLiveStream;
  client: LiveClient;
  events: LiveEnvelope[];
}
interface Counts {
  canSell: number;
  withQc: number;
  soldOut: number;
  billed: number;
}
interface OpenPiece {
  tagNo: string;
  status: PieceState;
  version: number;
  soldBy: string | null;
  inStockAt: string | null;
}
/** What Rajesh's stock screen shows, read from the server. */
interface StockScreen {
  canSell: string[];
  withQc: string[];
  counts: Counts;
  inStockCount: number;
  pureGoldUnits: number;
  soldOut: string[];
  piece: OpenPiece | null;
}
/** Poll until `check` holds; returns the time it took. */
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
describeDb('EP-22 live stock: two browsers on stock', () => {
  let h: LiveHarness;
  const browsers: Browser[] = [];
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  let lakshmi: Browser;
  /** Rajesh's screen, kept current by his events; `openTag` is the piece open in his drawer. */
  let screen: StockScreen;
  let openTag = 'TAG-8841';
  let reads = 0;
  async function signIn(userId: string): Promise<string> {
    const { rows } = await h.pool.query<{ phone: string }>('select phone from users where id = $1', [userId]);
    const res = await fetch(`${h.base}/api/auth/signIn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ phone: rows[0].phone, password: PASSWORD }),
    });
    expect(res.status).toBe(200);
    const token = tokenFrom(res.headers.get('set-cookie'));
    if (!token) throw new Error('signIn set no session cookie');
    return token;
  }
  async function browser(name: string, role: 'owner' | 'staff' | 'karigar'): Promise<Browser> {
    const user = await h.user(name, role, { password: PASSWORD });
    const token = await signIn(user.id);
    const stream = nodeLiveStream({ base: h.base, cookie: sessionCookie(token) });
    const client = createLiveClient({
      source: stream.source,
      timers,
      ops: { call: async (op, input) => ((await h.call(op, input, token)).status === 200 ? { ok: true } : { ok: false }) },
      checkSession: async () => {
        if (stream.isCut()) throw new Error('network is cut');
        const res = await fetch(`${h.base}/api/auth/readCurrentSession`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie: sessionCookie(token) },
          body: '{}',
        });
        await res.body?.cancel();
        return res.status === 200;
      },
      backoff: { initialMs: 50, factor: 2, maxMs: 400 },
      presenceHeartbeatMs: 100,
    });
    const b: Browser = { name, token, stream, client, events: [] };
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
  /** Every read of the stock screen, as Rajesh's browser sends them. */
  async function readScreen(b: Browser): Promise<StockScreen> {
    const tags = (body: Record<string, unknown>) => (body.items as Array<{ tagNo: string }>).map((p) => p.tagNo);
    const [canSell, withQc, totals, soldOut, piece] = await Promise.all([
      read('listPieces', { filter: 'can_sell', pageSize: 200 }, b),
      read('listPieces', { filter: 'with_qc', pageSize: 200 }, b),
      read('readStockTotals', {}, b),
      read('listSoldOutDesigns', { pageSize: 200 }, b),
      read('readPiece', { tagNo: openTag }, b),
    ]);
    return {
      canSell: tags(canSell),
      withQc: tags(withQc),
      counts: canSell.counts as Counts,
      inStockCount: totals.inStockCount as number,
      pureGoldUnits: units(totals.pureGoldG as string),
      soldOut: (soldOut.items as Array<{ designId: string }>).map((d) => d.designId),
      piece: piece.piece as OpenPiece,
    };
  }
  /** Reads the screen again; a later read never loses to an earlier one that answers after it. */
  async function refresh() {
    const mine = ++reads;
    const next = await readScreen(rajesh);
    if (mine === reads) screen = next;
  }
  const devTransition = async (by: Browser | null, tagNo: string, to: PieceState, reason?: string) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (by) headers.cookie = sessionCookie(by.token);
    const res = await fetch(`${h.base}${DEV_STOCK_PATH}`, { method: 'POST', headers, body: JSON.stringify({ tagNo, to, reason }) });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const move = async (by: Browser, tagNo: string, to: PieceState, reason?: string) => {
    const res = await devTransition(by, tagNo, to, reason);
    expect(res, `${tagNo} -> ${to}`).toMatchObject({ status: 200, body: { ok: true } });
  };
  /** Events Rajesh received after `from` for `entityId`, by name. */
  const namesFor = (b: Browser, from: number, entityId: string) =>
    b.events
      .slice(from)
      .filter((e) => e.entityId === entityId)
      .map((e) => e.name);
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await browser('Rajesh Verma', 'staff');
    deepak = await browser('Deepak Rao', 'staff');
    sanjay = await browser('Sanjay Seth', 'owner');
    lakshmi = await browser('Lakshmi Devi', 'karigar');
    const category = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Pendant' });
    const style = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-001', name: 'Antique' });
    const design = async (code: string, name: string) =>
      (await insertScoped<{ id: string }>(h.pool, h.shop, 'designs', { code, name, category_id: category, style_id: style })).id;
    const peacock = await design('DS-001', 'Peacock Ruby Pendant');
    const jhumka = await design('DS-002', 'Antique Jhumka');
    // Can sell 42: TAG-8841 (41.5900 g pure), TAG-8802 (57.4900 g), TAG-8803, TAG-7950 (the last of
    // DS-002) and 38 more, entering stock a minute apart so "newest first" is fixed.
    const at = (i: number) => new Date(Date.UTC(2026, 9, 1, 5, i));
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8841', name: 'Antique Kundan Choker', inStockAt: at(50) });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8802', name: 'Floral Polki Bangles', grossUnits: 640_000, stoneUnits: 65_100, inStockAt: at(49) });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8803', inStockAt: at(48) });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7950', designId: jhumka, inStockAt: at(47) });
    for (let i = 1; i <= 38; i += 1) await addStockPiece(h.pool, h.shop, { tagNo: `TAG-60${String(i).padStart(2, '0')}`, inStockAt: at(i) });
    // With QC 5: a parcel of two drafts (one of DS-001) waiting for release, and three more.
    const parcel = await addParcel(h.pool, h.shop, 'BATCH-2026-050', await addKarigar(h.pool, h.shop, 'KG-04'));
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9001', status: 'draft', parcelId: parcel, designId: peacock });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9002', status: 'draft', parcelId: parcel });
    for (const tagNo of ['TAG-9101', 'TAG-9102']) await addStockPiece(h.pool, h.shop, { tagNo, status: 'with_owner' });
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-9103', status: 'draft' });
    // Billed 23: TAG-7914 (the only piece of DS-001, so DS-001 is sold out) and 22 more.
    const sold = { status: 'billed' as const, inStockAt: at(0), soldAt: new Date('2026-10-01T08:00:00Z') };
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7914', designId: peacock, ...sold });
    for (let i = 1; i <= 22; i += 1) await addStockPiece(h.pool, h.shop, { tagNo: `TAG-50${String(i).padStart(2, '0')}`, ...sold });
    screen = await readScreen(rajesh);
    rajesh.client.onEvent(() => void refresh());
  });
  afterAll(async () => {
    for (const b of browsers) b.client.stop();
    await h?.close();
  });
  it('the screen opens on the server counts: Can sell 42, With QC 5, Sold out 1, Billed 23', () => {
    expect(screen.counts).toEqual({ canSell: 42, withQc: 5, soldOut: 1, billed: 23 });
    expect(screen.canSell.slice(0, 2)).toEqual(['TAG-8841', 'TAG-8802']);
    expect(screen.inStockCount).toBe(42);
    expect(screen.soldOut).toEqual(['DS-001']);
    expect(screen.piece).toMatchObject({ tagNo: 'TAG-8841', status: 'in_stock', soldBy: null });
  });
  it('S7 AC1, AC2, S10 AC2, EP-07-S11 AC4: Deepak bills TAG-8841; within 1 s it leaves Rajesh\'s Can sell, the counts and the gold move, and the drawer says who sold it', async () => {
    const before = screen;
    const from = rajesh.events.length;
    const t0 = Date.now();
    await move(deepak, 'TAG-8841', 'billed');
    await until(() => !screen.canSell.includes('TAG-8841') && screen.piece?.status === 'billed', 1_000, 'TAG-8841 leaving Rajesh\'s Can sell');
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(namesFor(rajesh, from, 'TAG-8841')).toContain('Piece billed by one staff member');
    expect(screen.counts).toMatchObject({ canSell: 41, billed: 24 });
    expect(screen.inStockCount).toBe(41);
    expect(before.pureGoldUnits - screen.pureGoldUnits).toBe(415_900);
    expect(screen.piece).toMatchObject({ status: 'billed', soldBy: 'Deepak Rao' });
    // The seller's own screen takes its answer from the API, not the event; the owner gets it.
    await until(() => sanjay.events.some((e) => e.entityId === 'TAG-8841'), 1_000, 'the owner receiving the event');
    await sleep(100);
    expect(deepak.events.filter((e) => e.entityId === 'TAG-8841')).toEqual([]);
  });
  it('S6: a second sale of TAG-8841 through the route is refused as already taken, and nothing is emitted', async () => {
    const from = rajesh.events.length;
    const res = await devTransition(rajesh, 'TAG-8841', 'billed');
    expect(res.status).toBe(422);
    expect(res.body).toMatchObject({ code: 'rule_refused', message: 'TAG-8841 is already taken. It was billed a moment ago.' });
    await sleep(150);
    expect(rajesh.events.slice(from)).toEqual([]);
  });
  it('S7 AC3: the owner scraps TAG-8802; "Piece scrapped" takes it off Can sell and the gold on the floor drops by 57.4900 g', async () => {
    const before = screen;
    const from = rajesh.events.length;
    await move(sanjay, 'TAG-8802', 'scrapped', 'Damaged clasp');
    await until(() => !screen.canSell.includes('TAG-8802'), 1_000, 'TAG-8802 leaving Can sell');
    expect(namesFor(rajesh, from, 'TAG-8802')).toEqual(['Piece scrapped']);
    expect(before.pureGoldUnits - screen.pureGoldUnits).toBe(574_900);
    expect(screen.inStockCount).toBe(before.inStockCount - 1);
  });
  it('S8 AC3, AC4: a problem raised on TAG-8803 moves it to With QC; cleared, it is back under Can sell with its old in-stock time', async () => {
    openTag = 'TAG-8803';
    await refresh();
    const inStockAt = screen.piece?.inStockAt;
    const before = screen.counts;
    let from = rajesh.events.length;
    await move(sanjay, 'TAG-8803', 'stopped', 'Stone loose');
    await until(() => screen.withQc.includes('TAG-8803') && screen.piece?.status === 'stopped', 1_000, 'TAG-8803 moving to With QC');
    expect(namesFor(rajesh, from, 'TAG-8803')).toEqual(['Problem raised on a job or piece']);
    expect(screen.canSell).not.toContain('TAG-8803');
    expect(screen.counts).toMatchObject({ canSell: before.canSell - 1, withQc: before.withQc + 1 });
    from = rajesh.events.length;
    await move(sanjay, 'TAG-8803', 'in_stock');
    await until(() => screen.canSell.includes('TAG-8803'), 1_000, 'TAG-8803 back under Can sell');
    expect(namesFor(rajesh, from, 'TAG-8803')).toEqual(['Problem cleared']);
    expect(screen.piece).toMatchObject({ status: 'in_stock', inStockAt });
    expect(screen.counts).toEqual(before);
  });
  it('S9 AC2: the 2-piece parcel BATCH-2026-050 is released; "Parcel released into stock" adds both and DS-001 leaves Sold out', async () => {
    const before = screen.counts;
    const from = rajesh.events.length;
    await move(sanjay, 'TAG-9001', 'in_stock');
    await move(sanjay, 'TAG-9002', 'in_stock');
    await until(() => screen.canSell.includes('TAG-9001') && screen.canSell.includes('TAG-9002') && !screen.soldOut.includes('DS-001'), 1_000, 'the parcel arriving in Can sell');
    // The first event's refetch can already show both pieces; wait for the second event too.
    await until(() => namesFor(rajesh, from, 'BATCH-2026-050').length >= 2, 1_000, 'both release events reaching Rajesh');
    expect(namesFor(rajesh, from, 'BATCH-2026-050')).toEqual(['Parcel released into stock', 'Parcel released into stock']);
    expect(screen.counts).toMatchObject({ canSell: before.canSell + 2, withQc: before.withQc - 2, soldOut: before.soldOut - 1 });
  });
  it('S9 AC4: the last in-stock piece of DS-002 is billed; the design appears under Sold out without a reload', async () => {
    const before = screen.counts.soldOut;
    await move(deepak, 'TAG-7950', 'billed');
    await until(() => screen.soldOut.includes('DS-002'), 1_000, 'DS-002 appearing under Sold out');
    expect(screen.counts.soldOut).toBe(before + 1);
  });
  it('S7 AC4: Rajesh is cut off while two pieces are billed; after reconnect both events arrive and both pieces are gone', async () => {
    const from = rajesh.events.length;
    rajesh.stream.cutOff(600);
    await until(() => rajesh.client.status() === 'reconnecting', 1_000, 'Rajesh noticing the cut');
    await move(deepak, 'TAG-6001', 'billed');
    await move(deepak, 'TAG-6002', 'billed');
    await until(() => rajesh.client.status() === 'open', 3_000, 'Rajesh reconnecting');
    await until(() => !screen.canSell.includes('TAG-6001') && !screen.canSell.includes('TAG-6002'), 3_000, 'both pieces leaving after catch-up');
    const caught = rajesh.events.slice(from).filter((e) => e.name === 'Piece billed by one staff member').map((e) => e.entityId);
    expect(caught).toEqual(['TAG-6001', 'TAG-6002']);
  });
  it('S7 rule: the karigar receives none of the stock events', async () => {
    await sleep(150);
    expect(sanjay.events.some((e) => STOCK_NAMES.includes(e.name))).toBe(true);
    expect(lakshmi.events.filter((e) => STOCK_NAMES.includes(e.name))).toEqual([]);
  });
  it('the dev route: a karigar is refused 403, no session 401, a bad state 400, an unknown tag 404', async () => {
    expect((await devTransition(lakshmi, 'TAG-6003', 'billed')).status).toBe(403);
    expect((await devTransition(null, 'TAG-6003', 'billed')).status).toBe(401);
    const bad = await devTransition(rajesh, 'TAG-6003', 'sold' as PieceState);
    expect([bad.status, bad.body.code]).toEqual([400, 'validation']);
    const unknown = await devTransition(rajesh, 'TAG-0000', 'billed');
    expect([unknown.status, unknown.body.code]).toEqual([404, 'not_found']);
  });
});
describe('EP-22 dev stock route in production', () => {
  describeDb('APP_ENV=production', () => {
    let h: LiveHarness;
    beforeAll(async () => {
      h = await startLiveHarness({ appEnv: 'production' });
    });
    afterAll(async () => {
      await h?.close();
    });
    it('answers not_found: the route does not exist in production', async () => {
      const rajesh = await h.user('Rajesh Verma');
      const res = await fetch(`${h.base}${DEV_STOCK_PATH}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: sessionCookie(rajesh.token) },
        body: JSON.stringify({ tagNo: 'TAG-8841', to: 'billed' }),
      });
      const body = (await res.json()) as Record<string, unknown>;
      expect([res.status, body.code]).toEqual([404, 'not_found']);
    });
  });
});
