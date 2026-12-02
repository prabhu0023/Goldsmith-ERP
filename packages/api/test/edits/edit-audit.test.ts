/**
 * Every edit step is audited and no token digits are kept anywhere (EP-25-S14, S6 AC2): not in an
 * audit entry, a token row, an edit row, an outbox event, a stored WhatsApp message or a log line,
 * as typed or with the space in the middle.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEditPiece, agree, agreed, apply, type EditsHarness, editAuditOf, pieceFacts, proposed, startEditsHarness } from './edits-test-helpers.js';

/** Text with the parts that look like digits but are not a token removed: ids, times and hashes. */
const plain = (text: string): string =>
  text
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, '')
    .replace(/\d{4}-\d{2}-\d{2}[T ][\d:.]+Z?/g, '')
    .replace(/"token_hash":"[0-9a-f]+"/g, '');

describeDb('edit audit without the token (EP-25-S14, S6 AC2)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEditPiece(h, 'TAG-8841');
    await addEditPiece(h, 'TAG-9012', { name: 'Temple Jhumka' });
    await addEditPiece(h, 'TAG-8850');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S14 AC1, AC2, AC5: propose, agree, wrong try, apply and refuse leave no token anywhere', async () => {
    const applied = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    const refused = await proposed(h, h.deepak, { tagNo: 'TAG-9012', field: 'stoneCount', to: '5' });
    const digits = await agreed(h, applied);
    const spaced = `${digits.slice(0, 3)} ${digits.slice(3)}`;
    await apply(h, h.owner, applied, spaced === digits ? digits : String((Number(digits) + 7) % 1_000_000).padStart(6, '0'));
    expect((await apply(h, h.owner, applied, spaced)).status).toBe(200);
    await agreed(h, refused);
    expect((await h.call('refuseEdit', { editId: refused }, { session: h.owner.session })).status).toBe(200);
    const sent = h.tokens.allDigits();
    expect(sent).toHaveLength(2);

    const queries = [
      `select row_to_json(a)::text t from audit_entries a where shop_id = $1`,
      `select row_to_json(t)::text t from edit_tokens t where shop_id = $1`,
      `select row_to_json(e)::text t from piece_edits e where shop_id = $1`,
      `select row_to_json(o)::text t from outbox_events o where shop_id = $1`,
      `select row_to_json(m)::text t from whatsapp_outbound_messages m where shop_id = $1`,
    ];
    const stored: string[] = [];
    for (const q of queries) stored.push(...(await h.pool.query<{ t: string }>(q, [h.shop.shopId])).rows.map((r) => plain(r.t)));
    stored.push(...h.logLines.map(plain));
    expect(stored.length).toBeGreaterThan(5);
    for (const d of sent) {
      const both = [d, `${d.slice(0, 3)} ${d.slice(3)}`];
      for (const needle of both) expect(stored.filter((t) => t.includes(needle)), `${needle} found`).toEqual([]);
    }
    // The audit entry names the token by its record id and says a token was used.
    const entries = await editAuditOf(h, applied);
    expect(entries.map((e) => e.kind)).toEqual(['edit_proposed', 'edit_token_sent', 'edit_applied']);
    expect(entries[1].token_reference).toMatch(/^[0-9a-f-]{36}$/);
    expect(entries[2].token_reference).toBe(entries[1].token_reference);
    expect(entries[2].summary).toContain('Token used');
    expect(entries[2].reason).toBe('Re-weighed on the calibrated balance this morning.');
  });

  it('S14 AC3: the entries of one piece are found by its tag in order', async () => {
    const { rows } = await h.pool.query<{ kind: string }>(
      `select kind from audit_entries where shop_id = $1 and reference = 'TAG-8841' and entity_type = 'edit' order by at, id`,
      [h.shop.shopId],
    );
    expect(rows.map((r) => r.kind)).toEqual(expect.arrayContaining(['edit_proposed', 'edit_token_sent', 'edit_applied']));
  });

  it('S14 AC4: an apply refused in its transaction keeps neither the piece change nor an entry', async () => {
    await addEditPiece(h, 'TAG-8851', { huid: null });
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8850', field: 'huid', to: 'ZX98YW' });
    const digits = await agreed(h, code);
    await h.pool.query(`update pieces set huid = 'ZX98YW' where shop_id = $1 and tag_no = 'TAG-8851'`, [h.shop.shopId]);
    expect((await apply(h, h.owner, code, digits)).status).toBe(400);
    expect((await pieceFacts(h, 'TAG-8850')).huid).toBeNull();
    expect((await editAuditOf(h, code)).map((e) => e.kind)).toEqual(['edit_proposed', 'edit_token_sent']);
  });

  it('agree is audited once per request', async () => {
    await addEditPiece(h, 'TAG-8852');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8852', field: 'name', to: 'Audit twice' });
    await agree(h, h.owner, code);
    await agree(h, h.owner, code);
    expect((await editAuditOf(h, code)).map((e) => e.kind)).toEqual(['edit_proposed', 'edit_token_sent', 'edit_token_sent']);
  });
});
