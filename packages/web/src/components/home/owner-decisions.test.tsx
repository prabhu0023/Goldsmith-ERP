import { prototypeScreens } from '@prototype';
import { approvalOverdueCard, approvalReturnCard, OWNER_QUEUE_KINDS, railBadgeCounts, SETTING_DEFAULTS, SETTING_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it, vi } from 'vitest';
import { canOpenRoute, isRouteId, landingRoute } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { createConnectionStore } from '../../query/connection';
import { connectLiveBridge } from '../../query/live-bridge';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fail, fakeApi, fakeLive, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { railBadgesFrom } from '../../shell/rail-badges';
import { renderAs } from '../../test-support/render-as';
import { clearProblemAction } from '../problems/problem-queries';
import { settingsQuery, setSettingAction } from '../settings/settings-queries';
import { ChannelsField, LeadHoursField } from '../settings/ShopRules';
import type { SaveHandle } from '../settings/ShopRules';
import { jobTrackerQuery } from '../jobs/job-queries';
import {
  ageingAlertQuery,
  goldLocationsQuery,
  karigarsWorstFirstQuery,
  lateLeadsQuery,
  leadsWeekQuery,
  openLeadsQuery,
  ownerQueueQuery,
  type OwnerQueueCard,
  salesQuery,
  wentThroughQuery,
} from './decisions-queries';
import { shopWeek } from './decision-figures';
import { OwnerDecisions } from './OwnerDecisions';
import { TILE_TARGETS } from './OwnerSnapshot';

/** A route is "wired" for the Push and Melt buttons only when a test says so (S11 AC3). */
const wiring = vi.hoisted(() => ({ wired: new Set<string>() }));
vi.mock('../registry', () => ({ isWiredRoute: (id: string) => wiring.wired.has(id) }));
const realRegistry = () => vi.importActual<typeof import('../registry')>('../registry');

const card = (over: Partial<OwnerQueueCard> & Pick<OwnerQueueCard, 'key' | 'kind' | 'title'>): OwnerQueueCard => ({
  block: 'blocking',
  detail: '',
  note: null,
  action: { label: 'Open it', route: 'parcel-clear', params: {} },
  problemId: null,
  ...over,
});

const mismatch = card({
  key: 'BATCH-2026-044',
  kind: 'parcel_mismatch',
  title: 'BATCH-2026-044 will not weigh up · 138 mg short',
  detail: 'Mahesh Soni · 12 pieces frozen · 447.1620 g vs 447.3000 g expected · submitted 09:12',
  note: 'His last six parcels averaged 31 mg. Staff cannot release this one, only you can.',
  action: { label: 'Open it', route: 'parcel-clear', params: { parcelId: 'BATCH-2026-044' } },
});
const problem = card({
  key: 'PR-101',
  kind: 'problem',
  title: 'Vijay Kumar stopped his own job MO-2026-118',
  detail: '“Two kemp stones cracked while setting. I need a replacement before I can finish.”',
  note: 'Raised from the bench 08:40 · due today · a karigar can stop the line too',
  action: { label: 'Open it', route: 'karigars', params: { karigarId: 'KG-02' } },
  problemId: 'pr-uuid-101',
});
const edits = card({
  key: 'edits',
  kind: 'edits',
  title: '2 edits proposed on tags in stock',
  detail: 'Rajesh wants 40 mg off TAG-8841 · Deepak wants the stone count changed on TAG-9012',
  note: 'You read the change, a token comes to your WhatsApp, and you apply it. Staff never touch the field.',
  action: { label: 'Read them', route: 'edit-apply', params: {} },
});
const scrap = card({
  key: 'scrap',
  kind: 'scrap',
  title: '1 piece to be marked as scrap',
  detail: 'Temple Nakshi Haram · 108 days unsold · 78.4000 g pure gold · asked by Rajesh',
  note: 'Marking it scrap closes the piece and puts its gold back in the metal pool to issue again.',
  action: { label: 'Decide', route: 'scrap-decision', params: {} },
});
const lateLeads = card({
  key: 'late_leads',
  kind: 'late_leads',
  block: 'late',
  title: '2 leads nobody has opened for over 8 hours',
  detail: 'Sharma wedding enquiry (11 h) · bulk chain order from Erode (9 h)',
  action: { label: 'See leads', route: 'leads', params: {} },
});
const overdue = card({
  key: 'overdue_jobs',
  kind: 'overdue_jobs',
  block: 'late',
  title: '2 karigar jobs past their agreed date',
  detail: 'Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically',
  action: { label: 'See tracker', route: 'job-tracker', params: {} },
});

const heldReturn = card({
  key: 'APR-2026-001',
  kind: 'approval_return',
  ...approvalReturnCard({ code: 'APR-2026-001', tags: ['TAG-8841'], daysHeld: 0 }),
  action: { label: 'Decide', route: 'approval-memo', params: { approvalId: 'APR-2026-001' } },
});
const overdueMemos = card({
  key: 'approval_overdue',
  kind: 'approval_overdue',
  block: 'late',
  ...approvalOverdueCard(1, [{ code: 'APR-2026-002', pieceCount: 2, dueDate: '2026-11-20', daysOver: 2 }]),
  action: { label: 'See memos', route: 'on-approval', params: {} },
});
const queueOf = (cards: OwnerQueueCard[]) => {
  const blockingCount = cards.filter((c) => c.block === 'blocking').length;
  const lateCount = cards.length - blockingCount;
  return ok({ ok: true, cards, blockingCount, lateCount, total: blockingCount + lateCount });
};
const wentThrough = (over: Record<string, unknown> = {}) =>
  ok({
    ok: true,
    date: '2026-10-02',
    parcels: { count: 3, pieceCount: 35, pureGoldG: '1284.0000', codes: ['BATCH-2026-046', 'BATCH-2026-047', 'BATCH-2026-048'] },
    piecesOut: 11,
    piecesOutGoldG: '212.4000',
    wishesSent: 0,
    ...over,
  });
const gold = (over: Record<string, unknown> = {}) =>
  ok({
    ok: true,
    floor: { pieceCount: 42, pureGoldG: '1847.2000' },
    withKarigars: { goldG: '612.0000', openJobs: 7, pastDateJobs: 2 },
    pool: { balanceG: '1250.5000' },
    outToday: { pieceCount: 11, pureGoldG: '212.4000' },
    ...over,
  });
const over1 = {
  id: 'KG-02',
  name: 'Mahesh Soni',
  specialties: ['Kundan', 'Polki'],
  openJobs: 3,
  metalLossBp: 142,
  wastageBp: 80,
  daysLate: 3,
};
const karigars = (over: Record<string, unknown> = {}) =>
  ok({
    ok: true,
    total: 9,
    unmeasured: 1,
    over: [over1],
    inside: [
      { id: 'KG-01', name: 'Lakshmi Devi' },
      { id: 'KG-03', name: 'Vijay Kumar' },
    ],
    ...over,
  });
