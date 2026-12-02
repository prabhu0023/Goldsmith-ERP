/**
 * Update Refuse edit (EP-25-S10, S1 AC4): refuseEdit closes an open proposal without a token,
 * burns its unused token and leaves the piece alone; a decided proposal is never decided again.
 */
import { EDIT_MESSAGES, userChannel } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { outboxOf } from '../stock/stock-test-helpers.js';
import {
  addEditPiece,
  addEpicPieces,
  addOpenToken,
  type EditsHarness,
  editAuditOf,
  editRow,
  pieceFacts,
  proposed,
  startEditsHarness,
  tokenOf,
} from './edits-test-helpers.js';
describeDb('refuseEdit (EP-25-S10)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEpicPieces(h);
  });
  afterAll(async () => {
    await h?.close();
  });
  const refuse = (session: string, body: Record<string, unknown>) => h.call('refuseEdit', body, { session });
  it('S10 AC1: Sanjay refuses ED-101; it is refused with him as decider, TAG-9012 keeps stone count 4, Deepak is told', async () => {
    const code = await proposed(h, h.deepak, { tagNo: 'TAG-9012', field: 'stoneCount', to: '5' });
    const piece = await pieceFacts(h, 'TAG-9012');
    expect(await refuse(h.owner.session, { editId: code, version: 1, reason: '  Counted twice, still 4.  ' })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(await editRow(h, code)).toMatchObject({
      status: 'refused',
      decided_by_id: h.owner.id,
      decided_by_name: 'Sanjay Seth',
      decided_at: SERVER_NOW,
      refuse_reason: 'Counted twice, still 4.',
      void_reason: null,
      version: 2,
    });
    expect(await pieceFacts(h, 'TAG-9012')).toEqual(piece);
    expect((await editAuditOf(h, code)).map((e) => e.kind)).toEqual(['edit_proposed', 'edit_refused']);
    expect((await editAuditOf(h, code))[1]).toMatchObject({
      actor_name: 'Sanjay Seth',
      actor_role: 'owner',
      entity_type: 'edit',
      entity_id: code,
      reference: 'TAG-9012',
      reason: 'Counted twice, still 4.',
      before_value: { status: 'proposed' },
      after_value: { status: 'refused', field: 'stoneCount', from: 4, to: 5, proposer: 'Deepak Rao' },
    });
    expect((await outboxOf(h, 'edit.proposed', code)).find((e) => (e.payload as { status?: string }).status === 'refused')).toEqual({
      entity_type: 'piece_edit',
      entity_id: code,
      entity_version: 2,
      audience: { channels: ['role:owner', userChannel(h.deepak.id)] },
      payload: { actorUserId: h.owner.id, status: 'refused' },
    });
  });
  it('S10 AC2: refusing a token_sent proposal marks its open token used, so it can never apply', async () => {
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    const tokenId = await addOpenToken(h, code);
    expect((await refuse(h.owner.session, { editId: code })).status).toBe(200);
    expect((await editRow(h, code)).status).toBe('refused');
    expect(await tokenOf(h, tokenId)).toEqual({ used_at: SERVER_NOW, used_reason: 'refused' });
    expect((await pieceFacts(h, 'TAG-8841')).gross_units).toBe(486_500);
  });
  it('S10 AC3, S1 AC4: a refused, applied or void proposal is refused with "This proposal has already been decided." and is unchanged', async () => {
    await addEditPiece(h, 'TAG-8820');
    const refused = await proposed(h, h.rajesh, { tagNo: 'TAG-8820', field: 'name', to: 'Kundan Choker' });
    expect((await refuse(h.owner.session, { editId: refused })).status).toBe(200);
    await addEditPiece(h, 'TAG-8821');
    const applied = await proposed(h, h.rajesh, { tagNo: 'TAG-8821', field: 'name', to: 'Kundan Choker' });
    await h.pool.query(
      `update piece_edits set status = 'applied', decided_by_id = $3, decided_at = $4 where shop_id = $1 and code = $2`,
      [h.shop.shopId, applied, h.owner.id, SERVER_NOW],
    );
    await addEditPiece(h, 'TAG-8822');
    const voided = await proposed(h, h.rajesh, { tagNo: 'TAG-8822', field: 'name', to: 'Kundan Choker' });
    await h.pool.query(`update piece_edits set status = 'void', void_reason = 'sold', decided_at = $3 where shop_id = $1 and code = $2`, [
      h.shop.shopId,
      voided,
      SERVER_NOW,
    ]);
    for (const code of [refused, applied, voided]) {
      const before = await editRow(h, code);
      expect(await refuse(h.owner.session, { editId: code }), code).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: EDIT_MESSAGES.alreadyDecided },
      });
      expect(await editRow(h, code)).toEqual(before);
    }
  });
  it('S10 AC4: Deepak calling refuse directly is forbidden and the proposal is unchanged', async () => {
    await addEditPiece(h, 'TAG-8823', { stoneCount: 6 });
    const code = await proposed(h, h.deepak, { tagNo: 'TAG-8823', field: 'stoneCount', to: '7' });
    const before = await editRow(h, code);
    expect(await refuse(h.deepak.session, { editId: code })).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'Only the owner can refuse an edit.' },
    });
    expect(await editRow(h, code)).toEqual(before);
  });
  it('S10: a stale version is a conflict, an unknown edit not_found, an over-long reason a validation refusal', async () => {
    await addEditPiece(h, 'TAG-8824');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8824', field: 'name', to: 'Kundan Choker' });
    const stale = await refuse(h.owner.session, { editId: code, version: 7 });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    expect(await refuse(h.owner.session, { editId: 'ED-999' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Edit ED-999 was not found.' },
    });
    const long = await refuse(h.owner.session, { editId: code, reason: 'x'.repeat(501) });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ code: 'validation', field: 'reason' });
    expect((await editRow(h, code)).status).toBe('proposed');
  });
});
