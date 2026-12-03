/**
 * Create Edit token (EP-25-S5, S6): ownerAgreeEdit issues a hashed 10-minute token, sends it to
 * the owner's own WhatsApp, re-issues without leaving two usable tokens, and says so when the code
 * could not be sent. Only the owner may call it.
 */
import { EDIT_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { generateTokenDigits, hashToken } from '../../src/edits/edit-tokens.js';
import { type EditTokenSender, whatsAppEditTokenSender } from '../../src/edits/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { outboundOf, addSenders, addTemplate, DEFAULT_SENDER_REF } from '../whatsapp/whatsapp-test-helpers.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import {
  addEditPiece,
  agree,
  type EditsHarness,
  editAuditOf,
  editRow,
  proposed,
  startEditsHarness,
  TEST_TOKEN_SECRET,
  tokensOf,
} from './edits-test-helpers.js';

describeDb('ownerAgreeEdit (EP-25-S5, S6)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
    await addEditPiece(h, 'TAG-8841');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('S5 AC1, S6 AC1: Sanjay agrees at 05:36:00 UTC; the token expires at 05:46:00, is stored as a hash and ED is token_sent', async () => {
    h.clock.set(new Date('2026-11-21T05:36:00.000Z'));
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'grossG', to: '48.6100' });
    const res = await agree(h, h.owner, code);
    expect(res).toEqual({ status: 200, body: { ok: true, sent: true, message: null, expiresAt: '2026-11-21T05:46:00.000Z' } });
    expect((await editRow(h, code)).status).toBe('token_sent');
    const [token] = await tokensOf(h, code);
    const digits = h.tokens.digitsFor(code);
    expect(digits).toMatch(/^\d{6}$/);
    expect(token).toMatchObject({
      issued_at: new Date('2026-11-21T05:36:00.000Z'),
      expires_at: new Date('2026-11-21T05:46:00.000Z'),
      used_at: null,
      used_reason: null,
      expired_at: null,
      attempts: 0,
    });
    expect(token.token_hash).toBe(hashToken(TEST_TOKEN_SECRET, token.id, digits));
    expect(token.token_hash).not.toContain(digits);
    expect(token.sent_message_id).toMatch(/^WA-/);
    expect(h.tokens.sent.at(-1)).toMatchObject({ ownerUserId: h.owner.id, tagNo: 'TAG-8841', editCode: code, tokenId: token.id });
  });

  it('S6 AC3: 10 000 generated tokens are all six digits, leading zeros kept', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const t = generateTokenDigits();
      expect(t).toMatch(/^\d{6}$/);
      seen.add(t);
    }
    expect(seen.size).toBeGreaterThan(9_000);
  });

  it('S5 AC3: asking again marks the earlier token used (reissued); only the new one is open', async () => {
    await addEditPiece(h, 'TAG-8842');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8842', field: 'name', to: 'Kundan Choker' });
    expect((await agree(h, h.owner, code)).status).toBe(200);
    expect((await agree(h, h.owner, code)).status).toBe(200);
    const tokens = await tokensOf(h, code);
    expect(tokens).toHaveLength(2);
    expect(tokens.map((t) => t.used_reason)).toEqual(['reissued', null]);
    expect((await editRow(h, code)).status).toBe('token_sent');
  });

  it('S5 AC4: Rajesh calling agree is refused with the owner sentence and no token is created', async () => {
    await addEditPiece(h, 'TAG-8843');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8843', field: 'name', to: 'Kundan Choker' });
    expect(await agree(h, h.rajesh, code)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: EDIT_MESSAGES.ownerOnly },
    });
    expect(await tokensOf(h, code)).toEqual([]);
    expect((await editRow(h, code)).status).toBe('proposed');
  });

  it('S5 AC5: a failed send commits: the answer says so, ED stays token_sent and the token cannot be used', async () => {
    await addEditPiece(h, 'TAG-8844');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8844', field: 'name', to: 'Kundan Choker' });
    h.tokens.failNext();
    const res = await agree(h, h.owner, code);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, sent: false, message: EDIT_MESSAGES.sendFailed });
    expect((await editRow(h, code)).status).toBe('token_sent');
    expect((await tokensOf(h, code))[0]).toMatchObject({ used_reason: 'send_failed', sent_message_id: null });
    const read = await h.call('readEditProposal', { editId: code }, { session: h.owner.session });
    expect((read.body.edit as { token: { sent: boolean } }).token.sent).toBe(false);
  });

  it('S5 AC1, S14 AC2: the entry is edit_token_sent with the token record id and the message code, never the digits', async () => {
    await addEditPiece(h, 'TAG-8845');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8845', field: 'name', to: 'Kundan Choker' });
    await agree(h, h.owner, code);
    const [token] = await tokensOf(h, code);
    const entries = await editAuditOf(h, code);
    expect(entries.map((e) => e.kind)).toEqual(['edit_proposed', 'edit_token_sent']);
    expect(entries[1]).toMatchObject({
      actor_name: 'Sanjay Seth',
      entity_type: 'edit',
      entity_id: code,
      reference: 'TAG-8845',
      token_reference: token.id,
    });
    expect(JSON.stringify(entries[1])).not.toContain(h.tokens.digitsFor(code));
  });

  it('refuses a decided proposal and a stale version', async () => {
    await addEditPiece(h, 'TAG-8846');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8846', field: 'name', to: 'Kundan Choker' });
    expect((await agree(h, h.owner, code, { version: 9 })).status).toBe(409);
    expect((await h.call('refuseEdit', { editId: code }, { session: h.owner.session })).status).toBe(200);
    expect(await agree(h, h.owner, code)).toMatchObject({ status: 422, body: { code: 'rule_refused', message: EDIT_MESSAGES.alreadyDecided } });
    expect(await tokensOf(h, code)).toEqual([]);
  });

  it('validation: an empty edit id is refused', async () => {
    expect((await h.call('ownerAgreeEdit', { editId: '' }, { session: h.owner.session })).status).toBe(400);
  });
});

