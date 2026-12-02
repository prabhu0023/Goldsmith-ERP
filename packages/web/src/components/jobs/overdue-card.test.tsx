import { PrototypeStoreProvider } from '@prototype';
import { describe, expect, it } from 'vitest';
import { routeTitles } from '../../nav';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { OwnerDecisions } from '../home/OwnerDecisions';
import { overdueJobsQuery } from './job-queries';
import { OverdueJobsCard, overdueDetail, overdueTitle } from './OverdueJobsCard';
const two = {
  ok: true,
  count: 2,
  jobs: [
    { id: 'MO-2026-111', karigar: { id: 'KG-03', name: 'Mahesh Soni' }, overdueDays: 3, reminded: true },
    { id: 'MO-2026-112', karigar: { id: 'KG-01', name: 'Lakshmi Devi' }, overdueDays: 1, reminded: true },
  ],
};
const none = { ok: true, count: 0, jobs: [] };
async function cacheWith(answer: ReturnType<typeof ok>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readOverdueJobs', () => answer);
  queries.subscribe(overdueJobsQuery, () => {});
  await flush();
  return queries;
}
const decisions = (queries: Awaited<ReturnType<typeof cacheWith>>) =>
  renderAs(
    'Sanjay Seth',
    'owner',
    <PrototypeStoreProvider>
      <OwnerDecisions />
    </PrototypeStoreProvider>,
    { queries },
  );
describe('overdue jobs on Decisions (EP-19-S10)', () => {
  it('AC1: the card reads the count and each karigar, worst first, with the reminder line', async () => {
    const queries = await cacheWith(ok(two));
    const html = renderAs('Sanjay Seth', 'owner', <OverdueJobsCard />, { queries });
    expect(html).toContain('2 karigar jobs past their agreed date');
    expect(html).toContain('Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically');
    expect(overdueTitle(1)).toBe('1 karigar job past its agreed date');
    expect(overdueDetail([{ ...two.jobs[1], reminded: false }])).toBe('Lakshmi Devi 1 day over');
  });
  it('AC1: on Decisions it shows under Running late and counts as one item there', async () => {
    const html = decisions(await cacheWith(ok(two)));
    expect(html).toContain('2 karigar jobs past their agreed date');
    expect(html).not.toContain('past the agreed date</p>');
  });
  it('AC2: "See tracker" opens the job tracker', async () => {
    const html = renderAs('Sanjay Seth', 'owner', <OverdueJobsCard />, { queries: await cacheWith(ok(two)) });
    expect(html).toContain('See tracker');
    expect(routeTitles['job-tracker']).toBe('Karigar jobs');
  });
  it('AC4: with no overdue job the card is not shown, on its own or on Decisions', async () => {
    const queries = await cacheWith(ok(none));
    expect(renderAs('Sanjay Seth', 'owner', <OverdueJobsCard />, { queries })).toBe('');
    expect(decisions(queries)).not.toContain('karigar job');
  });
  it('a failed read shows its own error and leaves the rest of Decisions alone', async () => {
    const html = decisions(await cacheWith(networkFail()));
    expect(html).toContain('The overdue karigar jobs could not be loaded.');
    expect(html).toContain('Went through without you today');
  });
});
