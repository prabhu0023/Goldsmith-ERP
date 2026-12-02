import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { AttentionCard, QueryBoundary } from '../ui';
import { days, overdueJobsQuery } from './job-queries';
import type { OverdueJob } from './job-queries';
/** "2 karigar jobs past their agreed date", "1 karigar job past its agreed date". */
export const overdueTitle = (count: number): string =>
  count === 1 ? '1 karigar job past its agreed date' : `${count} karigar jobs past their agreed date`;
/** "Mahesh Soni 3 days over · Lakshmi Devi 1 day over · both reminded automatically". */
export function overdueDetail(jobs: readonly OverdueJob[]): string {
  const parts = jobs.map((j) => `${j.karigar.name} ${days(j.overdueDays)} over`);
  const reminded = jobs.filter((j) => j.reminded).length;
  if (reminded > 0) {
    const who = reminded === jobs.length ? (jobs.length === 1 ? '' : jobs.length === 2 ? 'both ' : 'all ') : `${reminded} of ${jobs.length} `;
    parts.push(`${who}reminded automatically`);
  }
  return parts.join(' · ');
}
/**
 * Running late on Decisions (EP-19-S10): the jobs past their agreed date, read from the server,
 * worst first. Nothing when none is late; its own loading and error states, so a failed read
 * leaves the rest of the page alone.
 */
export function OverdueJobsCard() {
  const { go } = useNavigation();
  const overdue = useQuery(overdueJobsQuery);
  const d = overdue.data;
  return (
    <QueryBoundary label="overdue karigar jobs" query={overdue}>
      {d && d.count > 0 && (
        <AttentionCard tone="wait" title={overdueTitle(d.count)} detail={overdueDetail(d.jobs)} action={{ label: 'See tracker', onClick: () => go('job-tracker') }} />
      )}
    </QueryBoundary>
  );
}
