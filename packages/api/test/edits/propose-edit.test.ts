/**
 * Create Edit proposal (EP-25-S2, S3): proposeEdit stores a `proposed` row under the piece's lock
 * and leaves the piece alone; every refusal stores nothing.
 */
import { EDIT_MESSAGES, huidUsedMessage, PIECE_MESSAGES, REFERENCE_MESSAGES, userChannel } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { outboxOf } from '../stock/stock-test-helpers.js';
import {
  addEditPiece,
  addEpicPieces,
  type EditsHarness,
  editAuditOf,
  editRow,
  editsOnPiece,
  PURITIES,
  pieceFacts,
  propose,
  proposed,
  startEditsHarness,
} from './edits-test-helpers.js';
const REASON = 'Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.';
const invalid = (field: string, message: string) => ({ status: 400, body: { code: 'validation', field, message } });
const ruleRefused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });
describeDb('proposeEdit (EP-25-S2, S3)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEpicPieces(h);
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S2 AC1: Rajesh proposes 48.6100 g on TAG-8841; a proposed row is stored with him and the server time, TAG-8841 still reads 48.6500 g', async () => {
    const before = await pieceFacts(h, 'TAG-8841');
    const res = await propose(h, h.rajesh, { tagNo: 'tag-8841', field: 'grossG', to: '48.6100', reason: `  ${REASON}  ` });
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'ED-001' } });
    expect(await editRow(h, 'ED-001')).toMatchObject({
      field: 'grossG',
      status: 'proposed',
      before_units: 486_500,
      after_units: 486_100,
      before_count: null,
      before_text: null,
      reason: REASON,
      proposed_by_id: h.rajesh.id,
      proposed_by_name: 'Rajesh Verma',
      proposed_at: SERVER_NOW,
      decided_by_id: null,
      decided_at: null,
      void_reason: null,
    });
    expect(await pieceFacts(h, 'TAG-8841')).toEqual(before);
    // S14: one edit_proposed entry naming the edit and the tag, the values in integer units.
    expect(await editAuditOf(h, 'ED-001')).toEqual([
      expect.objectContaining({
        kind: 'edit_proposed',
        actor_name: 'Rajesh Verma',
        actor_role: 'staff',
        entity_type: 'edit',
        entity_id: 'ED-001',
        reference: 'TAG-8841',
        summary: 'Edit ED-001 proposed on TAG-8841: gross weight 48.6500 g → 48.6100 g',
        reason: REASON,
        after_value: { field: 'grossG', from: 486_500, to: 486_100, reason: REASON },
      }),
    ]);
    // "Edit proposed / token sent" to the owner and the proposer.
    expect(await outboxOf(h, 'edit.proposed', 'ED-001')).toEqual([
      {
        entity_type: 'piece_edit',
        entity_id: 'ED-001',
        entity_version: 1,
        audience: { channels: ['role:owner', userChannel(h.rajesh.id)] },
        payload: { actorUserId: h.rajesh.id, status: 'proposed' },
      },
    ]);
  });
  it('S2 (section 17 interim rule): a second open proposal on TAG-8841 is refused and nothing is stored', async () => {
    const res = await propose(h, h.deepak, { tagNo: 'TAG-8841', field: 'name', to: 'Kundan Choker' });
    expect(res).toEqual(ruleRefused(EDIT_MESSAGES.alreadyOpen('TAG-8841')));
    expect(await editsOnPiece(h, 'TAG-8841')).toEqual(['ED-001']);
  });
  it('S2 AC2: the reason "ok" is refused with "Say why. The owner will read this." and nothing is stored', async () => {
    await addEditPiece(h, 'TAG-8801');
    for (const reason of ['ok', '   ', '  ok  ']) {
      const res = await propose(h, h.rajesh, { tagNo: 'TAG-8801', field: 'grossG', to: '48.6100', reason });
      expect(res, reason).toEqual(invalid('reason', 'Say why. The owner will read this.'));
    }
    expect(await editsOnPiece(h, 'TAG-8801')).toEqual([]);
  });
  it('S2 AC3: Deepak enters 4 as the stone count of TAG-9012; "That is already the stone count." and nothing is stored', async () => {
    const res = await propose(h, h.deepak, { tagNo: 'TAG-9012', field: 'stoneCount', to: '4' });
    expect(res).toEqual(invalid('to', 'That is already the stone count.'));
    expect(await editsOnPiece(h, 'TAG-9012')).toEqual([]);
  });
  it('S2 AC4: a piece in draft, with_owner, billed or scrapped is not in stock; a stopped one gets the stop sentence (EP-24 seam)', async () => {
    for (const [i, status] of (['draft', 'with_owner', 'billed', 'scrapped'] as const).entries()) {
      const tag = `TAG-881${i}`;
      await addEditPiece(h, tag, { status });
      const res = await propose(h, h.rajesh, { tagNo: tag, field: 'name', to: 'Kundan Choker' });
      expect(res, status).toEqual(ruleRefused(`${tag} is not in stock, so it cannot be edited.`));
      expect(await editsOnPiece(h, tag)).toEqual([]);
    }
    await addEditPiece(h, 'TAG-8899', { status: 'stopped' });
    for (const field of ['grossG', 'name'] as const) {
      const res = await propose(h, h.owner, { tagNo: 'TAG-8899', field, to: field === 'name' ? 'Kundan Choker' : '48.6100' });
      expect(res, field).toEqual(ruleRefused(PIECE_MESSAGES.stopped('TAG-8899')));
    }
    expect(await editsOnPiece(h, 'TAG-8899')).toEqual([]);
  });
  it('S2: a karigar is refused with forbidden; an unknown tag answers not_found', async () => {
    expect(await propose(h, h.karigar, { tagNo: 'TAG-9012', field: 'name', to: 'Jhumka' })).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-0000', field: 'name', to: 'Jhumka' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Piece TAG-0000 was not found.' },
    });
    expect(await editsOnPiece(h, 'TAG-9012')).toEqual([]);
  });
  it('S3 AC1: 6.5000 g gross under 7.0600 g of stones is refused with "Stones cannot weigh more than the piece."', async () => {
    await addEditPiece(h, 'TAG-8802');
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8802', field: 'grossG', to: '6.5000' })).toEqual(
      invalid('to', 'Stones cannot weigh more than the piece.'),
    );
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8802', field: 'stoneG', to: '48.6600' })).toEqual(
      invalid('to', 'Stones cannot weigh more than the piece.'),
    );
    expect(await editsOnPiece(h, 'TAG-8802')).toEqual([]);
  });
  it('S3 AC2: 48.61005 g is a validation refusal, not rounded; so are 0 g gross and a negative weight', async () => {
    await addEditPiece(h, 'TAG-8803');
    for (const [field, to] of [
      ['grossG', '48.61005'],
      ['grossG', '0'],
      ['stoneG', '-1.0000'],
      ['grossG', '48,61'],
    ] as const) {
      expect(await propose(h, h.rajesh, { tagNo: 'TAG-8803', field, to }), to).toEqual(invalid('to', EDIT_MESSAGES.weightFormat));
    }
    expect(await editsOnPiece(h, 'TAG-8803')).toEqual([]);
  });
  it('S3 AC3: a stone count of 4.5 or −1 is refused with "Stone count must be a whole number."', async () => {
    await addEditPiece(h, 'TAG-8804');
    for (const to of ['4.5', '-1']) {
      expect(await propose(h, h.deepak, { tagNo: 'TAG-8804', field: 'stoneCount', to }), to).toEqual(
        invalid('to', 'Stone count must be a whole number.'),
      );
    }
    expect(await editsOnPiece(h, 'TAG-8804')).toEqual([]);
    const code = await proposed(h, h.deepak, { tagNo: 'TAG-8804', field: 'stoneCount', to: '5' });
    expect(await editRow(h, code)).toMatchObject({ before_count: 4, after_count: 5, before_units: null, before_text: null });
  });
  it('S3 AC4: a retired purity or one not on the list is refused through the EP-15-S4 check; an active one is stored by code', async () => {
    await addEditPiece(h, 'TAG-8805');
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8805', field: 'purity', to: PURITIES.k14.code })).toEqual(
      invalid('to', REFERENCE_MESSAGES.retired('14K', 'purity')),
    );
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8805', field: 'purity', to: 'PUR-404' })).toEqual(
      invalid('to', REFERENCE_MESSAGES.unknown('purity')),
    );
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8805', field: 'purity', to: PURITIES.k22.code })).toEqual(
      invalid('to', 'That is already the purity.'),
    );
    expect(await editsOnPiece(h, 'TAG-8805')).toEqual([]);
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8805', field: 'purity', to: PURITIES.k18.code });
    expect(await editRow(h, code)).toMatchObject({ before_text: 'PUR-001', after_text: 'PUR-002' });
    expect((await pieceFacts(h, 'TAG-8805')).purity).toBe('22K');
  });
  it('S3 AC5: "ab12cd" on another piece is normalised to AB12CD and refused because TAG-7914 holds it', async () => {
    await addEditPiece(h, 'TAG-8806');
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8806', field: 'huid', to: 'ab12cd' })).toEqual(
      invalid('to', huidUsedMessage('AB12CD', 'TAG-7914')),
    );
    expect(await editsOnPiece(h, 'TAG-8806')).toEqual([]);
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8806', field: 'huid', to: ' zx98kq ' });
    expect((await editRow(h, code)).after_text).toBe('ZX98KQ');
  });
  it('S3: an empty name is "Type the new value."; a new name is stored trimmed', async () => {
    await addEditPiece(h, 'TAG-8807');
    expect(await propose(h, h.rajesh, { tagNo: 'TAG-8807', field: 'name', to: '   ' })).toEqual(invalid('to', 'Type the new value.'));
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8807', field: 'name', to: '  Kundan Choker ' });
    expect(await editRow(h, code)).toMatchObject({ before_text: 'Antique Kundan Choker', after_text: 'Kundan Choker' });
  });
});
