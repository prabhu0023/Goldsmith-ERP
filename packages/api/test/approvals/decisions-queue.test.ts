/**
 * The owner's Decisions queue and rail badge for memos on approval: a blocking card per memo with a held
 * line, one late card for all overdue memos, and the badge equal to the number of cards.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type ApprovalHarness, giveBack, sendOut, startApprovalHarness, stockTags, TAG_GROSS } from './approval-test-helpers.js';

describeDb('approvals in the Decisions queue', () => {
  let h: ApprovalHarness;
  const queue = async () => (await h.asOwner('readOwnerQueue', {})).body as { cards: Array<Record<string, unknown>>; blockingCount: number; lateCount: number; total: number };
  const decisions = async () => ((await h.asOwner('readRailBadges', {})).body.badges as Record<string, number>).decisions;
  const approvalCards = async () => (await queue()).cards.filter((c) => String(c.kind).startsWith('approval_'));
  beforeAll(async () => {
    h = await startApprovalHarness();
    await stockTags(h, 'TAG-Q1', 'TAG-Q2', 'TAG-Q3', 'TAG-Q4', 'TAG-Q5');
  });
  afterAll(async () => {
    await h?.close();
  });
  it('no memos: no cards and a badge of 0', async () => {
    expect(await queue()).toMatchObject({ cards: [], total: 0 });
    expect(await decisions()).toBe(0);
  });
  it('a memo with a held line gives one blocking card that opens the memo; a second held line on it adds no card', async () => {
    const a = (await sendOut(h, ['TAG-Q1', 'TAG-Q2'])).body.id as string;
    await giveBack(h, a, 'TAG-Q1', '48.6000');
    expect(await approvalCards()).toEqual([
      {
        key: a,
        kind: 'approval_return',
        block: 'blocking',
        title: `${a} · 1 piece came back at a different weight`,
        detail: 'TAG-Q1 · waiting since today',
        note: 'Accept it to put the piece back in stock, or reject it to keep it out with the customer.',
        action: { label: 'Decide', route: 'approval-memo', params: { approvalId: a } },
        problemId: null,
      },
    ]);
    await giveBack(h, a, 'TAG-Q2', '48.7000');
    expect((await approvalCards()).map((c) => c.title)).toEqual([`${a} · 2 pieces came back at a different weight`]);
    const q = await queue();
    expect(JSON.stringify(q.cards)).not.toContain('Meera');
    expect(await decisions()).toBe(q.total);
    expect(q.total).toBe(1);
  });
  it('a second held memo is a second card, and an owner decision removes the card when no line stays held', async () => {
    const b = (await sendOut(h, ['TAG-Q3'])).body.id as string;
    await giveBack(h, b, 'TAG-Q3', '48.6000');
    const q = await queue();
    expect(q.blockingCount).toBe(2);
    expect(await decisions()).toBe(q.total);
    await h.asOwner('ownerDecideApprovalReturn', { approvalId: b, tagNo: 'TAG-Q3', decision: 'accept', note: 'Checked on the owner scale' });
    const after = await queue();
    expect(after.blockingCount).toBe(1);
    expect(await decisions()).toBe(after.total);
  });
  it('overdue memos give one late card naming them, most overdue first; the badge counts the same', async () => {
    const older = (await sendOut(h, ['TAG-Q4'], { dueDate: '2026-11-18' })).body.id as string;
    const newer = (await sendOut(h, ['TAG-Q5'], { dueDate: '2026-11-20' })).body.id as string;
    const cards = (await approvalCards()).filter((c) => c.kind === 'approval_overdue');
    expect(cards).toEqual([
      {
        key: 'approval_overdue',
        kind: 'approval_overdue',
        block: 'late',
        title: '2 memos on approval are past their due date',
        detail: `${older} · 1 piece still out · due 18 Nov 2026 · 3 days over | ${newer} · 1 piece still out · due 20 Nov 2026 · 1 day over`,
        note: 'Open the memo to see which pieces are still out.',
        action: { label: 'See memos', route: 'on-approval', params: {} },
        problemId: null,
      },
    ]);
    const q = await queue();
    expect(q.lateCount).toBe(1);
    expect(q.total).toBe(q.blockingCount + 1);
    expect(await decisions()).toBe(q.total);
  });
  it('a returned overdue memo leaves the late card; staff are refused the queue', async () => {
    await giveBack(h, (await h.pool.query<{ code: string }>(`select code from approvals where shop_id = $1 and due_date = '2026-11-18'`, [h.shop.shopId])).rows[0].code, 'TAG-Q4', TAG_GROSS);
    const q = await queue();
    expect((await approvalCards()).find((c) => c.kind === 'approval_overdue')?.title).toBe('1 memo on approval is past its due date');
    expect(await decisions()).toBe(q.total);
    expect((await h.asStaff('readOwnerQueue', {})).status).toBe(403);
  });
});
