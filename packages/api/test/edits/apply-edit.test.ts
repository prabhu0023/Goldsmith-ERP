/**
 * Update Apply edit (EP-25-S7, G18): the owner applies a proposal with the token and the piece
 * takes the value, in one transaction with the proposal, the token, the audit entry and the live
 * event. A billed, stopped or changed piece, a decided proposal and a caller who is not the owner
 * are refused and change nothing. With the shop rule off, no token is needed.
 */
import { EDIT_MESSAGES, PIECE_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { releaseTogether } from '../support/concurrency.js';
import { outboxOf } from '../stock/stock-test-helpers.js';
import {
  addEditPiece,
  addEpicPieces,
  agree,
  agreed,
  apply,
  type EditsHarness,
  editAuditOf,
  editRow,
  pieceFacts,
  proposed,
  setRequireEditToken,
  startEditsHarness,
  tokensOf,
} from './edits-test-helpers.js';

describeDb('applyEdit (EP-25-S7)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEpicPieces(h);
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S7 AC1, S14 AC1: Sanjay applies ED on TAG-8841; gross 48.6100 g, net 41.5500 g, applied by him, token used, one entry, one event', async () => {
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    const before = await pieceFacts(h, 'TAG-8841');
    const digits = await agreed(h, code);
    const [token] = await tokensOf(h, code);
    expect(await apply(h, h.owner, code, `${digits.slice(0, 3)} ${digits.slice(3)}`)).toEqual({ status: 200, body: { ok: true } });
    const piece = await pieceFacts(h, 'TAG-8841');
    expect(piece).toMatchObject({ gross_units: 486_100, stone_units: 70_600, status: 'in_stock' });
    expect(piece.version).toBe(before.version + 1);
    expect(await editRow(h, code)).toMatchObject({
      status: 'applied',
      decided_by_id: h.owner.id,
      decided_by_name: 'Sanjay Seth',
      decided_at: SERVER_NOW,
    });
    expect((await tokensOf(h, code))[0]).toMatchObject({ used_at: SERVER_NOW, used_reason: 'applied' });
    const entries = await editAuditOf(h, code);
    expect(entries.map((e) => e.kind)).toEqual(['edit_proposed', 'edit_token_sent', 'edit_applied']);
    expect(entries[2]).toMatchObject({
      actor_name: 'Sanjay Seth',
      actor_role: 'owner',
      entity_id: code,
      reference: 'TAG-8841',
      token_reference: token.id,
      before_value: { grossG: 486_500, netG: 415_900 },
      after_value: { grossG: 486_100, netG: 415_500, proposer: 'Rajesh Verma' },
    });
    expect(entries[2].summary).toContain('Token used');
    expect(entries[2].summary).toContain('gross weight 48.6500 g → 48.6100 g');
    expect(JSON.stringify(entries)).not.toContain(digits);
    const events = await outboxOf(h, 'edit.applied', 'TAG-8841');
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ entity_type: 'piece', entity_id: 'TAG-8841', entity_version: piece.version });
  });

  it.each([
    ['stoneCount', 'TAG-9012', '5', (p: Awaited<ReturnType<typeof pieceFacts>>) => p.stone_count === 5],
    ['purity', 'TAG-7914', 'PUR-002', (p: Awaited<ReturnType<typeof pieceFacts>>) => p.purity === '18K'],
    ['huid', 'TAG-9012', 'ZX98YW', (p: Awaited<ReturnType<typeof pieceFacts>>) => p.huid === 'ZX98YW'],
    ['name', 'TAG-7914', 'Kasu Mala Long', async () => true],
  ] as const)('S7: a %s edit on %s writes its column', async (field, tag, to, check) => {
    const code = await proposed(h, h.deepak, { tagNo: tag, field, to });
    const digits = await agreed(h, code);
    expect((await apply(h, h.owner, code, digits)).status).toBe(200);
    expect(await check(await pieceFacts(h, tag))).toBe(true);
    if (field === 'name') {
      const { rows } = await h.pool.query('select name from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, tag]);
      expect(rows[0].name).toBe(to);
    }
    expect((await editRow(h, code)).status).toBe('applied');
  });

  it('S7 AC5: Rajesh applying with the right token is refused as forbidden and the piece is unchanged', async () => {
    await addEditPiece(h, 'TAG-8810');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8810', field: 'grossG', to: '40.0000' });
    const digits = await agreed(h, code);
    expect(await apply(h, h.rajesh, code, digits)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect((await pieceFacts(h, 'TAG-8810')).gross_units).toBe(486_500);
    expect((await editRow(h, code)).status).toBe('token_sent');
    expect((await tokensOf(h, code))[0].used_at).toBeNull();
  });

  it('S7 AC4: stones 7.0000 g after the gross was lowered to 6.9000 g is refused again at apply and the token is not used', async () => {
    await addEditPiece(h, 'TAG-8811');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8811', field: 'stoneG', to: '7.0000' });
    const digits = await agreed(h, code);
    await h.pool.query('update pieces set gross_units = 69000, stone_units = 60000 where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-8811']);
    expect(await apply(h, h.owner, code, digits)).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'to', message: EDIT_MESSAGES.stonesOverGross },
    });
    expect((await pieceFacts(h, 'TAG-8811')).stone_units).toBe(60_000);
    expect((await editRow(h, code)).status).toBe('token_sent');
    expect((await tokensOf(h, code))[0]).toMatchObject({ used_at: null, attempts: 0 });
  });

  it('S7 AC3: a stopped piece is refused with the stopped sentence and the token is not used up', async () => {
    await addEditPiece(h, 'TAG-8812');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8812', field: 'name', to: 'Stopped name' });
    const digits = await agreed(h, code);
    await h.pool.query(`update pieces set status = 'stopped', prev_status = 'in_stock' where shop_id = $1 and tag_no = $2`, [
      h.shop.shopId,
      'TAG-8812',
    ]);
    expect(await apply(h, h.owner, code, digits)).toMatchObject({
      status: 422,
      body: { code: 'rule_refused', message: PIECE_MESSAGES.stopped('TAG-8812') },
    });
    expect((await tokensOf(h, code))[0]).toMatchObject({ used_at: null, attempts: 0 });
    expect((await editRow(h, code)).status).toBe('token_sent');
  });

  it('a decided proposal cannot be applied again', async () => {
    await addEditPiece(h, 'TAG-8813');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8813', field: 'name', to: 'Twice' });
    const digits = await agreed(h, code);
    expect((await apply(h, h.owner, code, digits)).status).toBe(200);
    expect(await apply(h, h.owner, code, digits)).toMatchObject({ status: 422, body: { message: EDIT_MESSAGES.alreadyDecided } });
  });

  it('refuses an unknown edit and a malformed token', async () => {
    expect((await apply(h, h.owner, 'ED-999', '123456')).status).toBe(404);
    for (const bad of ['12345', '1234567', 'abcdef', '12 3456']) {
      expect((await apply(h, h.owner, 'ED-999', bad)).status, bad).toBe(400);
    }
  });

  describe('the shop rule requireEditToken is off (G18)', () => {
    beforeAll(async () => {
      await setRequireEditToken(h, false);
    });
    afterAll(async () => {
      await setRequireEditToken(h, true);
    });

    it('applies from proposed with no token; the entry has no token reference and says the rule is off', async () => {
      await addEditPiece(h, 'TAG-8820');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8820', field: 'grossG', to: '40.0000' });
      expect(await apply(h, h.owner, code)).toEqual({ status: 200, body: { ok: true } });
      expect((await pieceFacts(h, 'TAG-8820')).gross_units).toBe(400_000);
      const entry = (await editAuditOf(h, code)).at(-1);
      expect(entry).toMatchObject({ kind: 'edit_applied', token_reference: null });
      expect(entry?.summary).toContain('No token (rule off)');
      expect(await tokensOf(h, code)).toEqual([]);
    });

    it('applies from token_sent without a token, and still marks the open token used', async () => {
      await addEditPiece(h, 'TAG-8821');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8821', field: 'name', to: 'No token name' });
      expect((await agree(h, h.owner, code)).status).toBe(200);
      expect((await apply(h, h.owner, code)).status).toBe(200);
      expect((await tokensOf(h, code))[0].used_reason).toBe('applied');
    });

    it('a staff caller is still refused', async () => {
      await addEditPiece(h, 'TAG-8822');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8822', field: 'name', to: 'Staff name' });
      expect((await apply(h, h.rajesh, code)).status).toBe(403);
    });
  });
});