const alert = ok({
  ok: true,
  alert: {
    thresholdDays: 90,
    pieceCount: 6,
    pureGoldG: '196.4000',
    mostlyStyle: 'Temple',
    oldestDays: 108,
    pieceIds: ['TAG-1', 'TAG-2'],
    title: '196.4000 g of gold has not moved in 90 days',
    detail: '6 pieces, mostly Temple style · tied up on the floor · oldest is 108 days',
    actions: [
      { kind: 'push', label: 'Push on WhatsApp', route: 'broadcast', params: { pieceIds: 'TAG-1,TAG-2' } },
      { kind: 'melt', label: 'Melt and remake', route: 'scrap-decision', params: { pick: 'aged' } },
    ],
  },
});
const noAlert = ok({ ok: true, alert: null });
/** The tile tests' server clock: Wednesday 7 October 2026, 10:00 in Asia/Kolkata. The week is Monday 5 to Sunday 11. */
const TILE_NOW = '2026-10-07T04:30:00.000Z';
const TILE_WEEK = shopWeek(Date.parse(TILE_NOW));
const sale = (id: string, at: string, pieceCount: number) => ({
  id,
  at,
  sellerName: 'Rajesh',
  actorName: 'Rajesh',
  reference: id,
  invoiceNo: `INV-${id}`,
  pieceCount,
  pureGoldG: '10.0000',
  leadId: null,
  customerId: null,
});
/** Three pieces and two pieces this week (the newest first), then nine pieces the week before. */
const stockOuts = (items = [sale('S3', '2026-10-06T06:00:00.000Z', 3), sale('S2', '2026-10-05T05:00:00.000Z', 2), sale('S1', '2026-10-02T05:00:00.000Z', 9)], nextCursor: string | null = null) =>
  ok({ ok: true, items, nextCursor, pageSize: 200 });
const leadRow = (leadId: string, state: string) => ({
  leadId,
  title: `Lead ${leadId}`,
  source: 'whatsapp',
  state,
  confidence: 'clean',
  arrivedAt: '2026-10-06T05:00:00.000Z',
  takenByName: null,
  takenAt: null,
  ageLabel: 'arrived 1 day ago',
  sla: null,
  version: 1,
});
/** Two leads nobody has looked at, one opened and two being worked: three wait for a reply. */
const leadsWorked = (over: Record<string, unknown> = {}) =>
  ok({
    ok: true,
    items: [leadRow('LD-10', 'opened'), leadRow('LD-11', 'being_worked'), leadRow('LD-12', 'being_worked')],
    nextCursor: null,
    pageSize: 200,
    counts: { glance: 2, worked: 3, all: 40 },
    ...over,
  });
const lateLeadsRead = (count = 1) => ok({ ok: true, count, sentence: count ? `${count} late` : null, items: [] });
const entry = (kind: string, entityId: string | null) => ({
  id: `${kind}-${entityId}`,
  at: '2026-10-06T06:00:00.000Z',
  atLocal: '2026-10-06T11:30:00.000+05:30',
  kind,
  entityType: 'lead',
  entityId,
  ref: entityId,
  actorId: null,
  actorName: 'Rajesh',
  actorRole: 'staff',
  summary: null,
  tokenUsed: false,
});
/** Two leads won (one sold, one sent to a karigar), one lost, and one that was not an order. */
const auditEntries = (items = [entry('lead_lost', 'LD-3'), entry('lead_not_an_order', 'LD-4'), entry('line_routed_make', 'LD-2'), entry('lead_sold_from_stock', 'LD-1')], nextCursor: string | null = null) =>
  ok({ ok: true, items, nextCursor, pageSize: 200 });
const job = (id: string, agreedDate: string | null, overdueDays = 0) => ({
  id,
  title: `Job ${id}`,
  karigar: { id: 'KG-02', name: 'Mahesh Soni' },
  qty: 1,
  status: 'on_bench',
  agreedDate,
  overdueDays,
  stopped: false,
  version: 1,
  leadId: null,
});
const emptyLanes = { sent: [], accepted: [], on_bench: [], ready: [] };
/** Jobs due Tue 6 (1 day late), Wed 7 (today) and Fri 9, and one due Thu 1 (6 days late, before the week). */
const tracker = (over: Record<string, unknown> = {}) => {
  const lateTue = job('MO-1', '2026-10-06', 1);
  const lateOld = job('MO-2', '2026-10-01', 6);
  return ok({
    ok: true,
    lanes: { ...emptyLanes, on_bench: [lateTue, job('MO-3', '2026-10-07')], accepted: [lateOld, job('MO-4', '2026-10-09')] },
    overdue: [lateOld, lateTue],
    total: 4,
    ...over,
  });
};
const settingsRead = (over: Partial<typeof SETTING_DEFAULTS> = {}, version = 1) =>
  ok({
    ok: true,
    settings: { ...SETTING_DEFAULTS, ...over },
    leadSlaCounting: 'clock_hours',
    version,
    updatedAt: null,
    updatedBy: null,
    location: { name: 'Main shop' },
  });

type Answer = ReturnType<typeof ok>;
interface Answers {
  queue?: Answer;
  went?: Answer;
  gold?: Answer;
  karigars?: Answer;
  ageing?: Answer;
  sales?: Answer;
  openLeads?: Answer;
  lateLeads?: Answer;
  audit?: Answer;
  jobs?: Answer;
  settings?: Answer;
  badges?: Answer;
}
/** The full screen's reads, answered. */
const full = (over: Answers = {}): Answers => ({
  queue: queueOf([mismatch, problem, edits, scrap, lateLeads, overdue]),
  went: wentThrough(),
  gold: gold(),
  karigars: karigars(),
  ageing: noAlert,
  sales: stockOuts(),
  openLeads: leadsWorked(),
  lateLeads: lateLeadsRead(),
  audit: auditEntries(),
  jobs: tracker(),
  settings: settingsRead(),
  ...over,
});

/** A cache whose reads of the screen were answered before it renders. */
async function seeded(answers: Answers) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  const reads: [string, Answer | undefined, ReturnType<typeof defineQuery>][] = [
    ['readOwnerQueue', answers.queue, ownerQueueQuery],
    ['readWentThroughToday', answers.went, wentThroughQuery],
    ['readGoldLocations', answers.gold, goldLocationsQuery],
    ['listKarigarsWorstFirst', answers.karigars, karigarsWorstFirstQuery],
    ['readAgeingAlert', answers.ageing, ageingAlertQuery],
    ['listStockOuts', answers.sales, salesQuery],
    ['listLeads', answers.openLeads, openLeadsQuery],
    ['readLateLeads', answers.lateLeads, lateLeadsQuery],
    ['listAuditEntries', answers.audit, leadsWeekQuery(TILE_WEEK.start, TILE_WEEK.end)],
    ['readJobTracker', answers.jobs, jobTrackerQuery()],
    ['readSettings', answers.settings, settingsQuery],
    ['readRailBadges', answers.badges, defineQuery({ op: 'readRailBadges', input: {} })],
  ];
  for (const [op, answer, query] of reads) {
    if (!answer) continue;
    fake.on(op, () => answer);
    queries.subscribe(query, () => {});
  }
  await flush();
  return { fake, clock, queries };
}

const screen = (queries: Awaited<ReturnType<typeof seeded>>['queries'], extra: Parameters<typeof renderAs>[3] = {}) =>
  renderAs('Sanjay Seth', 'owner', <OwnerDecisions />, { queries, ...extra });

/** The server clock at `iso` while the page renders (the session gives the offset, the device clock the elapsed time). */
const clockAt = (iso: string) => {
  let calls = 0;
  const sessionAt = Date.parse('2026-10-01T18:40:00.000Z');
  return () => (calls++ === 0 ? 0 : Date.parse(iso) - sessionAt);
};

const handle = (over: Partial<SaveHandle> = {}): SaveHandle => ({
  save: async () => ({ ok: true, data: { ok: true }, refetchFailed: false }),
  retry: () => {},
  busy: false,
  refusal: null,
  maybeNotSaved: false,
  ...over,
});

