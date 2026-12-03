/**
 * EP-27-S10 live (server side): a request reaches the staff and owner connections as "Scrap
 * requested", a decline as "Scrap request declined" and the owner's scrap as "Piece scrapped" (G26),
 * and a connected karigar receives nothing; a rolled-back decision publishes neither piece.scrapped
 * nor metal_pool.changed. The browsers are the shared LiveClient on a Node Server-Sent Events
 * stream, as in test/stock/live-stock.test.ts.
 */
import { createLiveClient, LIVE_CATALOGUE, type LiveClient, type LiveEnvelope, type LiveTimers } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type NodeLiveStream, nodeLiveStream } from '../live/node-live-stream.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { sessionCookie, tokenFrom } from '../support/api-harness.js';
import { NET_UNITS, POOL_UNITS } from './scrap-test-helpers.js';
const PASSWORD = 'counter-2026!';
const REQUESTED = LIVE_CATALOGUE['scrap.requested'].name;
const DECLINED = LIVE_CATALOGUE['scrap.declined'].name;
const SCRAPPED = LIVE_CATALOGUE['piece.scrapped'].name;
const POOL_CHANGED = LIVE_CATALOGUE['metal_pool.changed'].name;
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
async function until(check: () => boolean, ms: number, what: string): Promise<void> {
  const t0 = Date.now();
  while (!check()) {
    if (Date.now() - t0 > ms) throw new Error(`${what} did not happen within ${ms} ms`);
    await sleep(5);
  }
}
describeDb('EP-27 live scrap: staff, owner and a karigar connected', () => {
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
    const b: Browser = { name, token, stream, client, events: [] };
    client.onEvent((e) => b.events.push(e));
    client.start();
    browsers.push(b);
    await until(() => client.status() === 'open', 2_000, `${name}'s connection`);
    return b;
  }
  const names = (b: Browser, from: number) => b.events.slice(from).map((e) => `${e.name}:${e.entityId}`);
  const park = async (tag: string, code: string, weights: { gross: number; stone: number } = { gross: 845_000, stone: 61_000 }) => {
    await addStockPiece(h.pool, h.shop, { tagNo: tag, name: 'Temple Haram', purity: '22K', grossUnits: weights.gross, stoneUnits: weights.stone });
    const made = await h.call('requestScrap', { tagNo: tag, reason: '108 days unsold.' }, rajesh.token);
    expect(made, tag).toEqual({ status: 200, body: { ok: true, id: code } });
  };
  const everyone = () => [rajesh, deepak, sanjay];
  const canSell = async (b: Browser) =>
    ((await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, b.token)).body.items as { tagNo: string }[]).map((p) => p.tagNo);
  beforeAll(async () => {
    h = await startLiveHarness();
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: POOL_UNITS, note: 'Opening balance' });
    rajesh = await browser('Rajesh Verma', 'staff');
    deepak = await browser('Deepak Rao', 'staff');
    sanjay = await browser('Sanjay Seth', 'owner');
    lakshmi = await browser('Lakshmi Devi', 'karigar');
  });
  afterAll(async () => {
    for (const b of browsers) b.client.stop();
    await h?.close();
  });
  it('S10 AC1, AC2, AC3, AC5: a request reaches staff and the owner within a second and leaves Can sell; the decline brings it back; the karigar gets nothing', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7701', name: 'Temple Haram', purity: '22K', grossUnits: 845_000, stoneUnits: 61_000 });
    expect(await canSell(deepak)).toContain('TAG-7701');
    const from = new Map(browsers.map((b) => [b, b.events.length]));
    const asked = await h.call('requestScrap', { tagNo: 'TAG-7701', reason: '108 days unsold.' }, rajesh.token);
    expect(asked).toEqual({ status: 200, body: { ok: true, id: 'SR-001' } });
    // AC1: the owner's connection gets "Scrap requested" and the pending list holds the request for the card.
    await until(() => everyone().every((b) => names(b, from.get(b) as number).includes(`${REQUESTED}:TAG-7701`)), 1_000, 'Scrap requested reaching staff and owner');
    const pending = await h.call('listPendingScrapRequests', {}, sanjay.token);
    expect((pending.body.items as { requestId: string; tagNo: string }[]).map((r) => [r.requestId, r.tagNo])).toEqual([['SR-001', 'TAG-7701']]);
    // AC2 request part: Deepak's stock read no longer lists it under Can sell; AC3: Rajesh's drawer read shows the waiting state.
    expect(await canSell(deepak)).not.toContain('TAG-7701');
    expect((await h.call('readPiece', { tagNo: 'TAG-7701' }, rajesh.token)).body.piece).toMatchObject({ status: 'with_owner', scrapRequest: { id: 'SR-001' } });
    const afterRequest = new Map(browsers.map((b) => [b, b.events.length]));
    expect(await h.call('ownerDeclineScrap', { requestId: 'SR-001' }, sanjay.token)).toEqual({ status: 200, body: { ok: true } });
    await until(() => everyone().every((b) => names(b, afterRequest.get(b) as number).includes(`${DECLINED}:TAG-7701`)), 1_000, 'Scrap request declined reaching staff and owner');
    await sleep(150);
    // AC2 decline part and AC3 decline part: it is under Can sell again and the drawer read shows the in-stock state.
    expect(await canSell(deepak)).toContain('TAG-7701');
    expect((await h.call('readPiece', { tagNo: 'TAG-7701' }, rajesh.token)).body.piece).toMatchObject({ status: 'in_stock', scrapRequest: null });
    // Each event arrived once, with nothing else for this piece (no parcel, so no "Parcel released into stock"), and the karigar heard nothing.
    for (const b of everyone()) {
      const got = names(b, from.get(b) as number).filter((n) => n.endsWith(':TAG-7701'));
      expect(got, b.name).toEqual([`${REQUESTED}:TAG-7701`, `${DECLINED}:TAG-7701`]);
    }
    expect(lakshmi.events.slice(from.get(lakshmi) as number)).toEqual([]);
  });
  it('S10 AC2, AC3: the owner scraps TAG-7702; "Piece scrapped" reaches staff and the acting owner, and the pool change with it; the karigar gets nothing', async () => {
    await park('TAG-7702', 'SR-002');
    await until(() => names(rajesh, 0).includes(`${REQUESTED}:TAG-7702`) && names(sanjay, 0).includes(`${REQUESTED}:TAG-7702`), 1_000, 'Scrap requested');
    const fromRajesh = rajesh.events.length;
    const fromSanjay = sanjay.events.length;
    const fromLakshmi = lakshmi.events.length;
    expect(await h.call('ownerScrap', { requestId: 'SR-002' }, sanjay.token)).toEqual({ status: 200, body: { ok: true } });
    await until(
      () => names(rajesh, fromRajesh).includes(`${SCRAPPED}:TAG-7702`) && names(sanjay, fromSanjay).includes(`${SCRAPPED}:TAG-7702`),
      1_000,
      'Piece scrapped reaching staff and owner',
    );
    await until(() => names(rajesh, fromRajesh).some((n) => n.startsWith(POOL_CHANGED)) && names(sanjay, fromSanjay).some((n) => n.startsWith(POOL_CHANGED)), 1_000, 'Metal pool changed');
    await sleep(150);
    expect(lakshmi.events.slice(fromLakshmi)).toEqual([]);
    expect(names(rajesh, fromRajesh).filter((n) => n === `${SCRAPPED}:TAG-7702`)).toHaveLength(1);
    // The scrap sends no decline event. S10 AC3 scrap part: the drawer's read shows the closed state, and the piece stays out of Can sell.
    expect(names(rajesh, fromRajesh).filter((n) => n.startsWith(DECLINED))).toEqual([]);
    expect((await h.call('readPiece', { tagNo: 'TAG-7702' }, rajesh.token)).body.piece).toMatchObject({ status: 'scrapped', scrapRequest: null });
    expect(await canSell(rajesh)).not.toContain('TAG-7702');
    expect((await h.call('readPoolBalance', {}, rajesh.token)).body.balanceG).toBe('890.9800');
    expect(POOL_UNITS + NET_UNITS).toBe(8_909_800);
  });
  it('S10 AC4: a rolled-back decision publishes neither piece.scrapped nor metal_pool.changed', async () => {
    await park('TAG-ZERO', 'SR-003', { gross: 61_000, stone: 61_000 });
    await until(() => names(rajesh, 0).includes(`${REQUESTED}:TAG-ZERO`) && names(sanjay, 0).includes(`${REQUESTED}:TAG-ZERO`), 1_000, 'Scrap requested');
    const rows = (topic: string) => h.pool.query('select 1 from outbox_events where shop_id = $1 and topic = $2', [h.shop.shopId, topic]).then((r) => r.rowCount);
    const outbox = { scrapped: await rows('piece.scrapped'), pool: await rows('metal_pool.changed') };
    const fromRajesh = rajesh.events.length;
    const fromSanjay = sanjay.events.length;
    expect((await h.call('ownerScrap', { requestId: 'SR-003' }, sanjay.token)).body).toEqual({
      code: 'rule_refused',
      message: 'TAG-ZERO has no gold weight to put back in the pool.',
    });
    await sleep(300);
    expect(await rows('piece.scrapped')).toBe(outbox.scrapped);
    expect(await rows('metal_pool.changed')).toBe(outbox.pool);
    const tagRows = await h.pool.query(`select 1 from outbox_events where shop_id = $1 and topic = 'piece.scrapped' and entity_id = 'TAG-ZERO'`, [h.shop.shopId]);
    expect(tagRows.rowCount).toBe(0);
    expect(rajesh.events.slice(fromRajesh)).toEqual([]);
    expect(sanjay.events.slice(fromSanjay)).toEqual([]);
  });
  it('S10 AC4 (request): a refused request publishes nothing', async () => {
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-7703', name: 'Temple Haram', purity: '22K', grossUnits: 845_000, stoneUnits: 61_000 });
    const fromSanjay = sanjay.events.length;
    expect((await h.call('requestScrap', { tagNo: 'TAG-7703', reason: 'no' }, rajesh.token)).body).toMatchObject({ code: 'rule_refused' });
    await sleep(300);
    expect(sanjay.events.slice(fromSanjay)).toEqual([]);
    expect((await h.pool.query(`select 1 from outbox_events where shop_id = $1 and entity_id = 'TAG-7703'`, [h.shop.shopId])).rowCount).toBe(0);
  });
});
