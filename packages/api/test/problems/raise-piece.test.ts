/**
 * EP-24-S4 and S7: staff raise a problem on a piece through raiseProblem. EP-22's updatePieceState
 * moves the piece to stopped and keeps the state it had, so it leaves Can sell and a sale is
 * refused; a second problem keeps that state. A draft piece of an open parcel stops too and holds
 * the parcel's release. A billed or scrapped piece cannot be stopped.
 */
import { PIECE_MESSAGES, PROBLEM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { checkAll, PARCEL, pieceStatuses, storedParcel, twelveTagged } from '../match-gate/match-gate-helpers.js';
import { addStaff, newParcelShop, type ParcelShop, refused } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import {
  HALLMARK,
  movePiece,
  openCount,
  type Person,
  pieceState,
  problemRow,
  problemsOf,
  raise,
  stockPiece,
  validationRefusal,
} from './problem-test-helpers.js';
const STOPPED = refused(PIECE_MESSAGES.stopped);
const CLOSED = refused(PROBLEM_MESSAGES.closedPiece);
describeDb('EP-24-S4, S7 raise a problem on a piece', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const rajesh = (s: ParcelShop): Person => ({ id: s.staffId, name: 'Rajesh Verma', role: 'staff' });
  const canSell = async (session: string) => {
    const res = await h.call('listPieces', { filter: 'can_sell', pageSize: 200 }, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return (res.body.items as Array<{ tagNo: string }>).map((p) => p.tagNo);
  };
  it('S4 AC1, AC2: Deepak stops TAG-8802 (in stock); it is stopped from in_stock, leaves Can sell, and a sale is refused', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const deepak = await addStaff(h, s);
    expect(await canSell(deepak.session)).toContain('TAG-8802');
    const res = await h.call('raiseProblem', { targetKind: 'piece', targetId: 'TAG-8802', text: HALLMARK }, { session: deepak.session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(await problemRow(h, s.shop, res.body.id as string)).toMatchObject({
      target_kind: 'piece',
      tag_no: 'TAG-8802',
      parcel_code: null,
      job_code: null,
      text: HALLMARK,
      raised_by: deepak.id,
      raised_by_name: 'Deepak Rao',
      raised_by_role: 'staff',
      raised_at: SERVER_NOW,
      status: 'open',
    });
    expect(await pieceState(h, s.shop, 'TAG-8802')).toMatchObject({ status: 'stopped', prev_status: 'in_stock' });
    expect(await canSell(deepak.session)).not.toContain('TAG-8802');
    const before = await pieceState(h, s.shop, 'TAG-8802');
    expect(await movePiece(h.pool, s.shop, rajesh(s), 'TAG-8802', 'billed')).toEqual(refused('This piece is stopped. Only the owner can start it again.'));
    expect(await pieceState(h, s.shop, 'TAG-8802')).toEqual(before);
  });
  it('S4 AC3: a second problem on the stopped TAG-8802 is stored and prevStatus stays in_stock', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    expect((await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).status).toBe(200);
    const once = await pieceState(h, s.shop, 'TAG-8802');
    const second = await raise(h, s.owner, 'piece', 'TAG-8802', 'Clasp is loose as well');
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(await openCount(h, s.shop, 'piece', 'TAG-8802')).toBe(2);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toEqual({ ...once, status: 'stopped', prev_status: 'in_stock' });
  });
  it('S4 AC4: a draft piece of an open parcel stops with prevStatus draft, and the parcel release is refused with the piece sentence', async () => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    await checkAll(h, s, parcelId);
    expect((await raise(h, s.staff, 'piece', 'TAG-9105', HALLMARK)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-9105')).toMatchObject({ status: 'stopped', prev_status: 'draft' });
    const parcel = await storedParcel(h, s);
    expect(parcel.status).toBe('open');
    expect(await h.call('releaseParcel', { parcelId: PARCEL, version: parcel.version }, { session: s.staff })).toEqual(STOPPED);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'open', version: parcel.version });
    const statuses = await pieceStatuses(h, s, parcelId);
    expect(statuses.filter((st) => st === 'draft')).toHaveLength(11);
  });
  it('S4 AC5: "Su" is refused with "Say what is wrong." and the piece is unchanged', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const before = await pieceState(h, s.shop, 'TAG-8802');
    expect(await raise(h, s.staff, 'piece', 'TAG-8802', 'Su')).toEqual(validationRefusal);
    expect(await pieceState(h, s.shop, 'TAG-8802')).toEqual(before);
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it('S4 rule: a piece with the owner (a parcel stopped on a mismatch) stops with prevStatus with_owner; an unknown tag answers not_found', async () => {
    const s = await newParcelShop(h);
    await twelveTagged(h, s, -1380);
    expect((await pieceState(h, s.shop, 'TAG-9105')).status).toBe('with_owner');
    expect((await raise(h, s.staff, 'piece', 'TAG-9105', HALLMARK)).status).toBe(200);
    expect(await pieceState(h, s.shop, 'TAG-9105')).toMatchObject({ status: 'stopped', prev_status: 'with_owner' });
    expect(await raise(h, s.staff, 'piece', 'TAG-0000', HALLMARK)).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Piece TAG-0000 was not found.' },
    });
  });
  it('S7 AC1: billed TAG-7914 is refused for Rajesh and for Sanjay with "A closed piece cannot be stopped."; no problem is stored', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-7914');
    expect((await movePiece(h.pool, s.shop, rajesh(s), 'TAG-7914', 'billed')).status).toBe(200);
    const before = await pieceState(h, s.shop, 'TAG-7914');
    for (const session of [s.staff, s.owner]) expect(await raise(h, session, 'piece', 'TAG-7914', HALLMARK)).toEqual(CLOSED);
    expect(await pieceState(h, s.shop, 'TAG-7914')).toEqual(before);
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it('S7 AC2: a scrapped piece gets the same refusal', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-7915');
    expect((await movePiece(h.pool, s.shop, rajesh(s), 'TAG-7915', 'scrapped')).status).toBe(200);
    for (const session of [s.staff, s.owner]) expect(await raise(h, session, 'piece', 'TAG-7915', HALLMARK)).toEqual(CLOSED);
    expect(await problemsOf(h, s.shop)).toEqual([]);
  });
  it('S7 AC3: TAG-8802 is sold a moment before the raise; the raise reads billed and is refused, the sale stands', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    expect((await movePiece(h.pool, s.shop, rajesh(s), 'TAG-8802', 'billed')).status).toBe(200);
    expect(await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).toEqual(CLOSED);
    expect((await pieceState(h, s.shop, 'TAG-8802')).status).toBe('billed');
  });
});