describe('EP-32-S2 the owner lands on Decisions', () => {
  it('AC1: the owner opens decisions, staff today and the karigar k-jobs; decisions is a wired screen, not a prototype one', async () => {
    const { isPrototypeRoute, isWiredRoute, screenFor } = await realRegistry();
    expect(landingRoute.owner).toBe('decisions');
    expect(landingRoute.staff).toBe('today');
    expect(landingRoute.karigar).toBe('k-jobs');
    expect(isWiredRoute('decisions')).toBe(true);
    expect(isPrototypeRoute('decisions')).toBe(false);
    expect(screenFor('decisions')).toBe(OwnerDecisions);
    expect(prototypeScreens.decisions).toBeUndefined();
  });
  it('AC2: the header counts the server total in words, and says nothing needs the owner at 0', async () => {
    const six = await seeded(full({ queue: queueOf([mismatch, problem, edits, scrap, lateLeads, overdue]) }));
    expect(screen(six.queries)).toContain('Six things are waiting on you');
    const one = await seeded(full({ queue: queueOf([mismatch]) }));
    expect(screen(one.queries)).toContain('One thing is waiting on you');
    const none = await seeded(full({ queue: queueOf([]) }));
    expect(screen(none.queries)).toContain('Nothing needs you');
    expect(screen(none.queries)).not.toContain('waiting on you');
  });
  it('AC2: the line under the header, with no name appended', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).toContain('Only what nobody else may do. A parcel that matches never appears on this screen.');
    expect(html).not.toContain('Sanjay');
  });
  it('AC3: at 03:05 UTC on 1 November 2026 the date reads Sunday, 1 November 2026 (08:35 in Asia/Kolkata)', async () => {
    const { queries } = await seeded(full());
    expect(screen(queries, { nowFn: clockAt('2026-11-01T03:05:00.000Z') })).toContain('Sunday, 1 November 2026');
    expect(screen(queries, { nowFn: clockAt('2026-10-31T23:30:00.000Z') })).toContain('Sunday, 1 November 2026');
  });
  it('AC4: before the queue answers the screen says it is loading; a failed read shows Try again, not the empty state', async () => {
    const html = renderAs('Sanjay Seth', 'owner', <OwnerDecisions />);
    expect(html).toContain('Loading the owner queue…');
    expect(html).not.toContain('Nothing is stopped');
    const { queries } = await seeded(full({ queue: networkFail() }));
    const failed = screen(queries);
    expect(failed).toContain('The owner queue could not be loaded.');
    expect(failed).toContain('Try again');
    expect(failed).not.toContain('Nothing is stopped');
    expect(failed).toContain('Went through without you today');
  });
  it('AC5: while reconnecting the clear button is disabled with the reason beside it', async () => {
    const { queries } = await seeded(full({ queue: queueOf([problem]) }));
    const connection = createConnectionStore({ windowLike: null });
    connection.setLiveStatus('reconnecting');
    const html = screen(queries, { connection });
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Clear it and start again/);
    expect(html).toContain('Reconnecting to the server.');
  });
});

describe('EP-32-S3 mismatched parcels', () => {
  it('AC1, AC2: the card reads the server title, detail and the karigar average line, with Open it', async () => {
    const { queries } = await seeded(full({ queue: queueOf([mismatch]) }));
    const html = screen(queries);
    expect(html).toContain('BATCH-2026-044 will not weigh up · 138 mg short');
    expect(html).toContain('Mahesh Soni · 12 pieces frozen · 447.1620 g vs 447.3000 g expected · submitted 09:12');
    expect(html).toContain('His last six parcels averaged 31 mg. Staff cannot release this one, only you can.');
    expect(html).toContain('>Open it<');
  });
  it('AC3: a karigar with no released parcel has no average line', async () => {
    const { queries } = await seeded(full({ queue: queueOf([{ ...mismatch, note: null }]) }));
    const html = screen(queries);
    expect(html).toContain('BATCH-2026-044 will not weigh up');
    expect(html).not.toContain('averaged');
  });
  it('AC4: the card counts as one in the heading, and a mismatch has no release or send-back button', async () => {
    const { queries } = await seeded(full({ queue: queueOf([mismatch]) }));
    const html = screen(queries);
    expect(html).toContain('Nothing moves until you answer · 1');
    expect(html).not.toMatch(/Release to the floor|Send it back|Accept the loss/);
  });
  it('AC4: it renders in the order the server gave', async () => {
    const second = { ...mismatch, key: 'BATCH-2026-050', title: 'BATCH-2026-050 will not weigh up · 20 mg over' };
    const { queries } = await seeded(full({ queue: queueOf([second, mismatch]) }));
    const html = screen(queries);
    expect(html.indexOf('BATCH-2026-050')).toBeLessThan(html.indexOf('BATCH-2026-044'));
  });
  it('AC5: once the parcel is dealt with the queue holds no card for it', async () => {
    const { queries } = await seeded(full({ queue: queueOf([edits]) }));
    expect(screen(queries)).not.toContain('BATCH-2026-044');
  });
});

describe('EP-32-S4 raised problems', () => {
  it('AC1: the card quotes the text and names the raise line, with Open it and Clear it and start again', async () => {
    const { queries } = await seeded(full({ queue: queueOf([problem]) }));
    const html = screen(queries);
    expect(html).toContain('Vijay Kumar stopped his own job MO-2026-118');
    expect(html).toContain('“Two kemp stones cracked while setting. I need a replacement before I can finish.”');
    expect(html).toContain('Raised from the bench 08:40 · due today · a karigar can stop the line too');
    expect(html).toContain('>Open it<');
    expect(html).toContain('Clear it and start again');
  });
  it('AC2: a parcel problem is its own card and its parcel has no mismatch card', async () => {
    const parcelProblem = card({
      key: 'PR-102',
      kind: 'problem',
      title: 'Deepak Rao stopped parcel BATCH-2026-045',
      problemId: 'pr-uuid-102',
      action: { label: 'Open it', route: 'parcel-clear', params: { parcelId: 'BATCH-2026-045' } },
    });
    const { queries } = await seeded(full({ queue: queueOf([parcelProblem]) }));
    const html = screen(queries);
    expect(html).toContain('Deepak Rao stopped parcel BATCH-2026-045');
    expect(html).not.toContain('will not weigh up');
  });
  it('AC3, AC4: pressing Clear runs clearProblem for the card, then refetches the queue and the badges; another device clearing it first is no error', async () => {
    const { fake, queries } = await seeded(full({ queue: queueOf([problem]), badges: ok({ ok: true, badges: { decisions: 1 } }) }));
    fake.on('clearProblem', () => ok({ ok: true }));
    const controller = createActionController({ def: clearProblemAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ problemId: 'pr-uuid-101' })).toMatchObject({ ok: true });
    await flush();
    expect(fake.callsOf('clearProblem')[0].input).toEqual({ problemId: 'pr-uuid-101' });
    expect(fake.callsOf('readOwnerQueue')).toHaveLength(2);
    expect(fake.callsOf('readRailBadges')).toHaveLength(2);
    expect(controller.getSnapshot().refusal).toBeNull();
  });
  it('AC5: Open it carries the server route and params: parcel-clear with the parcel, stock with the piece', async () => {
    expect(mismatch.action).toEqual({ label: 'Open it', route: 'parcel-clear', params: { parcelId: 'BATCH-2026-044' } });
    const piece = card({ key: 'PR-103', kind: 'problem', title: 'x', action: { label: 'Open it', route: 'stock', params: { pieceId: 'TAG-8841' } } });
    const { queries } = await seeded(full({ queue: queueOf([piece]) }));
    expect(screen(queries)).toContain('>Open it<');
  });
  it('only a problem card has the clear button', async () => {
    const { queries } = await seeded(full({ queue: queueOf([mismatch, edits, scrap, lateLeads, overdue]) }));
    expect(screen(queries)).not.toContain('Clear it and start again');
  });
});

