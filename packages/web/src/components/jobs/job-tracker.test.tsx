import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { createConnectionStore } from '../../query/connection';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { acceptJob, cancelJob, handOverJob, jobTrackerQuery } from './job-queries';
import { cardKarigarLine, isOpenJob, JobTracker } from './JobTracker';
const card = (id: string, status: string, over: Record<string, unknown> = {}) => ({
  id,
  title: 'Chettinad long haram',
  karigar: { id: 'KG-01', name: 'Lakshmi Devi' },
  qty: 2,
  status,
  agreedDate: '2026-11-17',
  overdueDays: 0,
  stopped: false,
  version: 1,
  leadId: null,
  ...over,
});
const mahesh = card('MO-2026-111', 'on_bench', { karigar: { id: 'KG-03', name: 'Mahesh Soni' }, overdueDays: 3, agreedDate: '2026-11-14' });
const lakshmiLate = card('MO-2026-112', 'accepted', { overdueDays: 1, agreedDate: '2026-11-16' });
/** Seven open jobs, two of them late (EP-19-S8 AC1). */
const seven = {
  ok: true,
  lanes: {
    sent: [card('MO-2026-113', 'sent'), card('MO-2026-114', 'sent')],
    accepted: [lakshmiLate, card('MO-2026-115', 'accepted')],
    on_bench: [mahesh, card('MO-2026-116', 'on_bench')],
    ready: [card('MO-2026-117', 'ready')],
  },
  overdue: [mahesh, lakshmiLate],
  total: 7,
};
async function cacheWith(answer: ReturnType<typeof ok>, karigarId?: string) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readJobTracker', () => answer);
  fake.on('listKarigarPicker', () => ok({ ok: true, items: [{ id: 'KG-04', name: 'Vijay Kumar', specialties: [], wastageBp: 80 }], nextCursor: null, pageSize: 50 }));
  queries.subscribe(jobTrackerQuery(karigarId), () => {});
  queries.subscribe(defineQuery({ op: 'listKarigarPicker', input: {} }), () => {});
  await flush();
  return { queries, fake };
}
/** The job codes inside the lane section labelled `label`. */
const laneCodes = (html: string, label: string): string[] => {
  const m = new RegExp(`<section aria-label="${label}">(.*?)</section>`).exec(html);
  return m ? [...m[1].matchAll(/MO-2026-\d+/g)].map((x) => x[0]) : [];
};
describe('job tracker and its lead', () => {
  it('a job made from a lead names the lead on its card; a job without one does not', async () => {
    const answer = ok({ ...seven, lanes: { ...seven.lanes, sent: [card('MO-2026-113', 'sent', { leadId: 'LD-2026-208' }), card('MO-2026-114', 'sent')] }, overdue: [] });
    const { queries } = await cacheWith(answer);
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    expect(html).toContain('From lead');
    expect(html).toContain('LD-2026-208');
    expect(html.match(/From lead/g)).toHaveLength(1);
  });
  it('knows whether a job from a lead is still open, so a handed-over job gets a notice and not an empty screen', () => {
    expect(isOpenJob(seven, 'MO-2026-113')).toBe(true);
    expect(isOpenJob(seven, 'MO-2026-111')).toBe(true);
    expect(isOpenJob(seven, 'MO-2026-999')).toBe(false);
  });
});
describe('job tracker (EP-19-S8)', () => {
  it('AC1: each job is in the lane of its status, and the Overdue lane lists the late ones worst first', async () => {
    const { queries } = await cacheWith(ok(seven));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    expect(laneCodes(html, 'Sent')).toEqual(['MO-2026-113', 'MO-2026-114']);
    expect(laneCodes(html, 'Accepted')).toEqual(['MO-2026-112', 'MO-2026-115']);
    expect(laneCodes(html, 'On the bench')).toEqual(['MO-2026-111', 'MO-2026-116']);
    expect(laneCodes(html, 'Ready')).toEqual(['MO-2026-117']);
    expect(laneCodes(html, 'Overdue')).toEqual(['MO-2026-111', 'MO-2026-112']);
    expect(html).toContain('Mahesh Soni · 3 days over');
    expect(html).toContain('Lakshmi Devi · 1 day over');
    expect(html).toContain('Agreed 14 Nov 2026');
    expect(cardKarigarLine({ karigar: { id: 'KG-01', name: 'Lakshmi Devi' }, overdueDays: 0 })).toBe('Lakshmi Devi');
  });
  it('3b, 2a: staff record the steps; only a Sent card offers Cancel', async () => {
    const { queries } = await cacheWith(ok(seven));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    const sentLane = /<section aria-label="Sent">(.*?)<\/section>/.exec(html)?.[1] ?? '';
    const otherLanes = ['Accepted', 'On the bench', 'Ready'].map((l) => new RegExp(`<section aria-label="${l}">(.*?)</section>`).exec(html)?.[1] ?? '').join('');
    expect(sentLane).toContain('Accepted, date set');
    expect(sentLane).toContain('>Cancel<');
    expect(otherLanes).not.toContain('>Cancel<');
    expect(otherLanes).toContain('>On the bench<');
    expect(otherLanes).toContain('>Ready<');
    expect(html).toContain('New order copy');
  });
  it('3b: Ready card offers Handed over; it hands the job over and reads the tracker again', async () => {
    const { queries, fake } = await cacheWith(ok(seven));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    const ready = /<section aria-label="Ready">(.*?)<\/section>/.exec(html)?.[1] ?? '';
    expect(ready).toMatch(/<button(?![^>]*disabled="")[^>]*>Handed over</);
    expect(ready).not.toContain('Waits for the karigar');
    const others = ['Sent', 'Accepted', 'On the bench'].map((l) => new RegExp(`<section aria-label="${l}">(.*?)</section>`).exec(html)?.[1] ?? '').join('');
    expect(others).not.toContain('>Handed over<');
    fake.on('handOver', () => ok({ ok: true, id: 'BATCH-2026-001' }));
    const handOver = createActionController({ def: handOverJob, api: fake.api, queries, newKey: () => 'k1' });
    await handOver.run({ jobId: 'MO-2026-117', version: 1 });
    await flush();
    expect(fake.callsOf('handOver')[0].input).toEqual({ jobId: 'MO-2026-117', version: 1 });
    expect(fake.callsOf('readJobTracker')).toHaveLength(2);
    expect(handOverJob.affects?.({ jobId: 'MO-2026-117', version: 1 }, undefined).map((r) => r.op)).toEqual(['readJob', 'readJobTracker', 'readOverdueJobs']);
  });
  it('a stopped card keeps its step buttons disabled with the stopped sentence', async () => {
    const stopped = {
      ok: true,
      lanes: { sent: [], accepted: [card('MO-2026-130', 'accepted', { stopped: true })], on_bench: [], ready: [] },
      overdue: [],
      total: 1,
    };
    const { queries } = await cacheWith(ok(stopped));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    const lane = /<section aria-label="Accepted">(.*?)<\/section>/.exec(html)?.[1] ?? '';
    expect(lane).toContain('Stopped. Only the owner can start it again.');
    expect(lane).toContain('This job is stopped. Only the owner can start it again.');
    expect(lane).toMatch(/<button[^>]*disabled=""[^>]*>On the bench</);
  });
  it('AC2: the karigar filter asks the server for one karigar and shows what it answers', async () => {
    const only = { ok: true, lanes: { sent: [card('MO-2026-120', 'sent', { karigar: { id: 'KG-04', name: 'Vijay Kumar' } })], accepted: [], on_bench: [], ready: [] }, overdue: [], total: 1 };
    expect(jobTrackerQuery('KG-04').input).toEqual({ karigarId: 'KG-04' });
    expect(jobTrackerQuery().input).toEqual({});
    const filtered = await cacheWith(ok(only), 'KG-04');
    expect(filtered.fake.callsOf('readJobTracker')[0].input).toEqual({ karigarId: 'KG-04' });
    const { queries } = await cacheWith(ok(only));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    expect(html).toContain('Vijay Kumar · KG-04');
    expect(html).not.toContain('Lakshmi Devi');
  });
  it('AC3: a job the server leaves out (handed over, cancelled) shows in no lane', async () => {
    const { queries } = await cacheWith(ok({ ok: true, lanes: { sent: [], accepted: [], on_bench: [], ready: [] }, overdue: [], total: 0 }));
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    expect(html).toContain('No open jobs.');
    expect(html).not.toMatch(/MO-2026-\d+/);
  });
  it('AC5: a failed read shows the error with Try again', async () => {
    const { queries } = await cacheWith(networkFail());
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries });
    expect(html).toContain('The job tracker could not be loaded.');
    expect(html).toContain('Try again');
  });
  it('AC5: offline, the card actions are disabled and say why', async () => {
    const { queries } = await cacheWith(ok(seven));
    const connection = createConnectionStore({ windowLike: { navigator: { onLine: false }, addEventListener: () => {}, removeEventListener: () => {} } });
    const html = renderAs('Rajesh Verma', 'staff', <JobTracker />, { queries, connection });
    expect(html).toMatch(/<button(?=[^>]*disabled="")[^>]*>Ready</);
    expect(html).toContain(connection.getSnapshot().reason);
  });
  it('AC5: a karigar cannot open the tracker; staff and the owner can', () => {
    expect(canOpenRoute('karigar', 'job-tracker')).toBe(false);
    expect(canOpenRoute('staff', 'job-tracker')).toBe(true);
    expect(canOpenRoute('owner', 'job-tracker')).toBe(true);
  });
  it('accepting or cancelling reads the tracker again; a cancel also reads the pool', async () => {
    const { queries, fake } = await cacheWith(ok(seven));
    fake.on('acceptJob', () => ok({ ok: true }));
    fake.on('cancelJob', () => ok({ ok: true }));
    const accept = createActionController({ def: acceptJob, api: fake.api, queries, newKey: () => 'k1' });
    await accept.run({ jobId: 'MO-2026-113', version: 1, confirmedDate: '2026-11-17' });
    await flush();
    expect(fake.callsOf('readJobTracker')).toHaveLength(2);
    expect(cancelJob.affects?.({ jobId: 'MO-2026-113', version: 1, reason: 'Customer cancelled' }, undefined).map((r) => r.op)).toEqual(
      expect.arrayContaining(['readJobTracker', 'readOverdueJobs', 'readPoolBalance', 'listPoolEntries']),
    );
  });
});
