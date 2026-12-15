/**
 * readApproval and listApprovals: the state words with a fixed clock (the shop date is 2026-11-21),
 * the totals, the shop details for the printout, the filters and the keyset paging.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { addLineLead } from '../leads/lead-routing-helpers.js';
import { KARIGAR_REFUSED } from '../leads/lead-test-helpers.js';
import { type ApprovalHarness, giveBack, sendOut, startApprovalHarness, stockTags, TAG_GROSS } from './approval-test-helpers.js';
type Item = { id: string; dueDate: string; state: string; label: string; daysLeft: number; pieceCount: number; settledCount: number; heldCount: number; netG: string; leadId: string | null; customer: { id: string; name: string; phone: string | null }; createdByName: string };
describeDb('readApproval and listApprovals', () => {
  let h: ApprovalHarness;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    h = await startApprovalHarness();
    await h.pool.query(`update shops set name = 'Sri Lakshmi Jewellers', address = '12 Usman Road, Chennai', gstin = '33AAAAA0000A1Z5' where id = $1`, [h.shop.shopId]);
    await stockTags(h, 'TAG-L1', 'TAG-L2', 'TAG-L3', 'TAG-L4', 'TAG-L5', 'TAG-L6');
    await addLineLead(h, 'LD-2026-831', [{ name: 'Ring' }], 'being_worked', h.userId);
    ids.out = (await sendOut(h, ['TAG-L1', 'TAG-L2'], { dueDate: '2026-12-20', note: 'For the wedding' })).body.id as string;
    ids.today = (await sendOut(h, ['TAG-L3'], { dueDate: '2026-11-21', leadId: 'LD-2026-831' })).body.id as string;
    ids.over = (await sendOut(h, ['TAG-L4', 'TAG-L5'], { dueDate: '2026-11-18' })).body.id as string;
    ids.closed = (await sendOut(h, ['TAG-L6'], { dueDate: '2026-12-01' })).body.id as string;
    await giveBack(h, ids.closed, 'TAG-L6', TAG_GROSS);
    await giveBack(h, ids.over, 'TAG-L4', '48.0000');
    await giveBack(h, ids.out, 'TAG-L1', TAG_GROSS);
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = (approvalId: string) => h.asStaff('readApproval', { approvalId });
  const list = (body: Record<string, unknown> = {}) => h.asStaff('listApprovals', body);
  const items = (res: { body: Record<string, unknown> }) => res.body.items as Item[];
  it('reads one memo: shop details, customer, lines with weights and status, totals and the state words', async () => {
    const res = await read(ids.out);
    expect(res.status).toBe(200);
    expect(res.body.approval).toMatchObject({
      id: ids.out,
      shop: { name: 'Sri Lakshmi Jewellers', address: '12 Usman Road, Chennai', gstin: '33AAAAA0000A1Z5' },
      customer: { id: h.customer, name: 'Meera Iyer', phone: '+91 98840 21107' },
      leadId: null,
      dueDate: '2026-12-20',
      note: 'For the wedding',
      createdByName: 'Rajesh Verma',
      status: 'open',
      state: 'partly_settled',
      label: 'Partly settled · 29 days left',
      daysLeft: 29,
      totals: { count: 2, grossG: '97.3000', stoneG: '14.1200', netG: '83.1800' },
    });
    const lines = (res.body.approval as { lines: Array<Record<string, unknown>> }).lines;
    expect(lines[0]).toMatchObject({ position: 1, tagNo: 'TAG-L1', name: 'Piece TAG-L1', purity: '22K', huid: null, grossG: '48.6500', stoneG: '7.0600', netG: '41.5900', status: 'returned', heldGapG: null, soldOn: null });
    expect(lines[0].returnedAt).toEqual(expect.any(String));
    expect(lines[1]).toMatchObject({ tagNo: 'TAG-L2', status: 'out', returnedAt: null });
    expect(JSON.stringify(res.body)).not.toMatch(/amount|price|INR/i);
  });
  it('the state words: out, due today, overdue with a held line, partly settled, closed; an unknown memo is not found', async () => {
    const today = (await read(ids.today)).body.approval as Item & { leadId: string };
    expect(today).toMatchObject({ state: 'out', label: 'Out · due today', daysLeft: 0, leadId: 'LD-2026-831' });
    const over = (await read(ids.over)).body.approval as { state: string; label: string; lines: Array<{ status: string; heldGapG: string; scaleName: string; heldAt: string }> };
    expect(over).toMatchObject({ state: 'overdue', label: 'OVERDUE · 3 days over' });
    expect(over.lines[0]).toMatchObject({ status: 'held', heldGapG: '-0.6500', scaleName: 'Bench balance' });
    expect(over.lines[0].heldAt).toEqual(expect.any(String));
    expect((await read(ids.closed)).body.approval).toMatchObject({ state: 'closed', label: 'Closed', status: 'closed' });
    expect((await read('APR-2026-099')).status).toBe(404);
  });
  it('lists open memos by due date then code, with counts', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(items(res).map((i) => i.id)).toEqual([ids.over, ids.today, ids.out]);
    expect(items(res)[0]).toMatchObject({
      dueDate: '2026-11-18',
      state: 'overdue',
      label: 'OVERDUE · 3 days over',
      daysLeft: -3,
      pieceCount: 2,
      settledCount: 0,
      heldCount: 1,
      netG: '83.1800',
      customer: { id: h.customer, name: 'Meera Iyer', phone: '+91 98840 21107' },
      createdByName: 'Rajesh Verma',
    });
    expect(items(res)[2]).toMatchObject({ pieceCount: 2, settledCount: 1, heldCount: 0, state: 'partly_settled' });
    expect(res.body.nextCursor).toBeNull();
  });
  it('filters by status, lead and customer', async () => {
    expect(items(await list({ status: 'closed' })).map((i) => i.id)).toEqual([ids.closed]);
    expect(items(await list({ status: 'all' })).map((i) => i.id)).toEqual([ids.over, ids.today, ids.closed, ids.out]);
    expect(items(await list({ leadId: 'LD-2026-831' })).map((i) => i.id)).toEqual([ids.today]);
    const other = await addCustomer(h, { name: 'Anita Rao', phone: null });
    expect(items(await list({ customerId: other.code }))).toEqual([]);
    expect(items(await list({ customerId: h.customer, status: 'all' }))).toHaveLength(4);
  });
  it('pages with a cursor and refuses a cursor it cannot read', async () => {
    const first = await list({ pageSize: 2 });
    expect(items(first).map((i) => i.id)).toEqual([ids.over, ids.today]);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    const second = await list({ pageSize: 2, cursor: first.body.nextCursor });
    expect(items(second).map((i) => i.id)).toEqual([ids.out]);
    expect(second.body.nextCursor).toBeNull();
    expect((await list({ cursor: 'not-a-cursor' })).status).toBe(400);
  });
  it('a karigar reads and lists nothing', async () => {
    expect(await h.call('listApprovals', {}, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    expect(await h.call('readApproval', { approvalId: ids.out }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
  });
});