describe('EP-32-S5 edits and scrap', () => {
  it('AC1, AC3, AC4: one card each, with the note line and its own button', async () => {
    const { queries } = await seeded(full({ queue: queueOf([edits, scrap]) }));
    const html = screen(queries);
    expect(html).toContain('2 edits proposed on tags in stock');
    expect(html).toContain('Rajesh wants 40 mg off TAG-8841 · Deepak wants the stone count changed on TAG-9012');
    expect(html).toContain('You read the change, a token comes to your WhatsApp, and you apply it. Staff never touch the field.');
    expect(html).toContain('>Read them<');
    expect(html).toContain('1 piece to be marked as scrap');
    expect(html).toContain('Temple Nakshi Haram · 108 days unsold · 78.4000 g pure gold · asked by Rajesh');
    expect(html).toContain('Marking it scrap closes the piece and puts its gold back in the metal pool to issue again.');
    expect(html).toContain('>Decide<');
  });
  it('AC2: five proposals are still one card and count 1', async () => {
    const five = { ...edits, title: '5 edits proposed on tags in stock', detail: 'a · b · c and 2 more' };
    const { queries } = await seeded(full({ queue: queueOf([five]) }));
    const html = screen(queries);
    expect(html).toContain('5 edits proposed on tags in stock');
    expect(html).toContain('and 2 more');
    expect(html).toContain('Nothing moves until you answer · 1');
  });
  it('AC5: with neither request open there is no edits and no scrap card', async () => {
    const { queries } = await seeded(full({ queue: queueOf([mismatch]) }));
    const html = screen(queries);
    expect(html).not.toContain('edits proposed');
    expect(html).not.toContain('to be marked as scrap');
  });
});

describe('EP-32-S6 running late', () => {
  it('AC1, AC2: the cards sit under the heading Running late with the clock note, in server order', async () => {
    const { queries } = await seeded(full({ queue: queueOf([lateLeads, overdue]) }));
    const html = screen(queries);
    expect(html).toContain('Running late · 2');
    expect(html).toContain('the clock told me, not a person');
    expect(html).toContain('2 leads nobody has opened for over 8 hours');
    expect(html).toContain('Sharma wedding enquiry (11 h) · bulk chain order from Erode (9 h)');
    expect(html).toContain('>See leads<');
    expect(html).toContain('2 karigar jobs past their agreed date');
    expect(html).toContain('Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically');
    expect(html).toContain('>See tracker<');
    expect(html.indexOf('2 leads nobody')).toBeLessThan(html.indexOf('2 karigar jobs'));
  });
  it('AC3: days over come from the server text, not the browser', async () => {
    const four = { ...overdue, title: '1 karigar job past its agreed date', detail: 'Mahesh Soni 4 days over' };
    const { queries } = await seeded(full({ queue: queueOf([four]) }));
    expect(screen(queries)).toContain('Mahesh Soni 4 days over');
  });
  it('AC4: the card follows the server text after the lead timer changes from 8 to 6 hours', async () => {
    const { fake, clock, queries } = await seeded(full({ queue: queueOf([lateLeads]), settings: settingsRead({ leadSlaHours: 8 }) }));
    expect(screen(queries)).toContain('over 8 hours');
    const six = { ...lateLeads, title: '3 leads nobody has opened for over 6 hours' };
    fake.on('readOwnerQueue', () => queueOf([six]));
    const connection = createConnectionStore({ windowLike: null });
    const live = fakeLive();
    connectLiveBridge({ live: live.live, queries, connection, me: { userId: 'u-owner' }, onSessionEnded: () => {}, timers: clock.timers });
    live.push('settings.changed', { entityId: 'leadSlaHours', entityVersion: 2 });
    await clock.advance(300);
    expect(fake.callsOf('readOwnerQueue')).toHaveLength(2);
    const html = screen(queries);
    expect(html).toContain('over 6 hours');
    expect(html).not.toContain('over 8 hours');
  });
  it('AC5, FR-32-15: with nothing late the heading reads Running late · 0 and no late card shows', async () => {
    const { queries } = await seeded(full({ queue: queueOf([mismatch]) }));
    const html = screen(queries);
    expect(html).toContain('Running late · 0');
    expect(html).not.toContain('nobody has opened');
    expect(html).not.toContain('past their agreed date');
  });
});

describe('EP-32-S7 went through without you', () => {
  it('AC1, AC2: the block has no button and reads the parcels, pieces and pure gold', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries, { nowFn: clockAt('2026-11-01T03:05:00.000Z') });
    expect(html).toContain('Went through without you today');
    expect(html).toContain('no buttons here');
    expect(html).toContain('3 parcels went live this morning without you');
    expect(html).toContain('35 pieces · 1,284.0000 g pure gold · all three matched, so the staff who tagged them released them');
    const block = html.slice(html.indexOf('Went through without you today'), html.indexOf('Karigars, worst first'));
    expect(block).not.toContain('<button');
    expect(block).not.toContain('BATCH-2026-046');
  });
  it('AC2: after midday the headline says today', async () => {
    const { queries } = await seeded(full());
    expect(screen(queries, { nowFn: clockAt('2026-11-01T08:30:00.000Z') })).toContain('3 parcels went live today without you');
  });
  it('AC3: pieces out and wishes sent from the server, 0 wishes until EP-33 records them', async () => {
    const zero = await seeded(full());
    expect(screen(zero.queries)).toContain('11 pieces went out · 0 wishes sent');
    const four = await seeded(full({ went: wentThrough({ wishesSent: 4 }) }));
    expect(screen(four.queries)).toContain('11 pieces went out · 4 wishes sent');
  });
  it('AC4: with no parcel released today the block says so', async () => {
    const { queries } = await seeded(full({ went: wentThrough({ parcels: { count: 0, pieceCount: 0, pureGoldG: '0.0000', codes: [] } }) }));
    const html = screen(queries);
    expect(html).toContain('No parcel went live');
    expect(html).toContain('It will be counted here.');
  });
  it('AC5: the block ends with the closing note', async () => {
    const { queries } = await seeded(full());
    expect(screen(queries)).toContain(
      'This block should be the long one. If it is ever short while the first block is long, something upstream is wrong, not your rule.',
    );
  });
  it('a failed read shows its own error and leaves the other blocks alone', async () => {
    const { queries } = await seeded(full({ went: networkFail() }));
    const html = screen(queries);
    expect(html).toContain('The went through today could not be loaded.');
    expect(html).toContain('Where the gold is right now');
    expect(html).toContain('Six things are waiting on you');
  });
});

describe('EP-32-S8 the rules panel', () => {
  it('AC1: the panel shows the stored lead timer and is saved through setSetting with the version read', async () => {
    const { fake, queries } = await seeded(full({ settings: settingsRead({ leadSlaHours: 8 }, 3) }));
    const html = screen(queries);
    expect(html).toContain('The rules behind these alerts');
    expect(html).toContain('A lead is late after');
    expect(html).toContain('value="8"');
    fake.on('setSetting', () => ok({ ok: true }));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ key: 'leadSlaHours', value: 6, version: 3 })).toMatchObject({ ok: true });
    expect(fake.callsOf('setSetting')[0].input).toEqual({ key: 'leadSlaHours', value: 6, version: 3 });
    await flush();
    expect(fake.callsOf('readSettings')).toHaveLength(2);
  });
  it('AC2: a staff save is refused and the sentence shows beside the field', async () => {
    const { fake, queries } = await seeded(full());
    fake.on('setSetting', () => fail('forbidden', 'Only the owner can change the shop rules.'));
    const controller = createActionController({ def: setSettingAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await controller.run({ key: 'leadSlaHours', value: 6, version: 1 })).toMatchObject({ ok: false, code: 'forbidden' });
    const html = renderAs('Rajesh Verma', 'staff', <LeadHoursField stored={8} handle={handle({ refusal: controller.getSnapshot().refusal })} />, { queries });
    expect(html).toContain('Only the owner can change the shop rules.');
    expect(html).toContain('value="8"');
  });
  it('AC3: the late-lead audience shows the stored choice', async () => {
    const { queries } = await seeded(full({ settings: settingsRead({ lateLeadAudience: 'owner_only' }) }));
    const html = screen(queries);
    expect(html).toMatch(/role="radio" aria-checked="true"[^>]*>Only me/);
    expect(html).toMatch(/role="radio" aria-checked="false"[^>]*>Staff first, then me/);
  });
  it('AC4: the channels show WhatsApp, In the app and Email; all three off shows the server sentence', async () => {
    const { queries } = await seeded(full({ settings: settingsRead({ notifyChannels: { whatsapp: true, app: true, email: false } }) }));
    const html = screen(queries);
    expect(html).toContain('WhatsApp');
    expect(html).toContain('In the app');
    expect(html).toMatch(/role="switch" aria-checked="false"[^>]*><span[^>]*><\/span>Email/);
    const refused = renderAs(
      'Sanjay Seth',
      'owner',
      <ChannelsField stored={{ whatsapp: true, app: false, email: false }} handle={handle({ refusal: { message: SETTING_MESSAGES.oneChannelOn } })} />,
    );
    expect(refused).toContain(SETTING_MESSAGES.oneChannelOn);
  });
  it('AC5: the match rule line has no control, and the panel has no setting for it', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).toContain('Nothing for you to set. Every item tagged, and gross, stone and net all agree within what the scales can explain, or I see it.');
    expect(html).toContain('See the scales');
    const line = html.slice(html.indexOf('A parcel comes to me when'), html.indexOf('See the scales'));
    expect(line).not.toMatch(/<input|role="switch"|role="radio"|<select/);
  });
});

