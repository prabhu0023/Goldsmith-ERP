/**
 * Fixtures for the On approval screen tests: memo rows and records as the server answers them, and a
 * query cache whose reads were answered before the screen renders. Tests only.
 */
import { createQueryClient, type QueryDef } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { myLastScaleQuery, scalesQuery } from '../parcels/scale-queries';
import type { ApprovalLine, ApprovalRecord, ApprovalRow } from './approval-queries';
export const CUSTOMER = { id: 'CU-001', name: 'Meera Nair', phone: '9876500011' };
export function row(id: string, over: Partial<ApprovalRow> = {}): ApprovalRow {
  return {
    id,
    customer: CUSTOMER,
    leadId: null,
    createdAt: '2026-10-01T05:00:00.000Z',
    dueDate: '2026-10-08',
    status: 'open',
    state: 'out',
    label: 'Out · 7 days left',
    daysLeft: 7,
    pieceCount: 3,
    settledCount: 0,
    heldCount: 0,
    netG: '120.5000',
    createdByName: 'Rajesh Verma',
    ...over,
  };
}
export function line(position: number, over: Partial<ApprovalLine> = {}): ApprovalLine {
  return {
    position,
    tagNo: `TAG-${8840 + position}`,
    name: position === 1 ? 'Antique Kundan Choker' : 'Floral Polki Bangles',
    purity: '22K',
    huid: null,
    grossG: '48.6500',
    stoneG: '7.0600',
    netG: '41.5900',
    status: 'out',
    heldGapG: null,
    heldAt: null,
    returnedAt: null,
    scaleName: null,
    decision: null,
    decisionNote: null,
    soldOn: null,
    ...over,
  };
}
export function record(over: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: 'APR-2026-001',
    shop: { name: 'Jai Gulab Dev', address: '12 Sarafa Bazaar, Indore', gstin: '23ABCDE1234F1Z5' },
    customer: CUSTOMER,
    leadId: null,
    dueDate: '2026-10-08',
    note: null,
    createdByName: 'Rajesh Verma',
    createdAt: '2026-10-01T05:00:00.000Z',
    status: 'open',
    state: 'out',
    label: 'Out · 7 days left',
    daysLeft: 7,
    lines: [line(1), line(2, { tagNo: 'TAG-9040', grossG: '13.2000', stoneG: '0.6000', netG: '12.6000' })],
    totals: { count: 2, grossG: '61.8500', stoneG: '7.6600', netG: '54.1900' },
    ...over,
  };
}
const SCALES = [
  { id: 'SC-BENCH', name: 'Bench balance', readabilityUnits: 1, readabilityG: '', capacityUnits: 6_000_000, capacityG: '', status: 'active', counterKey: null, version: 1 },
];
/** A cache holding the reads a screen needs, each answered once. */
export async function cacheWith(reads: readonly { def: QueryDef; answer: unknown }[]) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listScales', () => ok({ ok: true, items: SCALES, nextCursor: null, pageSize: 200 }));
  fake.on('readMyLastScale', () => ok({ ok: true, scaleId: null }));
  for (const r of reads) fake.on(r.def.op, () => ok(r.answer));
  for (const def of [scalesQuery, myLastScaleQuery, ...reads.map((r) => r.def)]) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake };
}
export const page = (items: unknown[]) => ({ ok: true, items, nextCursor: null, pageSize: 25 });
