/**
 * Karigar phone fixtures for the tests (not imported by any screen): jobs as readMyBench and
 * readMyJob answer them, and a query cache seeded with answers. The renderAs session's server time
 * is 2026-10-01T18:40Z, so its shop date (Asia/Kolkata) is 2026-10-02.
 */
import { createConnectionStore } from '../../query/connection';
import { createQueryClient, type QueryDef } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
type Answer = ReturnType<typeof ok>;
import { type MyJob, myProfileQuery } from './karigar-queries';
export const TODAY = '2026-10-02';
export const myJob = (code: string, over: Partial<MyJob> = {}): MyJob => ({
  code,
  title: 'Peacock Ruby Pendant',
  style: 'Antique',
  qty: 2,
  purity: '22K',
  status: 'accepted',
  dueDate: TODAY,
  confirmedDate: null,
  stopped: false,
  cancelledAt: null,
  referenceImageKey: null,
  brief: null,
  targetGrossG: '18.2000',
  targetNetG: '15.1000',
  toleranceG: '0.5000',
  agreedDate: TODAY,
  overdueDays: 0,
  benchNote: null,
  version: 3,
  ...over,
});
export const VIJAY = { id: 'KG-04', name: 'Vijay Kumar', phone: '9841011114', workshopLocation: null, specialties: [], wastageBp: 80, finishedJobs: 14 };
/** A cache whose reads answered as given; the profile is Vijay's unless `answers` names it. */
export async function seeded(answers: ReadonlyArray<readonly [QueryDef, Answer]>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  const all: ReadonlyArray<readonly [QueryDef, Answer]> = [[myProfileQuery, ok({ ok: true, profile: VIJAY })], ...answers];
  for (const [def, answer] of all) fake.on(def.op, () => answer);
  for (const [def] of all) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake };
}
export const offline = () =>
  createConnectionStore({ windowLike: { navigator: { onLine: false }, addEventListener: () => {}, removeEventListener: () => {} } });
export const reconnecting = () => {
  const c = createConnectionStore({ windowLike: null });
  c.setLiveStatus('reconnecting');
  return c;
};
