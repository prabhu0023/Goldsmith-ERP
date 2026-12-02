/**
 * Token references only (EP-39-S10, local part). The audit writer refuses an entry holding a
 * secret the flow holds (holdSecrets), and the transaction rolls back (AC2). An edit entry names
 * its token by record id, and the owner's audit read shows that reference, not the code (AC1,
 * AC4). Sign-in, activation, reset and the issued links leave no password or link token in the
 * audit log, the logged errors or the stored notifications (AC3). The edit-apply flow (EP-25),
 * stored WhatsApp messages (EP-12-S11) and log redaction (EP-37-S2) are FU-103.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { appendAudit, holdSecrets } from '../../src/audit/audit-writer.js';
import { withTransaction } from '../../src/db/transaction.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addPieceEdit } from '../jobs/job-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { activationToken, PASSWORD, signIn, startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';

const EDIT_CODE = '482913';
const WRONG_PASSWORD = 'not-the-password-71';
const ACTIVATION_PASSWORD = 'Meena-sets-2026';
const RESET_PASSWORD = 'Meena-resets-2027';
const MEENA = { name: 'Meena Iyer', phone: '+91 98410 66666', email: 'meena.iyer@example.com', role: 'staff' };

describeDb('token references instead of token values (EP-39-S10)', () => {
  let h: UsersHarness;
  const secrets: string[] = [PASSWORD, WRONG_PASSWORD, ACTIVATION_PASSWORD, RESET_PASSWORD, EDIT_CODE];
  let editTokenRef: string;
  let editEntryId: string;
  const owner = () => ({ kind: 'user' as const, id: h.ownerId, name: 'Sanjay Seth', role: 'owner' as const });

  beforeAll(async () => {
    h = await startUsersHarness();
    expect((await signIn(h, '+91 98410 33333', WRONG_PASSWORD)).status).toBe(401);
    expect((await signIn(h, '+91 98410 33333')).status).toBe(200);
    expect((await h.asOwner('createUser', MEENA)).status).toBe(200);
    const activation = activationToken(h, MEENA.email);
    secrets.push(activation);
    expect((await h.auth('activateAccount', { token: activation, password: ACTIVATION_PASSWORD })).status).toBe(200);
    expect((await h.auth('requestPasswordReset', { phone: MEENA.phone })).status).toBe(200);
    const reset = activationToken(h, MEENA.email);
    expect(reset).not.toBe(activation);
    secrets.push(reset);
    expect((await h.auth('resetPassword', { token: reset, password: RESET_PASSWORD })).status).toBe(200);
    expect((await signIn(h, MEENA.phone, RESET_PASSWORD)).status).toBe(200);

    const editId = await addPieceEdit(h.pool, h.shop, { code: 'ED-102', tagNo: 'TAG-8841', tokenRef: 'tokref-ed102' });
    editTokenRef = (await h.pool.query<{ token_ref: string }>('select token_ref from piece_edits where id = $1', [editId]))
      .rows[0].token_ref;
    editEntryId = await withTransaction(h.pool, async (client) => {
      holdSecrets(client, [EDIT_CODE]);
      const { id } = await appendAudit(client, {
        shopId: h.shop.shopId,
        at: SERVER_NOW,
        actor: owner(),
        kind: 'edit_applied',
        entityId: 'ED-102',
        ref: 'TAG-8841',
        summary: 'Edit ED-102 applied to TAG-8841',
        reason: 'Scale re-checked',
        tokenReference: editTokenRef,
        before: { grossG: 486500 },
        after: { grossG: 486100 },
      });
      return id;
    });
  });

  afterAll(async () => {
    await h?.close();
  });

  describe('AC2: an entry holding a held secret is refused', () => {
    const entry = () => ({
      shopId: h.shop.shopId,
      at: SERVER_NOW,
      actor: owner(),
      kind: 'edit_applied' as const,
      entityId: 'ED-103',
      summary: 'Edit ED-103 applied',
    });
    const entriesFor = async (entityId: string) =>
      (await h.pool.query('select id from audit_entries where shop_id = $1 and entity_id = $2', [h.shop.shopId, entityId]))
        .rowCount;

    it.each([
      ['detail', { detail: `Token ${EDIT_CODE}` }],
      ['summary', { summary: `Edit ED-103 applied with ${EDIT_CODE}` }],
      ['reason', { reason: `owner said ${EDIT_CODE}` }],
      ['ref', { ref: `ref-${EDIT_CODE}` }],
      ['after value', { after: { note: `code ${EDIT_CODE}` } }],
    ])('in the %s: the write throws and the transaction rolls back', async (_field, extra) => {
      await expect(
        withTransaction(h.pool, async (client) => {
          await client.query(`update piece_edits set reason = 'changed in the refused transaction' where shop_id = $1`, [
            h.shop.shopId,
          ]);
          holdSecrets(client, [EDIT_CODE]);
          await appendAudit(client, { ...entry(), ...extra });
        }),
      ).rejects.toThrow('An audit entry must not hold a secret');
      expect(await entriesFor('ED-103')).toBe(0);
      const { rows } = await h.pool.query<{ reason: string }>('select reason from piece_edits where shop_id = $1', [
        h.shop.shopId,
      ]);
      expect(rows.every((r) => r.reason === 'Typo')).toBe(true);
    });

    it('the same entry is written when the flow holds no secret, and held secrets end with the transaction', async () => {
      await withTransaction(h.pool, async (client) => {
        holdSecrets(client, ['999111']);
      });
      // The pool hands the same connection out again: nothing is still held on it.
      await withTransaction(h.pool, (client) => appendAudit(client, { ...entry(), entityId: 'ED-104', detail: 'Token 999111' }));
      expect(await entriesFor('ED-104')).toBe(1);
    });
  });

  it('AC1, AC4: the owner reads the edit entry with its token reference, never the code', async () => {
    const res = await h.asOwner('readAuditEntry', { id: editEntryId });
    expect(res.status).toBe(200);
    const entry = (res.body as { entry: Record<string, unknown> }).entry;
    expect(entry.tokenReference).toBe(editTokenRef);
    expect(JSON.stringify(res.body)).not.toContain(EDIT_CODE);
  });

  it('AC3: no audit entry, logged error or stored notification holds a password or link token', async () => {
    const { rows: audit } = await h.pool.query<{ kind: string; row: string }>(
      'select kind, row_to_json(a)::text as row from audit_entries a where shop_id = $1',
      [h.shop.shopId],
    );
    expect(audit.map((r) => r.kind)).toEqual(
      expect.arrayContaining([
        'sign_in_failed',
        'signed_in',
        'activation_link_sent',
        'password_set',
        'password_reset_requested',
        'password_reset',
        'edit_applied',
      ]),
    );
    const { rows: notes } = await h.pool.query<{ kind: string; row: string }>(
      'select kind, row_to_json(n)::text as row from notifications n where shop_id = $1',
      [h.shop.shopId],
    );
    expect(notes.length).toBeGreaterThan(0);
    const logged = h.logged.map((l) => `${l.message} ${l.err instanceof Error ? `${l.err.message} ${l.err.stack}` : JSON.stringify(l.err)}`);
    for (const secret of secrets) {
      for (const { kind, row } of audit) expect(row.includes(secret), `audit ${kind} holds a secret`).toBe(false);
      for (const { kind, row } of notes) expect(row.includes(secret), `notification ${kind} holds a secret`).toBe(false);
      for (const line of logged) expect(line.includes(secret), 'a logged line holds a secret').toBe(false);
    }
  });
});
