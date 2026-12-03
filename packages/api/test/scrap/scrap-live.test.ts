/**
 * EP-27-S10 live (server side): the owner's scrap reaches the staff and owner connections as
 * "Piece scrapped" and a connected karigar receives nothing; a rolled-back decision publishes
 * neither piece.scrapped nor metal_pool.changed. Two browsers are the shared LiveClient on a Node
 * Server-Sent Events stream, as in test/stock/live-stock.test.ts. A request and a decline push no
 * event of their own (open question Q1: not built).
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
  beforeAll(async () => {
    h = await startLiveHarness();
    await addLedgerEntry(h.pool, h.shop, { kind: 'opening', deltaUnits: POOL_UNITS, note: 'Opening balance' });
    rajesh = await browser('Rajesh Verma', 'staff');
    sanjay = await browser('Sanjay Seth', 'owner');
    lakshmi = await browser('Lakshmi Devi', 'karigar');
  });
  afterAll(async () => {
    for (const b of browsers) b.client.stop();
    await h?.close();
  });
  it('S10 AC2: the owner scraps TAG-7701; "Piece scrapped" reaches staff and the acting owner, and the pool change with it; the karigar gets nothing', async () => {
    await park('TAG-7701', 'SR-001');
    // The request is not announced (open question Q1).
    await sleep(150);
    expect(rajesh.events.filter((e) => e.entityId === 'TAG-7701')).toEqual([]);
    const fromRajesh = rajesh.events.length;
    const fromSanjay = sanjay.events.length;
    const fromLakshmi = lakshmi.events.length;
    expect(await h.call('ownerScrap', { requestId: 'SR-001' }, sanjay.token)).toEqual({ status: 200, body: { ok: true } });
    await until(
      () => names(rajesh, fromRajesh).includes(`${SCRAPPED}:TAG-7701`) && names(sanjay, fromSanjay).includes(`${SCRAPPED}:TAG-7701`),
      1_000,
      'Piece scrapped reaching staff and owner',
    );
    await until(() => names(rajesh, fromRajesh).some((n) => n.startsWith(POOL_CHANGED)) && names(sanjay, fromSanjay).some((n) => n.startsWith(POOL_CHANGED)), 1_000, 'Metal pool changed');
    await sleep(150);
    expect(lakshmi.events.slice(fromLakshmi)).toEqual([]);
    expect(names(rajesh, fromRajesh).filter((n) => n === `${SCRAPPED}:TAG-7701`)).toHaveLength(1);
    // S10 AC3 scrap part: the drawer's read shows the closed state, and the piece left Can sell.
    expect((await h.call('readPiece', { tagNo: 'TAG-7701' }, rajesh.token)).body.piece).toMatchObject({ status: 'scrapped', scrapRequest: null });
    const sellable = await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, rajesh.token);
    expect((sellable.body.items as { tagNo: string }[]).map((p) => p.tagNo)).not.toContain('TAG-7701');
    expect((await h.call('readPoolBalance', {}, rajesh.token)).body.balanceG).toBe('890.9800');
    expect(POOL_UNITS + NET_UNITS).toBe(8_909_800);
  });
  it('S10 AC4: a rolled-back decision publishes neither piece.scrapped nor metal_pool.changed', async () => {
    await park('TAG-ZERO', 'SR-002', { gross: 61_000, stone: 61_000 });
    const rows = (topic: string) => h.pool.query('select 1 from outbox_events where shop_id = $1 and topic = $2', [h.shop.shopId, topic]).then((r) => r.rowCount);
    const outbox = { scrapped: await rows('piece.scrapped'), pool: await rows('metal_pool.changed') };
    const fromRajesh = rajesh.events.length;
    const fromSanjay = sanjay.events.length;
    expect((await h.call('ownerScrap', { requestId: 'SR-002' }, sanjay.token)).body).toEqual({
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
  it('a decline announces nothing of its own for a piece with no parcel (open question Q1)', async () => {
    await park('TAG-7703', 'SR-003');
    await sleep(150);
    const fromRajesh = rajesh.events.length;
    expect((await h.call('ownerDeclineScrap', { requestId: 'SR-003' }, sanjay.token)).status).toBe(200);
    await sleep(300);
    expect(rajesh.events.slice(fromRajesh)).toEqual([]);
  });
});
