/**
 * The owner's reads of open proposals (EP-25-S4): listEditProposals (owner only, oldest first) and
 * readEditProposal (owner, or the proposer), with the mg change and net gold from integer units.
 */
import { MIN } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { addEpicPieces, addOpenToken, type EditsHarness, proposed, startEditsHarness } from './edits-test-helpers.js';
const RAJESH_REASON = 'Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.';
const DEEPAK_REASON = 'One more kemp stone was set after tagging.';
describeDb('open edit proposals (EP-25-S4)', () => {
  let h: EditsHarness;
  let ed101: string;
  let ed102: string;
  const asked102 = new Date(SERVER_NOW.getTime() + 2 * MIN);
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEpicPieces(h);
    ed101 = await proposed(h, h.deepak, { tagNo: 'TAG-9012', field: 'stoneCount', to: '5', reason: DEEPAK_REASON });
    h.clock.set(asked102);
    ed102 = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100', reason: RAJESH_REASON });
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = (session: string, body: Record<string, unknown> = {}) => h.call('listEditProposals', body, { session });
  const read = (session: string, editId: string) => h.call('readEditProposal', { editId }, { session });
  it('S4 AC1: Sanjay reads ED-102: TAG-8841 weight 48.6500 → 48.6100 g (−40 mg), the reason, pure gold 41.5900 → 41.5500 g', async () => {
    const res = await read(h.owner.session, ed102);
    expect(res).toEqual({
      status: 200,
      body: {
        ok: true,
        edit: {
          editId: ed102,
          version: 1,
          status: 'proposed',
          tagNo: 'TAG-8841',
          pieceName: 'Antique Kundan Choker',
          pieceStatus: 'in_stock',
          field: 'grossG',
          from: '48.6500',
          to: '48.6100',
          deltaG: '-0.0400',
          netBeforeG: '41.5900',
          netAfterG: '41.5500',
          proposedBy: { name: 'Rajesh Verma' },
          reason: RAJESH_REASON,
          proposedAt: asked102.toISOString(),
          decidedBy: null,
          decidedAt: null,
          voidReason: null,
          refuseReason: null,
          token: null,
        },
      },
    });
  });
  it('S4 AC1: a stone count proposal shows the counts and no gram change', async () => {
    const res = await read(h.owner.session, ed101);
    expect(res.body.edit).toMatchObject({ field: 'stoneCount', from: '4', to: '5', deltaG: null, netBeforeG: null, netAfterG: null });
  });
  it('S4 AC3: ED-101 and ED-102 come back oldest first, and page with the cursor', async () => {
    const all = await list(h.owner.session);
    expect(all.status).toBe(200);
    expect((all.body.items as Array<{ editId: string }>).map((i) => i.editId)).toEqual([ed101, ed102]);
    expect(all.body.nextCursor).toBeNull();
    const first = await list(h.owner.session, { pageSize: 1 });
    expect((first.body.items as Array<{ editId: string }>).map((i) => i.editId)).toEqual([ed101]);
    const second = await list(h.owner.session, { pageSize: 1, cursor: first.body.nextCursor });
    expect((second.body.items as Array<{ editId: string }>).map((i) => i.editId)).toEqual([ed102]);
    expect(second.body.nextCursor).toBeNull();
  });
  it('S4: a cursor the server did not give is a validation refusal', async () => {
    const res = await list(h.owner.session, { cursor: 'not-a-cursor' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
  });
  it('S4 AC4: Rajesh is forbidden the list, reads his own ED-102, and gets not_found for ED-101', async () => {
    expect(await list(h.rajesh.session)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'Only the owner can see the edits waiting for him.' },
    });
    expect((await read(h.rajesh.session, ed102)).status).toBe(200);
    expect(await read(h.rajesh.session, ed101)).toEqual({
      status: 404,
      body: { code: 'not_found', message: `Edit ${ed101} was not found.` },
    });
    expect(await read(h.owner.session, 'ED-999')).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Edit ED-999 was not found.' },
    });
    expect((await read(h.karigar.session, ed102)).body.code).toBe('forbidden');
  });
  it('S4: a token_sent proposal names when its token was issued and expires, never the token', async () => {
    await addOpenToken(h, ed102);
    const res = await read(h.owner.session, ed102);
    expect(res.body.edit).toMatchObject({
      status: 'token_sent',
      token: { issuedAt: SERVER_NOW.toISOString(), expiresAt: new Date(SERVER_NOW.getTime() + 10 * MIN).toISOString(), sent: true },
    });
    expect(JSON.stringify(res.body)).not.toMatch(/hash|test-hash/);
  });
  it('S4 AC5: a refused proposal is gone from the list', async () => {
    expect((await h.call('refuseEdit', { editId: ed101 }, { session: h.owner.session })).status).toBe(200);
    const res = await list(h.owner.session);
    expect((res.body.items as Array<{ editId: string }>).map((i) => i.editId)).toEqual([ed102]);
  });
});
