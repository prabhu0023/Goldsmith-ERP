/**
 * Void open edits on a piece (EP-25-S11, decision A4): a sale or scrap through Update Piece state
 * voids the piece's open proposals in the same transaction. Until EP-26 and EP-27 exist, the sale
 * and scrap are the fixture operations sellPiece and movePieceState.
 */
import { DomainError, userChannel } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { editHandlers } from '../../src/edits/index.js';
import type { HandlerMap } from '../../src/pipeline/registry.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { createFixtureHandlers } from '../support/fixture-operations.js';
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
describeDb('voidOpenEdits (EP-25-S11)', () => {
  describe('sale and scrap', () => {
    let h: EditsHarness;
    beforeAll(async () => {
      h = await startEditsHarness({ fixtures: true });
      await addEpicPieces(h);
    });
    afterAll(async () => {
      await h?.close();
    });
    const sell = (tag: string, session: string) => h.call('sellPiece', { pieceId: tag }, { session });
    it('S11 AC1: Deepak sells TAG-8841 with ED-102 open; ED-102 is void (sold) in the same transaction and leaves the owner\'s list', async () => {
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
      expect((await h.call('listEditProposals', {}, { session: h.owner.session })).body.items).toHaveLength(1);
      expect((await sell('TAG-8841', h.deepak.session)).status).toBe(200);
      expect((await pieceFacts(h, 'TAG-8841')).status).toBe('billed');
      expect(await editRow(h, code)).toMatchObject({
        status: 'void',
        void_reason: 'sold',
        decided_at: SERVER_NOW,
        decided_by_id: h.deepak.id,
        decided_by_name: 'Deepak Rao',
        version: 2,
      });
      expect((await h.call('listEditProposals', {}, { session: h.owner.session })).body.items).toEqual([]);
      // S14 AC3: the seller is the actor of the edit_voided entry.
      expect((await editAuditOf(h, code)).at(-1)).toMatchObject({
        kind: 'edit_voided',
        actor_name: 'Deepak Rao',
        actor_role: 'staff',
        entity_id: code,
        reference: 'TAG-8841',
        before_value: { status: 'proposed' },
        after_value: { status: 'void', voidReason: 'sold' },
      });
      expect((await outboxOf(h, 'edit.proposed', code)).find((e) => (e.payload as { status?: string }).status === 'void')).toEqual({
        entity_type: 'piece_edit',
        entity_id: code,
        entity_version: 2,
        audience: { channels: ['role:owner', userChannel(h.rajesh.id)] },
        payload: { actorUserId: h.deepak.id, status: 'void' },
      });
    });
    it('S11 AC2: a token_sent proposal voided by a sale has its token marked used', async () => {
      await addEditPiece(h, 'TAG-8830');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8830', field: 'name', to: 'Kundan Choker' });
      const tokenId = await addOpenToken(h, code);
      expect((await sell('TAG-8830', h.session)).status).toBe(200);
      expect((await editRow(h, code)).status).toBe('void');
      expect(await tokenOf(h, tokenId)).toEqual({ used_at: SERVER_NOW, used_reason: 'voided' });
      // A voided proposal is decided: refusing it now is refused.
      expect((await h.call('refuseEdit', { editId: code }, { session: h.owner.session })).body).toEqual({
        code: 'rule_refused',
        message: 'This proposal has already been decided.',
      });
    });
    it('S11 AC3: the owner scraps a piece with an open proposal; the proposal is void (scrapped) with the owner as actor', async () => {
      const code = await proposed(h, h.deepak, { tagNo: 'TAG-9012', field: 'stoneCount', to: '5' });
      const res = await h.call('movePieceState', { pieceIds: ['TAG-9012'], to: 'scrapped', operation: 'owner_scrap' }, { session: h.owner.session });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect(await editRow(h, code)).toMatchObject({ status: 'void', void_reason: 'scrapped', decided_by_name: 'Sanjay Seth' });
      expect((await editAuditOf(h, code)).at(-1)).toMatchObject({ kind: 'edit_voided', actor_name: 'Sanjay Seth', after_value: { status: 'void', voidReason: 'scrapped' } });
    });
    it('S11 AC5: a sale of a piece with no open proposal changes no proposal and writes no edit entry', async () => {
      await addEditPiece(h, 'TAG-8831');
      const refusedCode = await proposed(h, h.rajesh, { tagNo: 'TAG-8831', field: 'name', to: 'Kundan Choker' });
      expect((await h.call('refuseEdit', { editId: refusedCode }, { session: h.owner.session })).status).toBe(200);
      const before = await editRow(h, refusedCode);
      const outbox = await outboxOf(h, 'edit.proposed', refusedCode);
      expect((await sell('TAG-8831', h.session)).status).toBe(200);
      expect(await editRow(h, refusedCode)).toEqual(before);
      expect(await outboxOf(h, 'edit.proposed', refusedCode)).toEqual(outbox);
      expect((await editAuditOf(h, refusedCode)).map((e) => e.kind)).toEqual(['edit_proposed', 'edit_refused']);
      await addEditPiece(h, 'TAG-8832');
      expect((await sell('TAG-8832', h.session)).status).toBe(200);
      const { rows } = await h.pool.query(`select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'edit_voided' and reference = 'TAG-8832'`, [
        h.shop.shopId,
      ]);
      expect(rows[0].n).toBe(0);
    });
    it('S11: a move that is not a sale or scrap (stopping the piece) leaves the proposal open', async () => {
      await addEditPiece(h, 'TAG-8833');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8833', field: 'name', to: 'Kundan Choker' });
      const res = await h.call('movePieceState', { pieceIds: ['TAG-8833'], to: 'stopped', operation: 'raise_problem' }, { session: h.owner.session });
      expect(res.status, JSON.stringify(res.body)).toBe(200);
      expect((await editRow(h, code)).status).toBe('proposed');
    });
  });
  describe('rollback', () => {
    let h: EditsHarness;
    beforeAll(async () => {
      const fixtures = createFixtureHandlers();
      const sellPiece = fixtures.sellPiece as NonNullable<typeof fixtures.sellPiece>;
      h = await startEditsHarness({
        fixtures: true,
        handlers: {
          ...(editHandlers as HandlerMap),
          // A sale whose transaction fails after the piece is billed and the proposal voided.
          sellPiece: (async (tx, ctx, input) => {
            await sellPiece(tx, ctx, input);
            throw new DomainError('The invoice could not be printed.');
          }) as typeof sellPiece,
        } as HandlerMap,
      });
      await addEpicPieces(h);
    });
    afterAll(async () => {
      await h?.close();
    });
    it('S11 AC4: when the sale rolls back, the piece is still in stock and the proposal still open', async () => {
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
      const tokenId = await addOpenToken(h, code);
      const before = await editRow(h, code);
      expect(await h.call('sellPiece', { pieceId: 'TAG-8841' }, { session: h.deepak.session })).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: 'The invoice could not be printed.' },
      });
      expect((await pieceFacts(h, 'TAG-8841')).status).toBe('in_stock');
      expect(await editRow(h, code)).toEqual(before);
      expect(await tokenOf(h, tokenId)).toEqual({ used_at: null, used_reason: null });
      expect((await editAuditOf(h, code)).map((e) => e.kind)).toEqual(['edit_proposed']);
    });
  });
});
