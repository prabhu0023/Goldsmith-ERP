/**
 * The one-hour reminder: 60 minutes after a held return the owner gets one more notice if the line is
 * still held. An owner decision before then, or a second tick, sends nothing more.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { approvalReturnReminderJob } from '../../src/approvals/return-reminder-job.js';
import { describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock, runsOf } from '../jobs/job-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { type ApprovalHarness, auditEntries, giveBack, sendOut, startApprovalHarness, stockTags } from './approval-test-helpers.js';

const MIN = 60_000;

describeDb('approval return reminder job', () => {
  let h: ApprovalHarness;
  let code = '';
  const reminders = async () =>
    (
      await h.pool.query<{ role: string; channel: string; variables: Record<string, unknown>; created_at: Date }>(
        `select u.role, n.channel, n.variables, n.created_at from notifications n
           join users u on u.shop_id = n.shop_id and u.id = n.recipient_user_id
          where n.shop_id = $1 and n.kind = 'approval_return_reminder' and n.channel = 'app'`,
        [h.shop.shopId],
      )
    ).rows;
  const remindedAt = async (tag: string) =>
    (
      await h.pool.query<{ reminded_at: Date | null }>(
        `select ap.reminded_at from approval_pieces ap join pieces p on p.id = ap.piece_id where ap.shop_id = $1 and p.tag_no = $2`,
        [h.shop.shopId, tag],
      )
    ).rows[0].reminded_at;
  const scheduler = (clock: ReturnType<typeof manualClock>) => makeScheduler(h.pool, clock, h.shop, [approvalReturnReminderJob]);
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-V1', 'TAG-V2', 'TAG-V3');
    code = (await sendOut(h, ['TAG-V1', 'TAG-V2', 'TAG-V3'])).body.id as string;
    await giveBack(h, code, 'TAG-V1', '48.6000');
    await giveBack(h, code, 'TAG-V2', '48.7000');
    await h.asOwner('ownerDecideApprovalReturn', { approvalId: code, tagNo: 'TAG-V2', decision: 'accept', note: 'Checked on the owner scale' });
  });
  afterAll(async () => {
    await h?.close();
  });
  it('before 60 minutes nothing is sent; at 60 minutes a held line gets one reminder and reminded_at is set', async () => {
    const clock = manualClock(new Date(SERVER_NOW.getTime() + 59 * MIN));
    const s = scheduler(clock);
    await s.tick();
    expect(await reminders()).toEqual([]);
    clock.set(new Date(SERVER_NOW.getTime() + 60 * MIN));
    await s.tick();
    const rows = await reminders();
    expect(rows).toEqual([expect.objectContaining({ role: 'owner', variables: { tagNo: 'TAG-V1', memoId: code } })]);
    expect(await remindedAt('TAG-V1')).toEqual(new Date(SERVER_NOW.getTime() + 60 * MIN));
    const list = await h.asOwner('listMyNotifications', {});
    expect((list.body.items as Array<{ kind: string; text: string }>).find((i) => i.kind === 'approval_return_reminder')?.text).toBe(
      `TAG-V1 on ${code} is still waiting for your decision`,
    );
  });
  it('an owner decision before the reminder means no reminder', async () => {
    expect(await remindedAt('TAG-V2')).toBeNull();
    expect((await reminders()).filter((r) => r.variables.tagNo === 'TAG-V2')).toEqual([]);
  });
  it('the next tick sends nothing again, and the job audits as the System actor', async () => {
    const clock = manualClock(new Date(SERVER_NOW.getTime() + 180 * MIN));
    await scheduler(clock).tick();
    expect(await reminders()).toHaveLength(1);
    expect(await runsOf(h.pool, h.shop, 'approval-return-reminder')).toHaveLength(2);
    expect(await auditEntries(h, 'approval_return_reminded')).toEqual([
      expect.objectContaining({ entity_type: 'approval', entity_id: code, reference: code, actor_name: 'System (approval reminder)' }),
    ]);
  });
  it('a line the owner rejected before the hour is not reminded', async () => {
    await stockTags(h, 'TAG-V4');
    const memo = (await sendOut(h, ['TAG-V4'])).body.id as string;
    await giveBack(h, memo, 'TAG-V4', '48.6000');
    await h.asOwner('ownerDecideApprovalReturn', { approvalId: memo, tagNo: 'TAG-V4', decision: 'reject', note: 'Weigh it again' });
    await scheduler(manualClock(new Date(SERVER_NOW.getTime() + 240 * MIN))).tick();
    expect(await remindedAt('TAG-V4')).toBeNull();
    expect(await reminders()).toHaveLength(1);
  });
  it('a line the owner rejected and that is held again gets a new notice and its own reminder', async () => {
    await stockTags(h, 'TAG-V5');
    const memo = (await sendOut(h, ['TAG-V5'])).body.id as string;
    const notices = async () =>
      (
        await h.pool.query(`select 1 from notifications where shop_id = $1 and kind = 'approval_return_mismatch' and channel = 'app' and variables->>'memoId' = $2`, [h.shop.shopId, memo])
      ).rows.length;
    await giveBack(h, memo, 'TAG-V5', '48.6000');
    await h.asOwner('ownerDecideApprovalReturn', { approvalId: memo, tagNo: 'TAG-V5', decision: 'reject', note: 'Weigh it again' });
    await giveBack(h, memo, 'TAG-V5', '48.7000');
    expect(await notices()).toBe(2);
    const before = (await reminders()).length;
    await scheduler(manualClock(new Date(SERVER_NOW.getTime() + 300 * MIN))).tick();
    expect((await reminders()).filter((r) => r.variables.memoId === memo)).toHaveLength(1);
    expect((await reminders()).length).toBe(before + 1);
    expect(await remindedAt('TAG-V5')).not.toBeNull();
  });
  it('a second hold is reminded even when the notice of the first hold no longer exists', async () => {
    await stockTags(h, 'TAG-V6');
    const memo = (await sendOut(h, ['TAG-V6'])).body.id as string;
    await giveBack(h, memo, 'TAG-V6', '48.6000');
    await h.asOwner('ownerDecideApprovalReturn', { approvalId: memo, tagNo: 'TAG-V6', decision: 'reject', note: 'Weigh it again' });
    await h.pool.query(`delete from notifications where shop_id = $1 and source_key like 'approval:%:mismatch%'`, [h.shop.shopId]);
    const before = (await reminders()).length;
    await giveBack(h, memo, 'TAG-V6', '48.7000');
    await scheduler(manualClock(new Date(SERVER_NOW.getTime() + 600 * MIN))).tick();
    expect((await reminders()).length).toBe(before + 1);
    expect(await remindedAt('TAG-V6')).not.toBeNull();
  });
});