describeDb('applyEdit with a sale (EP-25-S7 AC2, A4)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness({ fixtures: true });
    await addEpicPieces(h);
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S7 AC2: TAG-8841 sold between agree and apply; the apply is refused and the piece keeps its weight', async () => {
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    const digits = await agreed(h, code);
    expect((await h.call('sellPiece', { pieceId: 'TAG-8841' }, { session: h.deepak.session })).status).toBe(200);
    expect(await apply(h, h.owner, code, digits)).toMatchObject({
      status: 422,
      body: { code: 'rule_refused', message: PIECE_MESSAGES.billedLocked('TAG-8841') },
    });
    expect(await pieceFacts(h, 'TAG-8841')).toMatchObject({ status: 'billed', gross_units: 486_500 });
    expect((await editRow(h, code)).status).toBe('void');
  });

  it('an apply and a sale at the same moment end in one consistent state', async () => {
    await addEditPiece(h, 'TAG-8830');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8830', field: 'grossG', to: '40.0000' });
    const digits = await agreed(h, code);
    const [applied, sold] = await releaseTogether([
      () => apply(h, h.owner, code, digits),
      () => h.call('sellPiece', { pieceId: 'TAG-8830' }, { session: h.deepak.session }),
    ]);
    expect(sold.status).toBe(200);
    const piece = await pieceFacts(h, 'TAG-8830');
    const row = await editRow(h, code);
    expect(piece.status).toBe('billed');
    if (applied.status === 200) {
      expect(piece.gross_units).toBe(400_000);
      expect(row.status).toBe('applied');
    } else {
      expect(applied.status).toBe(422);
      expect(piece.gross_units).toBe(486_500);
      expect(row.status).toBe('void');
    }
  });
});