describe('EP-32-S9 where the gold is', () => {
  it('AC1 to AC3: the four tiles read the server grams with their lines', async () => {
    const { queries } = await seeded(full({ settings: settingsRead({ metalPoolEnabled: true }) }));
    const html = screen(queries);
    expect(html).toContain('Where the gold is right now');
    expect(html).toContain('Gold on the floor');
    expect(html).toContain('1,847.2000');
    expect(html).toContain('42 pieces, ready to sell');
    expect(html).toContain('Gold with karigars');
    expect(html).toContain('612.0000');
    expect(html).toContain('7 open jobs · 2 past their date');
    expect(html).toContain('Metal pool');
    expect(html).toContain('1,250.5000');
    expect(html).toContain('free to issue');
    expect(html).toMatch(/Pieces out today<\/h3>\s*<p[^>]*>11<\/p>\s*<p[^>]*>212\.4000 g pure gold/);
  });
  it('with the metal pool switched off the pool tile is not shown and the other three are', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).not.toContain('Metal pool');
    expect(html).not.toContain('free to issue');
    expect(html).toContain('Gold on the floor');
    expect(html).toContain('Gold with karigars');
    expect(html).toContain('Pieces out today');
  });
  it('AC4: no rupee value anywhere on the screen', async () => {
    const { queries } = await seeded(full());
    expect(screen(queries)).not.toMatch(/₹|INR|Rs\./);
  });
  it('AC5: Metal lost this month and the October count are not shown', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).not.toContain('Metal lost this month');
    expect(html).not.toContain('went out in October');
  });
  it('a single piece and a single job read in the singular', async () => {
    const one = gold({ floor: { pieceCount: 1, pureGoldG: '4.0000' }, withKarigars: { goldG: '1.0000', openJobs: 1, pastDateJobs: 0 } });
    const { queries } = await seeded(full({ gold: one }));
    const html = screen(queries);
    expect(html).toContain('1 piece, ready to sell');
    expect(html).toContain('1 open job · 0 past their date');
  });
});

describe('EP-32-S10 karigars worst first', () => {
  it('AC1: the row reads the code, specialties, open jobs, loss against allowance and days late', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).toContain('Karigars, worst first');
    expect(html).toContain('Mahesh Soni · <span class="font-mono">KG-02</span> · Kundan and Polki · 3 open jobs');
    expect(html).toContain('1.42%');
    expect(html).toContain('allowed 0.80%');
    expect(html).toContain('+3 days late');
    expect(html).toContain('>Open ledger<');
  });
  it('AC2: the karigars inside their allowance are one line', async () => {
    const { queries } = await seeded(full());
    expect(screen(queries)).toContain('Lakshmi Devi and Vijay Kumar are both inside their allowance. Nothing to do there.');
  });
  it('AC3: rows keep the server order, worst first', async () => {
    const second = { ...over1, id: 'KG-05', name: 'Anil Rao', metalLossBp: 100 };
    const { queries } = await seeded(full({ karigars: karigars({ over: [over1, second] }) }));
    const html = screen(queries);
    expect(html.indexOf('Mahesh Soni')).toBeLessThan(html.indexOf('Anil Rao'));
  });
  it('AC4: no rating shows anywhere', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).not.toMatch(/Rating|rating|\/ 5/);
  });
  it('AC5: Open ledger is a button for the row and All 9 karigars opens the directory', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).toContain('All 9 karigars');
    expect(html.match(/>Open ledger</g)).toHaveLength(1);
  });
  it('with nobody over the allowance the block says there is nothing to do', async () => {
    const { queries } = await seeded(full({ karigars: karigars({ over: [] }) }));
    expect(screen(queries)).toContain('No karigar is over their allowance. Nothing to do there.');
  });
});

describe('EP-32-S11 gold sitting too long', () => {
  it('AC1: the card reads the server title and detail', async () => {
    const { queries } = await seeded(full({ ageing: alert }));
    const html = screen(queries);
    expect(html).toContain('Gold sitting too long');
    expect(html).toContain('196.4000 g of gold has not moved in 90 days');
    expect(html).toContain('6 pieces, mostly Temple style · tied up on the floor · oldest is 108 days');
  });
  it('AC2, AC3: scrap-decision and broadcast are wired, so Push on WhatsApp and Melt and remake show (FU-EP32-02 closed)', async () => {
    const { isWiredRoute } = await realRegistry();
    expect(isWiredRoute('broadcast')).toBe(true);
    expect(isWiredRoute('scrap-decision')).toBe(true);
    wiring.wired.add('scrap-decision');
    wiring.wired.add('broadcast');
    try {
      const { queries } = await seeded(full({ ageing: alert }));
      const html = screen(queries);
      expect(html).toContain('>Push on WhatsApp<');
      expect(html).toContain('>Melt and remake<');
    } finally {
      wiring.wired.clear();
    }
  });
  it('AC2, AC3: a button shows as soon as its route is wired', async () => {
    const { queries } = await seeded(full({ ageing: alert }));
    const none = screen(queries);
    expect(none).not.toContain('Push on WhatsApp');
    expect(none).not.toContain('Melt and remake');
    wiring.wired.add('broadcast');
    try {
      const pushOnly = screen(queries);
      expect(pushOnly).toContain('>Push on WhatsApp<');
      expect(pushOnly).not.toContain('Melt and remake');
      wiring.wired.add('scrap-decision');
      const both = screen(queries);
      expect(both).toContain('>Push on WhatsApp<');
      expect(both).toContain('>Melt and remake<');
    } finally {
      wiring.wired.clear();
    }
  });
  it('AC4: with no alert there is no ageing card', async () => {
    const { queries } = await seeded(full({ ageing: noAlert }));
    const html = screen(queries);
    expect(html).not.toContain('Gold sitting too long');
    expect(html).not.toContain('has not moved in');
  });
  it('AC5: after a sale the alert is read again and the total falls', async () => {
    const { fake, queries } = await seeded(full({ ageing: alert }));
    const fewer = ok({
      ok: true,
      alert: { ...(alert as { data: { alert: object } }).data.alert, title: '154.8100 g of gold has not moved in 90 days' },
    });
    fake.on('readAgeingAlert', () => fewer);
    await Promise.all(queries.refetchNow([{ op: 'readAgeingAlert' }]));
    const html = screen(queries);
    expect(html).toContain('154.8100 g of gold has not moved in 90 days');
    expect(html).not.toContain('196.4000 g of gold');
  });
});

