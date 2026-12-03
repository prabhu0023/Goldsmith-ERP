/**
 * A sale and the open edit proposals of the pieces sold (EP-26-S8), and a billed piece's weights
 * frozen against every role (EP-26-S10 AC1, AC3). The real stockOut operation runs against the
 * production app with the edit operations; Update Piece state (EP-22) voids the proposals inside the
 * sale's transaction (EP-25-S11). The database trigger (S10 AC4) is in billed-freeze.test.ts.
 * Not covered: the scrap request of S10 AC3, which is EP-27 (FU-EP26-05).
 */
import { EDIT_MESSAGES, PIECE_MESSAGES, PROBLEM_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addEditPiece,
  agree,
  agreed,
  apply,
  type EditsHarness,
  editAuditOf,
  editRow,
  editsOnPiece,
  pieceFacts,
  propose,
  proposed,
  startEditsHarness,
  tokensOf,
} from '../edits/edits-test-helpers.js';
import { SALE } from './stock-out-test-helpers.js';
import { outboxOf } from './stock-test-helpers.js';

const ruleRefused = (message: string) => ({ status: 422, body: { code: 'rule_refused', message } });

describeDb('stock-out and open edits (EP-26-S8, S10)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const sell = (tagNos: string[], session = h.deepak.session) => h.call('stockOut', { tagNos, ...SALE }, { session });
  const edit = (tagNo: string, to = '48.6100') => proposed(h, h.rajesh, { tagNo, field: 'grossG', to });
  const voidEntries = async (tagNo: string) => {
    const { rows } = await h.pool.query(`select entity_id from audit_entries where shop_id = $1 and kind = 'edit_voided' and reference = $2`, [
      h.shop.shopId,
      tagNo,
    ]);
    return rows;
  };

  it('S8 AC1: ED open on TAG-8841 becomes void (sold) in the sale; its token is used up, one edit_voided entry names the seller', async () => {
    await addEditPiece(h, 'TAG-8841');
    const code = await edit('TAG-8841');
    await agreed(h, code);
    const sale = await sell(['TAG-8841']);
    expect(sale.status, JSON.stringify([sale.body, h.logged.map((l) => String(l.err))])).toBe(200);
    expect(await editRow(h, code)).toMatchObject({
      status: 'void',
      void_reason: 'sold',
      decided_at: SERVER_NOW,
      decided_by_id: h.deepak.id,
      decided_by_name: 'Deepak Rao',
    });
    expect((await tokensOf(h, code)).map((t) => t.used_reason)).toEqual(['voided']);
    expect((await editAuditOf(h, code)).at(-1)).toMatchObject({
      kind: 'edit_voided',
      actor_name: 'Deepak Rao',
      reference: 'TAG-8841',
      before_value: { status: 'token_sent' },
      after_value: { status: 'void', voidReason: 'sold' },
    });
    expect(await voidEntries('TAG-8841')).toHaveLength(1);
    expect((await h.call('listEditProposals', {}, { session: h.owner.session })).body.items).toEqual([]);
    expect((await outboxOf(h, 'edit.proposed', code)).some((e) => (e.payload as { status?: string }).status === 'void')).toBe(true);
  });

  it('S8 AC1: a proposed edit on each of two pieces sold together is voided for both, in the same sale', async () => {
    await addEditPiece(h, 'TAG-8850');
    await addEditPiece(h, 'TAG-8851');
    const a = await edit('TAG-8850');
    const b = await edit('TAG-8851');
    expect((await sell(['TAG-8851', 'TAG-8850'])).status).toBe(200);
    for (const code of [a, b]) expect(await editRow(h, code)).toMatchObject({ status: 'void', void_reason: 'sold' });
  });

  it('S8 AC2: a token sent before the sale cannot apply after it; the weight edit is refused and the weights are unchanged', async () => {
    await addEditPiece(h, 'TAG-8852');
    const code = await edit('TAG-8852');
    const digits = await agreed(h, code);
    expect((await sell(['TAG-8852'])).status).toBe(200);
    // Built behaviour (FU-EP25-05): the billed check comes before the decided check for a weight edit.
    expect(await apply(h, h.owner, code, digits)).toEqual(ruleRefused(PIECE_MESSAGES.billedLocked('TAG-8852')));
    expect(await pieceFacts(h, 'TAG-8852')).toMatchObject({ status: 'billed', gross_units: 486_500 });
    expect((await editRow(h, code)).status).toBe('void');
  });

  it('S8 AC2: an edit of a field that is not a weight gets "This proposal has already been decided." after the sale, and the piece is unchanged', async () => {
    await addEditPiece(h, 'TAG-8853');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8853', field: 'name', to: 'Kundan Choker' });
    const digits = await agreed(h, code);
    expect((await sell(['TAG-8853'])).status).toBe(200);
    expect(await apply(h, h.owner, code, digits)).toEqual(ruleRefused(EDIT_MESSAGES.alreadyDecided));
    expect(await h.pool.query('select name from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-8853']).then((r) => r.rows)).toEqual([
      { name: 'Antique Kundan Choker' },
    ]);
  });

  it('S8 AC3: a sale refused for TAG-9040 leaves ED on TAG-8854 open, with its token unused and no edit_voided entry', async () => {
    await addEditPiece(h, 'TAG-8854');
    await addEditPiece(h, 'TAG-9040', { status: 'billed' });
    const code = await edit('TAG-8854');
    await agreed(h, code);
    const before = await editRow(h, code);
    expect((await sell(['TAG-8854', 'TAG-9040'])).status).toBe(422);
    expect(await editRow(h, code)).toEqual(before);
    expect((await tokensOf(h, code)).map((t) => t.used_at)).toEqual([null]);
    expect((await pieceFacts(h, 'TAG-8854')).status).toBe('in_stock');
    expect(await voidEntries('TAG-8854')).toEqual([]);
  });

  it('S8 AC4: a sale of TAG-9041 with no open proposal changes no proposal row and writes no edit_voided entry', async () => {
    await addEditPiece(h, 'TAG-9041');
    await addEditPiece(h, 'TAG-9042');
    const decided = await edit('TAG-9042');
    expect((await h.call('refuseEdit', { editId: decided }, { session: h.owner.session })).status).toBe(200);
    const before = await editRow(h, decided);
    const audits = await editAuditOf(h, decided);
    expect((await sell(['TAG-9041', 'TAG-9042'])).status).toBe(200);
    expect(await editsOnPiece(h, 'TAG-9041')).toEqual([]);
    expect(await editRow(h, decided)).toEqual(before);
    expect(await editAuditOf(h, decided)).toEqual(audits);
    expect(await voidEntries('TAG-9041')).toEqual([]);
    expect(await voidEntries('TAG-9042')).toEqual([]);
  });

  it('S8: a piece with an open edit is still sellable (A4); the sale is not refused', async () => {
    await addEditPiece(h, 'TAG-9043');
    await edit('TAG-9043');
    expect((await sell(['TAG-9043'])).status).toBe(200);
  });

  describe('a billed piece is frozen against every role (S10)', () => {
    beforeAll(async () => {
      await addEditPiece(h, 'TAG-8860');
      await edit('TAG-8860');
      expect((await sell(['TAG-8860'])).status).toBe(200);
    });
    const unchanged = async () => {
      expect(await pieceFacts(h, 'TAG-8860')).toMatchObject({ status: 'billed', gross_units: 486_500, stone_units: 70_600 });
      expect((await editsOnPiece(h, 'TAG-8860')).length).toBe(1);
    };

    it('S10 AC1: Sanjay (owner) and Rajesh (staff) cannot propose a weight edit on the billed piece, and nothing is stored', async () => {
      for (const who of [h.owner, h.rajesh]) {
        for (const field of ['grossG', 'stoneG'] as const) {
          // Built behaviour (EP-25-S2 AC4): a billed piece is "not in stock, so it cannot be edited."
          expect(await propose(h, who, { tagNo: 'TAG-8860', field, to: field === 'grossG' ? '48.6100' : '7.0000' })).toEqual(
            ruleRefused('TAG-8860 is not in stock, so it cannot be edited.'),
          );
        }
      }
      await unchanged();
    });

    it('S10 AC1: Sanjay applying a weight edit proposed before the sale gets the billed-locked sentence and the weight stays 48.6500 g', async () => {
      const [code] = await editsOnPiece(h, 'TAG-8860');
      expect((await editRow(h, code)).status).toBe('void');
      for (const token of [undefined, '123456']) {
        expect(await apply(h, h.owner, code, token)).toEqual(ruleRefused(PIECE_MESSAGES.billedLocked('TAG-8860')));
      }
      await unchanged();
    });

    it('S10 AC1: even with the shop rule "an edit needs a token" off, applying on the billed piece is refused for the owner', async () => {
      await h.pool.query('update settings set require_edit_token = false where shop_id = $1', [h.shop.shopId]);
      try {
        const [code] = await editsOnPiece(h, 'TAG-8860');
        expect(await apply(h, h.owner, code)).toEqual(ruleRefused(PIECE_MESSAGES.billedLocked('TAG-8860')));
        expect((await agree(h, h.owner, code)).status).toBe(422);
      } finally {
        await h.pool.query('update settings set require_edit_token = true where shop_id = $1', [h.shop.shopId]);
      }
      await unchanged();
    });

    it('S10 AC3: Sanjay and Rajesh cannot raise a problem on the billed piece (EP-24-S7 sentence) and no problem is stored', async () => {
      for (const who of [h.owner, h.rajesh]) {
        expect(
          await h.call('raiseProblem', { targetKind: 'piece', targetId: 'TAG-8860', text: 'Stone looks loose' }, { session: who.session }),
        ).toEqual(ruleRefused(PROBLEM_MESSAGES.closedPiece));
      }
      const { rows } = await h.pool.query('select count(*)::int as n from problems p join pieces c on c.id = p.piece_id where c.shop_id = $1 and c.tag_no = $2', [
        h.shop.shopId,
        'TAG-8860',
      ]);
      expect(rows[0].n).toBe(0);
      await unchanged();
    });

    it('S10: a refused write on the billed piece writes no audit entry and publishes no event', async () => {
      const count = async () =>
        (await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1 and reference = $2', [h.shop.shopId, 'TAG-8860'])).rows[0].n;
      const before = await count();
      await propose(h, h.owner, { tagNo: 'TAG-8860', field: 'grossG', to: '48.6100' });
      await h.call('raiseProblem', { targetKind: 'piece', targetId: 'TAG-8860', text: 'Stone looks loose' }, { session: h.owner.session });
      expect(await count()).toBe(before);
      expect(await outboxOf(h, 'problem.raised', 'TAG-8860')).toEqual([]);
    });
  });
});
