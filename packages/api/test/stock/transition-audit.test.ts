/**
 * Every accepted transition is audited (EP-22-S11): one piece_state_changed entry and one
 * piece_state_transitions row per piece, in the transition's transaction, with actor, server
 * time, before and after from the locked row, reason and the calling operation. The owner reads
 * them on the security log; staff cannot.
 */
import type { Actor } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYSTEM_ACTORS } from '../../src/audit/audit-writer.js';
import { loadShopContext } from '../../src/db/shop-context.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import type { OperationCtx } from '../../src/pipeline/registry.js';
import { type PieceStateChange, updatePieceState } from '../../src/stock/index.js';
import { describeDb } from '../db/db-test-helpers.js';
import { inTransaction } from '../live/live-test-helpers.js';
import { type Harness, newSession, newUser, SERVER_NOW } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import {
  pieceRow,
  type StockHarness,
  seedDraftParcel,
  seedPiece,
  stateAuditOf,
  startStockHarness,
  transitionsOf,
} from './stock-test-helpers.js';

/** Call the transition module directly, as a server operation of another epic does. */
const transition = (h: Harness, by: Actor, change: PieceStateChange, at = SERVER_NOW) =>
  inTransaction(h.pool, async (tx: Tx) => {
    const ctx: OperationCtx = { by, at, shop: await loadShopContext(tx.client, h.shop.shopId) };
    return updatePieceState(tx, ctx, change);
  });