describe('EP-32-S12 live', () => {
  it('AC1, AC2: an edit proposal, a stop and a clear refetch the queue and the badge, and the screen shows the new card', async () => {
    const { fake, clock, queries } = await seeded(full({ queue: queueOf([mismatch]), badges: ok({ ok: true, badges: { decisions: 1 } }) }));
    const live = fakeLive();
    connectLiveBridge({
      live: live.live,
      queries,
      connection: createConnectionStore({ windowLike: null }),
      me: { userId: 'u-owner' },
      onSessionEnded: () => {},
      timers: clock.timers,
    });
    fake.on('readOwnerQueue', () => queueOf([mismatch, edits]));
    fake.on('readRailBadges', () => ok({ ok: true, badges: { decisions: 2 } }));
    live.push('edit.proposed', { entityId: 'PE-1', entityVersion: 1 });
    await clock.advance(300);
    expect(fake.callsOf('readOwnerQueue')).toHaveLength(2);
    expect(fake.callsOf('readRailBadges')).toHaveLength(2);
    expect(screen(queries)).toContain('2 edits proposed on tags in stock');
    const badges = queries.getSnapshot(defineQuery({ op: 'readRailBadges', input: {} }));
    expect(railBadgesFrom(badges as never).decisions).toBe(2);
    fake.on('readOwnerQueue', () => queueOf([edits]));
    live.push('problem.cleared', { entityId: 'PR-101', entityVersion: 2 });
    await clock.advance(300);
    expect(fake.callsOf('readOwnerQueue')).toHaveLength(3);
    expect(screen(queries)).not.toContain('BATCH-2026-044');
  });
  it('AC3: a piece billed refetches the gold on the floor, the pieces out and the ageing alert', async () => {
    const { fake, clock, queries } = await seeded(full({ ageing: alert }));
    const live = fakeLive();
    connectLiveBridge({
      live: live.live,
      queries,
      connection: createConnectionStore({ windowLike: null }),
      me: { userId: 'u-owner' },
      onSessionEnded: () => {},
      timers: clock.timers,
    });
    fake.on('readGoldLocations', () => gold({ floor: { pieceCount: 41, pureGoldG: '1805.6100' }, outToday: { pieceCount: 12, pureGoldG: '254.0000' } }));
    fake.on('readWentThroughToday', () => wentThrough({ piecesOut: 12 }));
    live.push('piece.billed', { entityId: 'TAG-8841', entityVersion: 3 });
    await clock.advance(300);
    for (const op of ['readGoldLocations', 'readWentThroughToday', 'readAgeingAlert', 'readOwnerQueue']) expect(fake.callsOf(op), op).toHaveLength(2);
    const html = screen(queries);
    expect(html).toContain('1,805.6100');
    expect(html).toContain('12 pieces went out');
    expect(html).not.toContain('11 pieces went out');
  });
  it('AC4: the rail badge comes from the server badge read, not from the screen', async () => {
    const { queries } = await seeded(full({ badges: ok({ ok: true, badges: { decisions: 4 } }) }));
    const snapshot = queries.getSnapshot(defineQuery({ op: 'readRailBadges', input: {} }));
    expect(railBadgesFrom(snapshot as never).decisions).toBe(4);
  });
  it('AC5: after a dropped connection a refetch_all reads the queue and the badge again and the new card is there', async () => {
    const { fake, clock, queries } = await seeded(full({ queue: queueOf([edits]), badges: ok({ ok: true, badges: { decisions: 1 } }) }));
    const live = fakeLive();
    const connection = createConnectionStore({ windowLike: null });
    connectLiveBridge({ live: live.live, queries, connection, me: { userId: 'u-owner' }, onSessionEnded: () => {}, timers: clock.timers });
    live.setStatus('reconnecting');
    connection.setLiveStatus('reconnecting');
    const down = screen(queries, { connection });
    expect(down).toContain('2 edits proposed');
    fake.on('readOwnerQueue', () => queueOf([mismatch, edits]));
    fake.on('readRailBadges', () => ok({ ok: true, badges: { decisions: 2 } }));
    live.setStatus('open');
    live.refetchAll();
    await clock.advance(1000);
    expect(fake.callsOf('readOwnerQueue').length).toBeGreaterThanOrEqual(2);
    expect(fake.callsOf('readRailBadges').length).toBeGreaterThanOrEqual(2);
    expect(screen(queries)).toContain('BATCH-2026-044 will not weigh up');
  });
});

describe('EP-32 FR-32-15 empty states and the screen as a whole', () => {
  it('with badge 0 each queue block shows the empty sentence', async () => {
    const { queries } = await seeded(full({ queue: queueOf([]), badges: ok({ ok: true, badges: { decisions: 0 } }) }));
    const html = screen(queries);
    expect(html).toContain('Nothing needs you');
    expect(html).toContain('Nothing moves until you answer · 0');
    expect(html).toContain('Running late · 0');
    expect(html.match(/Nothing is stopped\. Every parcel, job and tag is moving\./g)).toHaveLength(2);
  });
  it('the screen reads only through the data layer: no prototype notice and no demo figures', async () => {
    const { queries } = await seeded(full());
    const html = screen(queries);
    expect(html).not.toContain('Prototype');
    expect(html).not.toContain('Metal lost this month');
  });
});
describe('On approval cards', () => {
  it('a memo with a held return is a red card that names the memo and no customer, and opens the memo', async () => {
    const { queries } = await seeded(full({ queue: queueOf([heldReturn]) }));
    const html = screen(queries);
    expect(html).toContain('APR-2026-001 · 1 piece came back at a different weight');
    expect(html).toContain('TAG-8841 · waiting since today');
    expect(html).toContain('>Decide<');
    expect(html).toContain('border-l-stop');
    expect(html).not.toContain('border-l-wait');
    expect(html).toContain('Nothing moves until you answer · 1');
  });
  it('an overdue memo is a red card in the late block with the memo code, no customer, and a button to the list', async () => {
    const { queries } = await seeded(full({ queue: queueOf([overdueMemos]) }));
    const html = screen(queries);
    expect(html).toContain('1 memo on approval is past its due date');
    expect(html).toContain('APR-2026-002 · 2 pieces still out · due 20 Nov 2026 · 2 days over');
    expect(html).not.toContain('Meera');
    expect(html).toContain('>See memos<');
    expect(html).toContain('border-l-stop');
    expect(html).not.toContain('border-l-wait');
    expect(html).toContain('Running late · 1');
  });
  it('the two routes the cards open are wired screens', async () => {
    const { isWiredRoute } = await realRegistry();
    expect(isWiredRoute('approval-memo')).toBe(true);
    expect(isWiredRoute('on-approval')).toBe(true);
  });
  it('the owner badge counts the same two cards the queue shows', () => {
    const tallies = {
      openParcels: 0,
      inStock: 0,
      mismatchedParcels: 0,
      openProblems: 0,
      pendingEdits: 0,
      pendingScrap: 0,
      lateLeads: 0,
      overdueJobs: 0,
      approvalReturns: 1,
      overdueApprovals: 1,
      leadsNeedingGlance: 0,
    };
    expect(railBadgeCounts('owner', tallies).decisions).toBe([heldReturn, overdueMemos].length);
  });
});

