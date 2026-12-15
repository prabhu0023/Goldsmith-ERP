/**
 * A piece that comes back on approval at a different weight tells the owners once (approval_return_mismatch,
 * no customer name) and schedules one reminder 60 minutes later.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { type ApprovalHarness, giveBack, refusedWith, APPROVAL_MESSAGES, sendOut, startApprovalHarness, stockTags, TAG_GROSS } from './approval-test-helpers.js';

describeDb('approval return mismatch notice', () => {
  let h: ApprovalHarness;
  let code = '';
  const notices = async (kind: string) =>
    (
      await h.pool.query<{ recipient: string; role: string; channel: string; source_key: string; entity_type: string; entity_id: string; variables: Record<string, unknown> }>(
        `select n.recipient_user_id as recipient, u.role, n.channel, n.source_key, n.entity_type, n.entity_id, n.variables
           from notifications n join users u on u.shop_id = n.shop_id and u.id = n.recipient_user_id
          where n.shop_id = $1 and n.kind = $2 order by n.created_at, n.channel, n.variables->>'tagNo'`,
        [h.shop.shopId, kind],
      )
    ).rows;
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-M1', 'TAG-M2', 'TAG-M3');
    code = (await sendOut(h, ['TAG-M1', 'TAG-M2', 'TAG-M3'])).body.id as string;
  });
  afterAll(async () => {
    await h?.close();
  });
  it('a mismatched return creates one owner notice with the template text and none for staff', async () => {
    expect((await giveBack(h, code, 'TAG-M1', '48.6000')).body).toMatchObject({ outcome: 'held' });
    const rows = await notices('approval_return_mismatch');
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.role === 'owner')).toBe(true);
    const app = rows.filter((r) => r.channel === 'app');
    expect(app).toHaveLength(1);
    expect(app[0]).toMatchObject({ entity_type: 'approval', entity_id: code });
    expect(app[0].variables).toEqual({ tagNo: 'TAG-M1', memoId: code, gapMg: 500, direction: 'short' });
    expect(JSON.stringify(app[0].variables)).not.toContain('Meera');
    const list = await h.asOwner('listMyNotifications', {});
    expect(list.body.items).toEqual([
      expect.objectContaining({ kind: 'approval_return_mismatch', text: `TAG-M1 came back on ${code} with a different weight · 50 mg short`, route: 'approval-memo' }),
    ]);
    expect(((await h.asStaff('listMyNotifications', {})).body.items as unknown[]).length).toBe(0);
  });
  it('a heavier return reads over', async () => {
    await giveBack(h, code, 'TAG-M2', '48.7000');
    const app = (await notices('approval_return_mismatch')).filter((r) => r.channel === 'app');
    expect(app.map((r) => r.variables.direction)).toEqual(['short', 'over']);
  });
  it('a second weighing of the same held line is refused and creates no second notice', async () => {
    const before = (await notices('approval_return_mismatch')).length;
    expect(await giveBack(h, code, 'TAG-M1', '48.6000')).toEqual(refusedWith(APPROVAL_MESSAGES.heldWaiting('TAG-M1')));
    expect((await notices('approval_return_mismatch')).length).toBe(before);
  });
  it('a matching return creates no notice', async () => {
    const before = (await notices('approval_return_mismatch')).length;
    await giveBack(h, code, 'TAG-M3', TAG_GROSS);
    expect((await notices('approval_return_mismatch')).length).toBe(before);
  });
  it('the reminder job row is scheduled 60 minutes ahead, once per held line', async () => {
    const { rows } = await h.pool.query<{ run_key: string; due_at: Date; status: string; idempotency_key: string; max_attempts: number; payload: { approvalPieceId: string } }>(
      `select run_key, due_at, status, idempotency_key, max_attempts, payload from pending_jobs
        where shop_id = $1 and job_name = 'approval-return-reminder' order by idempotency_key`,
      [h.shop.shopId],
    );
    expect(rows.map((r) => r.idempotency_key)).toEqual([`${code}:TAG-M1:remind`, `${code}:TAG-M2:remind`]);
    for (const r of rows) {
      expect(r.status).toBe('pending');
      expect(r.max_attempts).toBe(3);
      expect(r.due_at).toEqual(new Date(SERVER_NOW.getTime() + 60 * 60_000));
      expect(r.payload.approvalPieceId).toBe(r.run_key);
    }
  });
});
