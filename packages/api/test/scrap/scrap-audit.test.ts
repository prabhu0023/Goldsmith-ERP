/**
 * Scrap audit (EP-27-S11): scrap_marked and scrap_declined entries with the story's summaries,
 * before and after, and the ledger code; none is written when the decision rolls back; the
 * "scrap" group of the owner's log with entity TAG-7701 lists the kinds newest first and staff
 * cannot read it. Integer units of 0.0001 g throughout.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import type { StockOutHarness } from '../stock/stock-out-test-helpers.js';
import { refused } from '../stock/stock-test-helpers.js';
import { type MutableClock, mutableClock } from '../support/test-clock.js';
import {
  addScrapPiece,
  auditOfKind,
  declineOn,
  NET_UNITS,
  outboxCount,
  ownerScrapOn,
  POOL_UNITS,
  recoveredEntries,
  requestScrapOn,
  scrapRows,
  startScrapHarness,
} from './scrap-test-helpers.js';
const REASON = '108 days unsold. Melt and remake in a lighter style.';
describeDb('scrap audit entries (EP-27-S11)', () => {
  let h: StockOutHarness;
  let clock: MutableClock;
  beforeAll(async () => {
    clock = mutableClock(SERVER_NOW);
    h = await startScrapHarness({ clock });
  });
  afterAll(async () => {
    await h?.close();
  });
  const minute = () => clock.advance(60_000);
  it('S11 AC3: a declined request writes scrap_declined with the request reason, before with_owner and after in_stock', async () => {
    await addScrapPiece(h, 'TAG-7701');
    expect((await requestScrapOn(h, 'TAG-7701', REASON)).status).toBe(200);
    minute();
    expect(await declineOn(h, 'SR-001')).toEqual({ status: 200, body: { ok: true } });
    expect(await auditOfKind(h, 'scrap_declined')).toEqual([
      {
        actor_id: h.ownerId,
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        entity_type: 'scrap_request',
        entity_id: 'SR-001',
        reference: 'TAG-7701',
        summary: 'Scrap request for TAG-7701 declined',
        reason: REASON,
        before_value: { status: 'with_owner' },
        after_value: { status: 'in_stock' },
      },
    ]);
    // The piece's own move back is written by the transition module.
    const moves = await h.pool.query(`select summary from audit_entries where shop_id = $1 and kind = 'piece_state_changed' and entity_id = 'TAG-7701' order by at, id`, [h.shop.shopId]);
    expect(moves.rows.map((r) => r.summary)).toEqual(['TAG-7701 In stock → With the owner (scrap_requested)', 'TAG-7701 With the owner → In stock (scrap_declined)']);
  });
  it('S11 AC2: a scrapped request writes scrap_marked with the pool before and after in units and the ledger code', async () => {
    minute();
    expect(await requestScrapOn(h, 'TAG-7701', REASON)).toEqual({ status: 200, body: { ok: true, id: 'SR-002' } });
    minute();
    expect(await ownerScrapOn(h, 'SR-002')).toEqual({ status: 200, body: { ok: true } });
    const [recovered] = await recoveredEntries(h);
    expect(await auditOfKind(h, 'scrap_marked')).toEqual([
      {
        actor_id: h.ownerId,
        actor_name: 'Sanjay Seth',
        actor_role: 'owner',
        entity_type: 'scrap_request',
        entity_id: 'SR-002',
        reference: 'TAG-7701',
        summary: 'TAG-7701 marked as scrap · 78.4000 g back in the pool',
        reason: null,
        before_value: { status: 'with_owner', balanceG: POOL_UNITS },
        after_value: { status: 'scrapped', balanceG: POOL_UNITS + NET_UNITS, netG: NET_UNITS, poolEntry: recovered.code },
      },
    ]);
    const detail = await h.pool.query(`select detail from audit_entries where shop_id = $1 and kind = 'scrap_marked'`, [h.shop.shopId]);
    expect(detail.rows[0].detail).toBe(`Asked by Rajesh Verma: ${REASON}`);
    expect((await scrapRows(h, 'TAG-7701')).find((r) => r.code === 'SR-002')?.pool_entry_code).toBe(recovered.code);
  });
  it('S11 AC4: a rolled-back decision leaves no scrap entry', async () => {
    await addScrapPiece(h, 'TAG-ZERO');
    await h.pool.query(`update pieces set stone_units = gross_units where shop_id = $1 and tag_no = 'TAG-ZERO'`, [h.shop.shopId]);
    minute();
    expect((await requestScrapOn(h, 'TAG-ZERO', REASON)).status).toBe(200);
    const marked = (await auditOfKind(h, 'scrap_marked')).length;
    const declined = (await auditOfKind(h, 'scrap_declined')).length;
    const all = await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId]);
    const outbox = await outboxCount(h);
    expect(await ownerScrapOn(h, 'SR-003')).toEqual(refused('TAG-ZERO has no gold weight to put back in the pool.'));
    expect((await auditOfKind(h, 'scrap_marked')).length).toBe(marked);
    expect((await auditOfKind(h, 'scrap_declined')).length).toBe(declined);
    expect((await h.pool.query('select count(*)::int as n from audit_entries where shop_id = $1', [h.shop.shopId])).rows[0].n).toBe(all.rows[0].n);
    expect(await outboxCount(h)).toBe(outbox);
  });
  it('S11 AC5: the Scrap group with entity TAG-7701 lists the three kinds newest first; staff and a karigar are refused', async () => {
    const res = await h.call('listAuditEntries', { group: 'scrap', entity: 'TAG-7701' }, { session: h.owner });
    expect(res.status).toBe(200);
    const items = res.body.items as { kind: string; entityId: string; ref: string }[];
    expect(items.map((i) => i.kind)).toEqual(['scrap_marked', 'scrap_requested', 'scrap_declined', 'scrap_requested']);
    expect(items.map((i) => i.entityId)).toEqual(['SR-002', 'SR-002', 'SR-001', 'SR-001']);
    expect(new Set(items.map((i) => i.ref))).toEqual(new Set(['TAG-7701']));
    for (const session of [h.session, h.karigar.session]) {
      expect((await h.call('listAuditEntries', { group: 'scrap', entity: 'TAG-7701' }, { session })).status).toBe(403);
    }
  });
});