describeDb('ownerAgreeEdit over WhatsApp (EP-25-S5 AC2, EP-12-S11)', () => {
  let h: EditsHarness;
  const fake = new FakeWhatsAppProvider();
  let real: EditTokenSender | undefined;
  const lazy: EditTokenSender = { send: (shop, m) => (real as EditTokenSender).send(shop, m) };
  beforeAll(async () => {
    h = await startEditsHarness({ editTokens: lazy });
    await addSenders(h.pool, h.shop);
    await addTemplate(
      h.pool,
      h.shop,
      { name: 'edit_token', purpose: 'edit_token', body: 'JGD: confirm edit to {{1}}. Token {{2}}', secretVariables: [2] },
      fake,
    );
    real = whatsAppEditTokenSender({
      pool: h.pool,
      provider: fake,
      clock: h.clock,
      defaultSenderRef: DEFAULT_SENDER_REF,
      log: () => {},
    });
    await addEditPiece(h, 'TAG-8841');
  });
  afterAll(async () => {
    await h?.close();
  });

  describe('the stored message', () => {
    it('holds a reference to the token record and no digits; the phone got the digits', async () => {
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8841', field: 'name', to: 'Kundan Choker' });
      const res = await agree(h, h.owner, code);
      expect(res.body).toMatchObject({ ok: true, sent: true });
      const [token] = await tokensOf(h, code);
      const rows = await outboundOf(h.pool, h.shop);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        template_name: 'edit_token',
        recipient_user_id: h.owner.id,
        variables: ['TAG-8841', { ref: token.id }],
        source_kind: 'edit_token',
        source_id: code,
        idempotency_key: `edit_token:${token.id}`,
        status: 'sent',
      });
      const digits = fake.delivered[0].text.match(/Token (\d{6})$/)?.[1] as string;
      expect(digits).toMatch(/^\d{6}$/);
      expect(JSON.stringify(rows)).not.toContain(digits);
      expect(token.token_hash).toBe(hashToken(TEST_TOKEN_SECRET, token.id, digits));
      expect(token.sent_message_id).toBe(rows[0].code);
    });

    it('a provider failure answers sent: false and the token is marked send_failed', async () => {
      await addEditPiece(h, 'TAG-8850');
      const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8850', field: 'name', to: 'Kundan Choker' });
      fake.failNext({ kind: 'unavailable' });
      const res = await agree(h, h.owner, code);
      expect(res.body).toMatchObject({ ok: true, sent: false, message: EDIT_MESSAGES.sendFailed });
      expect((await tokensOf(h, code))[0].used_reason).toBe('send_failed');
    });
  });
});
