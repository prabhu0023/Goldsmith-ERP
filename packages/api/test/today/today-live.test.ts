/**
 * EP-31-S11 live: Rajesh Verma's Today screen follows what Deepak Rao and the owner do, through
 * the real app on port 0. Each browser is the shared LiveClient (the code the web app runs) on a
 * Node Server-Sent Events stream, signed in through the real POST /api/auth/signIn. Rajesh's
 * screen holds what the web screen reads (Read Today cards and Read Showcase figures), reads them
 * again on every event, on a reconnect and on "refetch all" (the web event map and
 * useRefetchWhenBack), and follows `parcel:<code>` for each parcel card once the follow is on
 * (`parcelsToFollow` in the web app): "Tag saved" and "Parcel stopped" reach staff on that
 * channel only (FU-EP31-03). A sale goes through the dev stock route, which runs Update Piece
 * state; a parcel's release is EP-23's, so its state is set by SQL and its event recorded here.
 */
import { entityChannel, gramsToUnits, type LiveEnvelope, type OperationResult } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DEV_STOCK_PATH } from '../../src/stock/dev-stock-router.js';
import { addKarigar, describeDb } from '../db/db-test-helpers.js';
import { type LiveHarness, addParcel, sleep, startLiveHarness } from '../live/live-test-helpers.js';
import { type Browser, ITEM_8, openBrowser, PARCEL, seedDraftPieces, seedWeighedParcel, until } from '../parcels/live-parcel-helpers.js';
import { KINDS as K, SEVEN_TAGGED } from '../parcels/parcel-test-helpers.js';
import { SERVER_NOW, sessionCookie } from '../support/api-harness.js';
import { addStockPiece } from '../stock/stock-test-helpers.js';
import { HOUR } from './today-test-helpers.js';
type Card = OperationResult<'readTodayCards'>['cards'][number];
type Figures = OperationResult<'readShowcaseFigures'>;
const SECOND_PARCEL = 'BATCH-2026-045';
const LEAD = 'LD-2026-201';
const units = (g: string): number => {
  const parsed = gramsToUnits(g);
  if (!parsed.ok) throw new Error(`not grams: ${g}`);
  return parsed.units;
};
describeDb('EP-31-S11 Rajesh\'s Today screen follows the shop live', () => {
  let h: LiveHarness;
  let rajesh: Browser;
  let deepak: Browser;
  let sanjay: Browser;
  /** What Rajesh's Today shows: the cards in the server's order and the figures. */
  let screen: { cards: Card[]; figures: Figures };
  let reads = 0;
  let following = false;
  const followed = new Set<string>();
  /** Every started read; afterAll waits for them so none is left running against a closed pool. */
  const started = new Set<Promise<void>>();
  const read = async <T,>(op: string, b: Browser): Promise<T> => {
    const res = await h.call(op, {}, b.token);
    expect(res.status, `${op} ${JSON.stringify(res.body)}`).toBe(200);
    return res.body as T;
  };
  /** The web screen's follow: each parcel card's channel, at most 50. */
  function follow(cards: Card[]) {
    for (const card of cards) {
      const code = card.kind.startsWith('parcel_') ? card.action?.params.parcelId : undefined;
      if (!code || followed.has(code) || followed.size >= 50) continue;
      followed.add(code);
      rajesh.client.subscribe(entityChannel('parcel', code));
    }
  }
  /** Reads both again; a later read never loses to an earlier one that answers after it. */
  function refresh(): Promise<void> {
    const run = (async () => {
      const mine = ++reads;
      const [cards, figures] = await Promise.all([read<{ cards: Card[] }>('readTodayCards', rajesh), read<Figures>('readShowcaseFigures', rajesh)]);
      if (mine !== reads) return;
      screen = { cards: cards.cards, figures };
      if (following) follow(cards.cards);
    })();
    started.add(run);
    void run.finally(() => started.delete(run));
    return run;
  }
  const devTransition = async (by: Browser, tagNo: string, to: string) => {
    const res = await fetch(`${h.base}${DEV_STOCK_PATH}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sessionCookie(by.token) },
      body: JSON.stringify({ tagNo, to }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const received = (b: Browser, name: string, entityId: string) => (): LiveEnvelope | undefined =>
    b.events.find((e) => e.name === name && e.entityId === entityId);
  const card = (key: string): Card | undefined => screen.cards.find((c) => c.key === key);
  const onParcelChannel = (code: string) => () =>
    h.live.connections().some((c) => c.id === rajesh.client.connectionId() && c.channels.includes(entityChannel('parcel', code)));
  beforeAll(async () => {
    h = await startLiveHarness();
    rajesh = await openBrowser(h, 'Rajesh Verma');
    deepak = await openBrowser(h, 'Deepak Rao');
    sanjay = await openBrowser(h, 'Sanjay Seth', 'owner');
    // Stock: TAG-8841 (41.5900 g pure) and 3 more pieces in the showcase.
    await addStockPiece(h.pool, h.shop, { tagNo: 'TAG-8841', name: 'Antique Kundan Choker' });
    for (const tagNo of ['TAG-8802', 'TAG-8803', 'TAG-8804']) await addStockPiece(h.pool, h.shop, { tagNo });
    // BATCH-2026-044: 7 of 12 tagged (5 still untagged). The seven weigh 9.0000 g (1.1000 g stones)
    // so the tags these tests save keep the parcel open (as in live-tagging.test.ts).
    const parcelId = await seedWeighedParcel(h, rajesh.token);
    await seedDraftPieces(h, parcelId, SEVEN_TAGGED);
    await h.pool.query('update pieces set gross_units = 90000, stone_units = 11000 where parcel_id = $1', [parcelId]);
    // A lead 7 hours old with an 8 h limit: close to it.
    await h.pool.query('update settings set lead_sla_hours = 8 where shop_id = $1', [h.shop.shopId]);
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name)
       values ($1, $2, 'Bridal necklace enquiry', 'whatsapp', 'opened', $3, 'Ramesh Sharma')`,
      [h.shop.shopId, LEAD, new Date(SERVER_NOW.getTime() - 7 * HOUR)],
    );
    rajesh.client.onEvent(() => void refresh());
    rajesh.client.onRefetchAll(() => void refresh());
    // useRefetchWhenBack: the stream is open again after a cut.
    let dropped = false;
    rajesh.client.onStatus((status) => {
      if (status === 'reconnecting') dropped = true;
      else if (status === 'open' && dropped) {
        dropped = false;
        void refresh();
      }
    });
    await refresh();
  });
  afterAll(async () => {
    for (const b of [rajesh, deepak, sanjay]) b?.client.stop();
    await Promise.allSettled([...started]);
    await h?.close();
  });
  it('the screen opens on the server: the lead card first (leads first), then BATCH-2026-044 with 5 pieces untagged, and the figures', () => {
    expect(screen.cards.map((c) => [c.key, c.kind])).toEqual([
      [LEAD, 'lead_sla'],
      [PARCEL, 'parcel_untagged'],
    ]);
    expect(card(LEAD)?.title).toBe("Ramesh Sharma's lead is close to the 8 h limit");
    expect(card(PARCEL)?.title).toBe('5 pieces still untagged in BATCH-2026-044');
    expect(screen.figures).toMatchObject({ sellableCount: 4, heldBackCount: 7, piecesOutTodayCount: 0, goldOutTodayG: '0.0000' });
  });
  it('S11 AC1: Deepak bills TAG-8841; within 1 s "Piece billed" reaches Rajesh and the floor gold falls by 41.5900 g, sellable by 1, out today and gold out rise', async () => {
    const before = screen.figures;
    const from = rajesh.events.length;
    const t0 = Date.now();
    expect((await devTransition(deepak, 'TAG-8841', 'billed')).status).toBe(200);
    await until(() => screen.figures.piecesOutTodayCount === 1, 1_000, 'the figures moving on Rajesh\'s Today');
    expect(Date.now() - t0).toBeLessThan(1_000);
    expect(rajesh.events.slice(from).map((e) => e.name)).toContain('Piece billed by one staff member');
    expect(units(before.pureGoldOnFloorG) - units(screen.figures.pureGoldOnFloorG)).toBe(415_900);
    expect(screen.figures).toMatchObject({ sellableCount: before.sellableCount - 1, piecesOutTodayCount: 1, goldOutTodayG: '41.5900' });
    expect(units(screen.figures.goldOutTodayG)).toBe(415_900);
  });
  it('S11 AC2: a karigar hands over BATCH-2026-045; "Parcel handed over" reaches Rajesh and a "has not been weighed" card appears', async () => {
    await addParcel(h.pool, h.shop, SECOND_PARCEL, await addKarigar(h.pool, h.shop, 'KG-05'));
    expect(await h.devEmit({ event: 'parcel.handed_over', entityId: SECOND_PARCEL }, sanjay.token)).toEqual({ status: 200, body: { ok: true } });
    await until(() => card(SECOND_PARCEL) !== undefined, 1_000, 'the not-weighed card');
    expect(received(rajesh, 'Parcel handed over by karigar', SECOND_PARCEL)()).toBeDefined();
    expect(card(SECOND_PARCEL)).toMatchObject({ kind: 'parcel_unweighed', title: expect.stringContaining('BATCH-2026-045 from ') });
    expect(card(SECOND_PARCEL)?.title).toContain('has not been weighed');
  });
  it('S11 AC3: Rajesh is not on parcel:BATCH-2026-044 yet, so Deepak\'s saved tag does not reach him; once he follows the card\'s channel the next one does, and the card counts one fewer untagged', async () => {
    expect(await h.call('saveTag', ITEM_8, deepak.token)).toEqual({ status: 200, body: { ok: true, id: 'TAG-9108' } });
    await sleep(300);
    expect(received(rajesh, 'Tag saved on a shared parcel', 'TAG-9108')()).toBeUndefined();
    expect(card(PARCEL)?.title).toBe('5 pieces still untagged in BATCH-2026-044');
    // The follow is on: the screen subscribes to each parcel card's channel.
    following = true;
    await refresh();
    await until(onParcelChannel(PARCEL), 2_000, 'Rajesh on the parcel channel');
    await until(onParcelChannel(SECOND_PARCEL), 2_000, 'Rajesh on the second parcel channel');
    expect(card(PARCEL)?.title).toBe('4 pieces still untagged in BATCH-2026-044');
    const kada = { ...ITEM_8, kindId: K.kada.code, name: 'Polki Kada', tagNo: 'TAG-9131' };
    const t0 = Date.now();
    expect((await h.call('saveTag', kada, deepak.token)).status).toBe(200);
    await until(() => received(rajesh, 'Tag saved on a shared parcel', 'TAG-9131')() !== undefined, 1_000, 'Rajesh receiving the tag');
    await until(() => card(PARCEL)?.title === '3 pieces still untagged in BATCH-2026-044', 1_000, 'the card counting one fewer');
    expect(Date.now() - t0).toBeLessThan(1_000);
  });
  it('S11 AC4: the lead passes its limit and "Lead arrived / passed its SLA" turns its card to "past the 8 h limit", still first', async () => {
    await h.pool.query('update leads set arrived_at = $2 where shop_id = $1 and code = $3', [h.shop.shopId, new Date(SERVER_NOW.getTime() - 9 * HOUR), LEAD]);
    expect(await h.devEmit({ event: 'lead.alert', entityId: LEAD }, sanjay.token)).toEqual({ status: 200, body: { ok: true } });
    await until(() => card(LEAD)?.title === "Ramesh Sharma's lead is past the 8 h limit", 1_000, 'the late lead card');
    expect(received(rajesh, 'Lead arrived / passed its SLA', LEAD)()).toBeDefined();
    expect(card(LEAD)).toMatchObject({ kind: 'lead_sla', tone: 'stop' });
    expect(screen.cards[0].key).toBe(LEAD);
  });
  it('S11 AC4: Deepak raises a problem on BATCH-2026-045; "Parcel stopped" reaches Rajesh on the followed channel and the card reads "is stopped"', async () => {
    const res = await h.call('raiseProblem', { targetKind: 'parcel', targetId: SECOND_PARCEL, text: 'Two kemp stones are loose.' }, deepak.token);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    await until(() => received(rajesh, 'Parcel stopped (mismatch or raised problem)', SECOND_PARCEL)() !== undefined, 1_000, 'Rajesh receiving the stop');
    await until(() => card(SECOND_PARCEL)?.kind === 'parcel_problem', 1_000, 'the stopped-parcel card');
    expect(card(SECOND_PARCEL)?.title).toContain('BATCH-2026-045 from ');
    expect(card(SECOND_PARCEL)?.title).toContain('is stopped');
    // A stopped parcel ranks below the lead and above the untagged parcel.
    expect(screen.cards.map((c) => c.key)).toEqual([LEAD, SECOND_PARCEL, PARCEL]);
  });
  it('S11 AC5: Rajesh is cut off for a moment while BATCH-2026-044 is released; when the stream is back the cards are read again and its card is gone', async () => {
    rajesh.stream.cutOff(600);
    await until(() => rajesh.client.status() === 'reconnecting', 1_000, 'Rajesh noticing the cut');
    expect(card(PARCEL)).toBeDefined();
    await h.pool.query(`update parcels set status = 'released' where shop_id = $1 and code = $2`, [h.shop.shopId, PARCEL]);
    await h.emit('parcel.released', { entityId: PARCEL, entityVersion: 2 });
    await until(() => rajesh.client.status() === 'open', 3_000, 'Rajesh reconnecting');
    await until(() => card(PARCEL) === undefined, 3_000, 'the released parcel\'s card going');
    expect(screen.cards.map((c) => c.key)).toEqual([LEAD, SECOND_PARCEL]);
  });
});
