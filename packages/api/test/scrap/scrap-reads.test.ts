/**
 * Scrap request reads (EP-27-S5 server side): listPendingScrapRequests (owner only, oldest first),
 * readScrapRequest (the owner or the requester) and the pending request on readPiece.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { addScrapPiece, seedScrapRequest, startScrapHarness } from './scrap-test-helpers.js';

const HOUR = 60 * 60 * 1000;
const REASON = '108 days unsold. Melt and remake in a lighter style.';
const OWNER_ONLY = 'Only the owner can see the scrap requests waiting for him.';

describeDb('scrap request reads (EP-27-S5)', () => {
  let h: StockOutHarness;
  beforeAll(async () => {
    h = await startScrapHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = (session: string, input: Record<string, unknown> = {}) => h.call('listPendingScrapRequests', input, { session });
  const read = (session: string, requestId: string) => h.call('readScrapRequest', { requestId }, { session });

  it('S5 AC3: with no pending request the queue is an empty page', async () => {
    expect(await list(h.owner)).toEqual({ status: 200, body: { ok: true, items: [], nextCursor: null, pageSize: 50 } });
  });

  it('S5 AC1, AC3: the owner sees the pending requests oldest first, with the card facts; decided ones are not listed', async () => {
    await addScrapPiece(h, 'TAG-7702', 'with_owner');
    await addScrapPiece(h, 'TAG-7701', 'with_owner');
    await addScrapPiece(h, 'TAG-7703', 'with_owner');
    // Written newest first so the order comes from the time, not from insertion.
    await seedScrapRequest(h, { code: 'SR-102', tagNo: 'TAG-7702', requestedById: h.deepak.id, requestedByName: 'Deepak Rao', requestedAt: new Date(SERVER_NOW.getTime() - HOUR), reason: 'Cracked clasp, beyond repair' });
    await seedScrapRequest(h, { code: 'SR-101', tagNo: 'TAG-7701' });
    await seedScrapRequest(h, { code: 'SR-103', tagNo: 'TAG-7703', status: 'declined', decidedById: h.ownerId, decidedByName: 'Sanjay Seth', decidedAt: new Date(SERVER_NOW.getTime() - HOUR) });
    const res = await list(h.owner);
    expect(res.status).toBe(200);
    expect((res.body.items as { requestId: string }[]).map((i) => i.requestId)).toEqual(['SR-101', 'SR-102']);
    expect((res.body.items as unknown[])[0]).toEqual({
      requestId: 'SR-101',
      status: 'pending',
      tagNo: 'TAG-7701',
      pieceName: 'Temple Haram',
      purity: '22K',
      daysInStock: 108,
      grossG: '84.5000',
      stoneG: '6.1000',
      pureGoldG: '78.4000',
      requestedBy: { id: h.userId, name: 'Rajesh Verma' },
      requestedAt: new Date(SERVER_NOW.getTime() - 3 * HOUR).toISOString(),
      reason: REASON,
      decidedBy: null,
      decidedAt: null,
      poolEntryCode: null,
    });
    expect(Object.keys((res.body.items as object[])[0]).filter((k) => /value|price|inr|amount/i.test(k))).toEqual([]);
  });

  it('S5 AC3: pages of one keep the order and end with a null cursor', async () => {
    const first = await list(h.owner, { pageSize: 1 });
    expect((first.body.items as { requestId: string }[]).map((i) => i.requestId)).toEqual(['SR-101']);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await list(h.owner, { pageSize: 1, cursor: first.body.nextCursor });
    expect((second.body.items as { requestId: string }[]).map((i) => i.requestId)).toEqual(['SR-102']);
    expect(second.body.nextCursor).toBeNull();
    const bad = await list(h.owner, { cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
  });

  it('S5 AC5: staff and a karigar are refused the queue', async () => {
    for (const session of [h.session, h.deepak.session, h.karigar.session]) {
      const res = await list(session);
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: 'forbidden', message: OWNER_ONLY });
    }
  });

  it('S5 AC2: the owner reads SR-101 with tag, purity, days, gross, stones, pure gold and the reason', async () => {
    const res = await read(h.owner, 'SR-101');
    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({
      requestId: 'SR-101',
      tagNo: 'TAG-7701',
      purity: '22K',
      daysInStock: 108,
      grossG: '84.5000',
      stoneG: '6.1000',
      pureGoldG: '78.4000',
      reason: REASON,
      requestedBy: { name: 'Rajesh Verma' },
    });
  });

  it('S5 AC4: the requester reads his own request; Deepak, who did not ask, is forbidden, and so is a karigar', async () => {
    expect((await read(h.session, 'SR-101')).status).toBe(200);
    expect((await read(h.deepak.session, 'SR-102')).status).toBe(200);
    for (const session of [h.deepak.session, h.karigar.session]) {
      const res = await read(session, 'SR-101');
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('forbidden');
    }
  });

  it('a decided request reads with its decider, and an unknown request is not_found', async () => {
    const res = await read(h.owner, 'SR-103');
    expect(res.body.request).toMatchObject({ status: 'declined', decidedBy: { id: h.ownerId, name: 'Sanjay Seth' } });
    expect((res.body.request as { decidedAt: string }).decidedAt).toBe(new Date(SERVER_NOW.getTime() - HOUR).toISOString());
    const missing = await read(h.owner, 'SR-999');
    expect(missing.status).toBe(404);
    expect(missing.body.code).toBe('not_found');
  });

  it('S5: readPiece carries the pending request on a parked piece, and null otherwise', async () => {
    const piece = async (tagNo: string) => (await h.call('readPiece', { tagNo }, { session: h.deepak.session })).body.piece as { scrapRequest: unknown; status: string };
    expect(await piece('TAG-7701')).toMatchObject({
      status: 'with_owner',
      scrapRequest: { id: 'SR-101', requestedBy: 'Rajesh Verma', requestedAt: new Date(SERVER_NOW.getTime() - 3 * HOUR).toISOString() },
    });
    // TAG-7703 has only a declined request.
    expect((await piece('TAG-7703')).scrapRequest).toBeNull();
    await addScrapPiece(h, 'TAG-7704');
    expect((await piece('TAG-7704')).scrapRequest).toBeNull();
  });
});