describeDb('transition audit (EP-22-S11)', () => {
  describe('entries and rows', () => {
    let h: StockHarness;
    beforeAll(async () => {
      h = await startStockHarness();
    });
    afterAll(async () => {
      await h?.close();
    });

    it('S11 AC1: Deepak Rao bills TAG-8841; one entry with his name, server time, before in_stock and after billed with the stock-out', async () => {
      await seedPiece(h, 'TAG-8841');
      const res = await h.call('sellPiece', { pieceId: 'TAG-8841' }, { session: h.deepak.session });
      expect(res.status).toBe(200);
      expect(await stateAuditOf(h, 'TAG-8841')).toEqual([
        {
          actor_name: 'Deepak Rao',
          actor_role: 'staff',
          at: SERVER_NOW,
          entity_type: 'piece',
          reason: null,
          reference: res.body.stockOutId,
          detail: JSON.stringify({ operation: 'stock_out' }),
          summary: 'TAG-8841 In stock → Billed (stock_out)',
          before_value: { status: 'in_stock', prevStatus: null },
          after_value: { status: 'billed', prevStatus: null, stockOutId: res.body.stockOutId },
        },
      ]);
      expect(await transitionsOf(h, 'TAG-8841')).toEqual([expect.objectContaining({ actor_name: 'Deepak Rao', at: SERVER_NOW })]);
    });

    it('S11 AC2: releasing BATCH-2026-043 with 9 pieces writes 9 entries, each draft to in_stock, operation parcel_release', async () => {
      const { tags } = await seedDraftParcel(h, 'BATCH-2026-043', 9, 9401);
      const res = await h.call('movePieceState', { pieceIds: tags, to: 'in_stock', operation: 'parcel_release' }, { session: h.session });
      expect(res.status).toBe(200);
      for (const tag of tags) {
        expect(await stateAuditOf(h, tag)).toEqual([
          expect.objectContaining({
            actor_name: 'Rajesh Verma',
            detail: JSON.stringify({ operation: 'parcel_release' }),
            summary: `${tag} Draft → In stock (parcel_release)`,
            before_value: { status: 'draft', prevStatus: null },
            after_value: { status: 'in_stock', prevStatus: null },
          }),
        ]);
      }
    });

    it('S11 AC3: when the audit insert fails after the piece is written, everything rolls back', async () => {
      await seedPiece(h, 'TAG-8850');
      const before = await pieceRow(h, 'TAG-8850');
      // A role the audit table refuses: the piece update and transition row run, then the entry fails.
      const bad = { id: h.userId, name: 'Rajesh Verma', role: 'nobody' } as unknown as Actor;
      await expect(transition(h, bad, { tagNos: ['TAG-8850'], to: 'stopped', reason: 'Loose', operation: 'raise_problem' })).rejects.toMatchObject({
        code: '23514',
      });
      expect(await pieceRow(h, 'TAG-8850')).toEqual(before);
      expect(await transitionsOf(h, 'TAG-8850')).toEqual([]);
      expect(await stateAuditOf(h, 'TAG-8850')).toEqual([]);
    });

    it('S11 rule: a scheduler transition records the System actor', async () => {
      await seedPiece(h, 'TAG-8851', { status: 'with_owner' });
      const by: Actor = { id: h.userId, name: 'Rajesh Verma', role: 'staff' };
      await transition(h, by, {
        tagNos: ['TAG-8851'],
        to: 'in_stock',
        operation: 'scrap_declined',
        actor: { kind: 'system', name: SYSTEM_ACTORS.scheduler },
      });
      expect(await stateAuditOf(h, 'TAG-8851')).toEqual([expect.objectContaining({ actor_name: 'Scheduler', actor_role: 'system' })]);
      const { rows } = await h.pool.query(
        `select t.actor_user_id, t.actor_name from piece_state_transitions t join pieces p on p.id = t.piece_id
          where p.shop_id = $1 and p.tag_no = 'TAG-8851'`,
        [h.shop.shopId],
      );
      expect(rows).toEqual([{ actor_user_id: null, actor_name: 'Scheduler' }]);
    });
  });

  describe('on the security log', () => {
    let h: UsersHarness;
    let staff: string;
    beforeAll(async () => {
      h = await startUsersHarness();
      staff = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Rajesh Verma', role: 'staff' }));
    });
    afterAll(async () => {
      await h?.close();
    });

    it('S11 AC4: Sanjay filters by TAG-8802 and sees in_stock to stopped, then back, each with actor, time and reason', async () => {
      await seedPiece(h, 'TAG-8802');
      const sanjay: Actor = { id: h.ownerId, name: 'Sanjay Seth', role: 'owner' };
      const stoppedAt = new Date('2026-11-21T08:15:00.000Z');
      await transition(h, sanjay, { tagNos: ['TAG-8802'], to: 'stopped', reason: 'Stone loose', operation: 'raise_problem' }, stoppedAt);
      await transition(h, sanjay, { tagNos: ['TAG-8802'], to: 'in_stock', reason: 'Stone reset', operation: 'clear_problem' });
      const list = await h.asOwner('listAuditEntries', { entity: 'TAG-8802' });
      expect(list.status, JSON.stringify(list.body)).toBe(200);
      const items = list.body.items as Array<{ id: string; kind: string; summary: string; actorName: string; at: string }>;
      expect(items.map((i) => [i.kind, i.summary, i.actorName, i.at])).toEqual([
        ['piece_state_changed', 'TAG-8802 Stopped → In stock (clear_problem)', 'Sanjay Seth', SERVER_NOW.toISOString()],
        ['piece_state_changed', 'TAG-8802 In stock → Stopped (raise_problem)', 'Sanjay Seth', stoppedAt.toISOString()],
      ]);
      const reasons = [];
      for (const item of items) {
        const read = await h.asOwner('readAuditEntry', { id: item.id });
        expect(read.status).toBe(200);
        reasons.push((read.body.entry as { reason: string }).reason);
      }
      expect(reasons).toEqual(['Stone reset', 'Stone loose']);
    });

    it('S11 AC5: Rajesh Verma (Staff) is refused the audit log', async () => {
      expect(await h.call('listAuditEntries', { entity: 'TAG-8802' }, { session: staff })).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'Only the owner can read the security log.' },
      });
    });
  });
});