describe('the redesigned layout: less by default, one clear action', () => {
  /** The first `<details>` whose markup holds `text`, or null. */
  const detailsWith = (html: string, text: string): string | null => {
    for (const m of html.matchAll(/<details[^>]*>[\s\S]*?<\/details>/g)) if (m[0].includes(text)) return m[0];
    return null;
  };
  it('a card note sits in a closed "Why this needs you" disclosure; a card without a note has none', async () => {
    const withNote = screen((await seeded(full({ queue: queueOf([mismatch]) }))).queries);
    const box = detailsWith(withNote, 'His last six parcels averaged 31 mg');
    expect(box).not.toBeNull();
    expect(box).toContain('Why this needs you');
    expect(box?.match(/^<details[^>]*>/)?.[0]).not.toMatch(/\sopen/);
    const without = screen((await seeded(full({ queue: queueOf([{ ...mismatch, note: null }]) }))).queries);
    expect(without).not.toContain('Why this needs you');
  });
  it('the problem card has Open it as its primary button and the clear button as secondary', async () => {
    const html = screen((await seeded(full({ queue: queueOf([problem]) }))).queries);
    const buttonOf = (label: string) => html.match(new RegExp(`<button[^>]*class="([^"]*)"[^>]*>${label}<`))?.[1] ?? '';
    expect(buttonOf('Open it')).toContain('bg-gold');
    expect(buttonOf('Clear it and start again')).toContain('bg-surface');
    expect(buttonOf('Clear it and start again')).not.toContain('bg-gold');
  });
  it('the late cards use the secondary button, so red cards hold the only gold buttons of the queue', async () => {
    const html = screen((await seeded(full({ queue: queueOf([lateLeads]) }))).queries);
    expect(html.match(/<button[^>]*class="([^"]*)"[^>]*>See leads</)?.[1]).not.toContain('bg-gold');
  });
  it('with four karigars over their allowance, three show and the fourth is behind "Show 1 more"', async () => {
    const more = ['KG-05', 'KG-06', 'KG-07'].map((id, i) => ({ ...over1, id, name: `Over Karigar ${i + 1}`, metalLossBp: 130 - i }));
    const html = screen((await seeded(full({ karigars: karigars({ over: [over1, ...more] }) }))).queries);
    const box = detailsWith(html, 'Show 1 more');
    expect(box).not.toBeNull();
    expect(box).toContain('Over Karigar 3');
    expect(box).not.toContain('Over Karigar 2');
    expect(box).not.toContain('Mahesh Soni');
    expect(html.indexOf('Over Karigar 2')).toBeLessThan(html.indexOf('Show 1 more'));
  });
  it('the rules panel is last on the page, inside a closed disclosure', async () => {
    const html = screen((await seeded(full())).queries);
    expect(html.indexOf('The rules behind these alerts')).toBeGreaterThan(html.indexOf('Karigars, worst first'));
    const box = detailsWith(html, 'The rules behind these alerts');
    expect(box?.match(/^<details[^>]*>/)?.[0]).not.toMatch(/\sopen/);
    expect(box).toContain('A parcel comes to me when');
    expect(html.indexOf('A parcel comes to me when')).toBeGreaterThan(html.indexOf('Karigars, worst first'));
  });
  it('the details of "went through" are closed, the headline is not', async () => {
    const html = screen((await seeded(full())).queries, { nowFn: clockAt('2026-11-01T03:05:00.000Z') });
    const box = detailsWith(html, 'Details');
    expect(box).toContain('35 pieces');
    expect(box).not.toContain('3 parcels went live');
    expect(box?.match(/^<details[^>]*>/)?.[0]).not.toMatch(/\sopen/);
  });
  it('the order is the queue, the ageing alert, then the glance blocks', async () => {
    wiring.wired.add('broadcast');
    try {
      const html = screen((await seeded(full({ ageing: alert }))).queries);
      const at = (t: string) => html.indexOf(t);
      expect(at('Nothing moves until you answer')).toBeLessThan(at('Running late'));
      expect(at('Running late')).toBeLessThan(at('Gold sitting too long'));
      expect(at('Gold sitting too long')).toBeLessThan(at('Where the gold is right now'));
      expect(at('Where the gold is right now')).toBeLessThan(at('Went through without you today'));
      expect(at('Went through without you today')).toBeLessThan(at('Karigars, worst first'));
    } finally {
      wiring.wired.clear();
    }
  });
});
describe('the pictorial dashboard', () => {
  /** The at-a-glance section, or '' when it is not drawn. */
  const glance = (html: string): string => html.match(/<section aria-label="At a glance"[\s\S]*?<\/section>/)?.[0] ?? '';
  const render = async (answers: Answers, extra: Parameters<typeof renderAs>[3] = {}) => screen((await seeded(full(answers))).queries, extra);
  it('the snapshot shows the queue total in a donut that says it in words', async () => {
    const html = glance(await render({}));
    expect(html).toContain('Needs you');
    expect(html).toContain('aria-label="4 cards stopped, 2 cards late"');
    expect(html).toContain('>6<');
    expect(html).toContain('4 stopped');
    expect(html).toContain('2 late');
  });
  it('an empty queue reads All clear in green', async () => {
    const html = glance(await render({ queue: queueOf([]) }));
    expect(html).toContain('All clear');
    expect(html).toContain('stroke-live');
    expect(html).not.toContain('stroke-stop');
  });
  /** The snapshot at the tile tests' clock, so the week (Monday 5 to Sunday 11 October) is fixed. */
  const tiles = async (answers: Answers = {}) => glance(await render(answers, { nowFn: clockAt(TILE_NOW) }));
  /** One tile's markup, found by its label. */
  const tileOf = (html: string, label: string): string => html.split('<div class="group relative').find((t) => t.includes(`>${label}<`)) ?? '';
  it('the stock tile shows pure gold in grams split into showroom, aged and with karigars, and no pool', async () => {
    const html = await tiles({ ageing: alert });
    expect(html).toContain('Stock on hand');
    expect(html).toContain('2,459.2');
    expect(html).toContain('Pure gold in grams');
    expect(html).toContain('aria-label="Showroom 67%, aged 8%, with karigars 25%"');
    expect(html).toContain('1,650.8 g</span> showroom');
    expect(html).toContain('196.4 g</span> aged over 90 days');
    expect(html).toContain('612 g</span> with karigars');
    expect(html.match(/<li /g)).toHaveLength(3);
    expect(html).not.toContain('pool');
  });
  it('the stock tile says "None over the limit" without an ageing alert, and leaves the aged row out until that read answers', async () => {
    const none = await tiles({ ageing: noAlert });
    expect(none).toContain('None over the limit');
    expect(none).toContain('aria-label="Showroom 75%, aged 0%, with karigars 25%"');
    const unanswered = await tiles({ ageing: undefined });
    expect(unanswered).toContain('Stock on hand');
    expect(unanswered).not.toContain('None over the limit');
    expect(unanswered).toContain('aria-label="Showroom 75%, with karigars 25%"');
  });
  it('the sales tile counts pieces sold since Monday and the enquiries lost this week', async () => {
    const html = await tiles();
    expect(html).toContain('Sold and lost enquiries');
    expect(html).toMatch(/>5<\/span><\/p><p[^>]*>pieces sold this week/);
    expect(html).toMatch(/>1<\/span><\/p><p[^>]*>enquiry lost this week/);
  });
  it('the sales tile leaves the lost counter out when the audit read has no data, and marks a full page with a plus', async () => {
    const noAudit = await tiles({ audit: networkFail() });
    expect(noAudit).toContain('pieces sold this week');
    expect(noAudit).not.toContain('lost this week');
    const capped = await tiles({ sales: stockOuts([sale('S3', '2026-10-06T06:00:00.000Z', 3), sale('S2', '2026-10-05T05:00:00.000Z', 2)], 'more') });
    expect(capped).toMatch(/>5\+<\/span>/);
  });
  it('the lead tile shows a donut of won against lost with the percent, and the leads waiting and late', async () => {
    const html = await tiles();
    expect(html).toContain('Lead conversion');
    expect(html).toContain('aria-label="2 of 3 decided leads won, 1 lost"');
    expect(html).toContain('>67%<');
    expect(html).toContain('2 won');
    expect(html).toContain('1 lost');
    expect(html).toContain('3 waiting for a reply');
    expect(html).toContain('1 late');
  });
  it('the lead tile says "No leads decided yet" with none, and drops the donut when the audit read fails', async () => {
    const none = await tiles({ audit: auditEntries([]) });
    expect(none).toContain('No leads decided yet');
    expect(none).toContain('aria-label="No leads decided this week"');
    expect(none).toContain('>–<');
    const failed = tileOf(await tiles({ audit: networkFail(), lateLeads: networkFail() }), 'Lead conversion');
    expect(failed).toContain('Lead conversion');
    expect(failed).toContain('3 waiting for a reply');
    expect(failed).not.toContain('decided');
    expect(failed).not.toContain('late');
  });
  it('the lead tile shows counts without a percent when the audit page is full', async () => {
    const html = await tiles({ audit: auditEntries(undefined, 'more') });
    expect(html).toContain('2+ won');
    expect(html).toContain('1+ lost');
    expect(html).not.toContain('%<');
  });
  it('the job strip says the week in one sentence, reds the late days, rings today and counts overdue', async () => {
    const html = await tiles();
    expect(html).toContain('Jobs due this week');
    expect(html).toContain('aria-label="3 jobs due this week, 2 overdue"');
    expect(html).toContain('2 overdue');
    const tile = tileOf(html, 'Jobs due this week');
    const strip = tile.slice(tile.indexOf('role="img"'));
    expect(strip.match(/ring-gold/g)).toHaveLength(1);
    // The Earlier cell and Tuesday are late; Wednesday (today) and Friday are not.
    expect(strip.match(/bg-stop-soft/g)).toHaveLength(2);
    expect(strip).toContain('bg-wait-soft');
    expect(strip.match(/flex-1/g)).toHaveLength(8);
  });
  it('the job strip reads None overdue when nothing is late, and a zero week is all dashes', async () => {
    const html = tileOf(await tiles({ jobs: tracker({ lanes: { ...emptyLanes, ready: [job('MO-9', '2026-10-10')] }, overdue: [] }) }), 'Jobs due this week');
    expect(html).toContain('None overdue');
    expect(html).toContain('aria-label="1 job due this week, 0 overdue"');
    expect(html).not.toContain('bg-stop-soft');
    const empty = await tiles({ jobs: tracker({ lanes: emptyLanes, overdue: [] }) });
    expect(empty).toContain('aria-label="0 jobs due this week, 0 overdue"');
  });
  it('the gold bar gives percentages, and the pool segment is absent when the pool is off', async () => {
    const off = await render({});
    expect(off).toMatch(/aria-label="On the floor 75%, With karigars 25%"/);
    expect(off).not.toContain('In the pool');
    const on = await render({ settings: settingsRead({ metalPoolEnabled: true }) });
    expect(on).toMatch(/aria-label="On the floor 5\d%, With karigars 1\d%, In the pool 3\d%"/);
  });
  it('every card kind draws an aria-hidden icon badge', async () => {
    const cards = OWNER_QUEUE_KINDS.map((kind) => card({ key: kind, kind, title: `Title of ${kind}` }));
    const html = await render({ queue: queueOf(cards) });
    for (const kind of OWNER_QUEUE_KINDS) {
      const article = html.match(new RegExp(`<article[^>]*>(?:(?!</article>)[\\s\\S])*Title of ${kind}[\\s\\S]*?</article>`))?.[0];
      expect(article, kind).toMatch(/<span aria-hidden="true"[^>]*rounded-full/);
    }
  });
  it('the snapshot carries no rupee text and no rating', async () => {
    const html = await tiles({ ageing: alert });
    expect(html).not.toMatch(/₹|INR|Rs\./);
    expect(html).not.toMatch(/Rating|rating|\/ 5/);
  });
  it('the snapshot repeats nothing the blocks below own: no Open ledger, no block heading', async () => {
    const html = glance(await render({ ageing: alert }));
    for (const text of ['Open ledger', 'Nothing moves until you answer', 'Running late', 'Gold sitting too long', 'Where the gold is right now', 'Karigars, worst first']) {
      expect(html).not.toContain(text);
    }
  });
  it('a failed read of one query leaves the other tiles and adds no Try again', async () => {
    const html = await render({ gold: networkFail() });
    const g = glance(html);
    expect(g).toContain('Needs you');
    expect(g).toContain('Lead conversion');
    expect(g).toContain('Jobs due this week');
    expect(g).not.toContain('Stock on hand');
    expect(g).not.toContain('Try again');
    expect(html.match(/Try again/g)).toHaveLength(1);
  });
  it('the karigar metal loss tile is gone from the snapshot, while its list stays below', async () => {
    const html = await render({});
    expect(glance(html)).not.toContain('Metal lost');
    expect(glance(html)).not.toContain('Karigar metal loss');
    expect(html).toContain('Karigars, worst first');
  });
  it('the snapshot draws nothing while no read has answered', () => {
    expect(glance(renderAs('Sanjay Seth', 'owner', <OwnerDecisions />))).toBe('');
  });
  it('the icon counters of "went through" show the three numbers', async () => {
    const html = await render({});
    expect(html).toContain('>parcels<');
    expect(html).toContain('>pieces out<');
    expect(html).toContain('>wishes sent<');
  });
});
describe('the clickable tiles', () => {
  const glance = (html: string): string => html.match(/<section aria-label="At a glance"[\s\S]*?<\/section>/)?.[0] ?? '';
  const render = async (answers: Answers, extra: Parameters<typeof renderAs>[3] = {}) => screen((await seeded(full(answers))).queries, extra);
  const buttons = (html: string): string[] => html.match(/<button type="button"[\s\S]*?<\/button>/g) ?? [];
  it('each of the five tiles is a real button that names where it opens', async () => {
    const found = buttons(glance(await render({})));
    expect(found).toHaveLength(5);
    const opens = ['hide the cards below', 'open Showroom stock', 'open Stock-out', 'open Leads', 'open Karigar jobs'];
    for (const [i, text] of opens.entries()) expect(found[i]).toContain(`<span class="sr-only">, ${text}</span>`);
    expect(found[0]).toContain('aria-expanded="true"');
    for (const other of found.slice(1)) expect(other).not.toContain('aria-expanded');
  });
  it('each button is at least 44px tall and hides its chevron from readers', async () => {
    for (const b of buttons(glance(await render({})))) {
      expect(b).toContain('min-h-[44px]');
      expect(b).toMatch(/<svg[^>]*lucide-chevron-right[^>]*aria-hidden="true"/);
    }
  });
  it('without the gold read the snapshot holds four buttons', async () => {
    expect(buttons(glance(await render({ gold: undefined })))).toHaveLength(4);
  });
  it('only the jobs tile spans the full row', async () => {
    const html = glance(await render({}));
    expect(html.match(/lg:col-span-4/g)).toHaveLength(1);
    expect(html).toContain('grid-cols-2');
    expect(html).toContain('lg:grid-cols-4');
  });
  it('the queue section carries the id the Needs you tile jumps to', async () => {
    expect(await render({})).toMatch(/<section id="decision-queue" tabindex="-1"[^>]*>\s*(<[^>]*>\s*)+Nothing moves until you answer/);
  });
  it('every tile target is a real route the owner can open and the app has wired', async () => {
    const { isWiredRoute } = await realRegistry();
    // The aged-pieces list is no longer a tile: it stays one click away from "Melt and remake" in the ageing alert.
    for (const t of Object.values(TILE_TARGETS)) {
      if (!('route' in t)) continue;
      expect(isRouteId(t.route), t.route).toBe(true);
      expect(canOpenRoute('owner', t.route), t.route).toBe(true);
      expect(isWiredRoute(t.route), t.route).toBe(true);
    }
    expect(Object.values(TILE_TARGETS).flatMap((t) => ('route' in t ? [t.route] : []))).toEqual(['stock', 'stock-out', 'leads', 'job-tracker']);
  });
});
