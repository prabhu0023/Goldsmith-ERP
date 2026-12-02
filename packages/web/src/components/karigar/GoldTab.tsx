import { useQuery } from '../../query/use-query';
import { QueryBoundary } from '../ui';
import { GOLD_TOLERANCE_LINE, goldAcrossLine, myBenchQuery, myGoldQuery, myProfileQuery, NO_GOLD } from './karigar-queries';
/**
 * "GOLD WITH ME" (EP-20-S9 AC1): the server's figure for the signed-in karigar (EP-18-S11), the
 * jobs it covers and the allowance from his own record, with the ± 500 mg line beside it.
 */
export function GoldSummary() {
  const gold = useQuery(myGoldQuery);
  const profile = useQuery(myProfileQuery);
  const g = gold.data;
  return (
    <section aria-label="Gold with me" className="rounded-xl border border-gold/40 bg-gold-soft p-4">
      <QueryBoundary label="gold with you" query={gold} size="karigar">
        {g && (
          <>
            <p className="text-[15px] font-bold tracking-[0.1em] text-gold-ink">GOLD WITH ME</p>
            <p className="font-mono text-2xl font-semibold text-ink">{g.goldG} g</p>
            <p className="text-[15px] text-ink-2">{goldAcrossLine(g.openJobs, profile.data?.profile?.wastageBp ?? null)}</p>
            <p className="text-[15px] text-ink-3">{GOLD_TOLERANCE_LINE}</p>
          </>
        )}
      </QueryBoundary>
    </section>
  );
}
/** The Gold tab (EP-20-S9 AC2, AC4): the total, then the gold with him on each open job. */
export function GoldTab() {
  const gold = useQuery(myGoldQuery);
  const bench = useQuery(myBenchQuery);
  const titles = new Map((bench.data?.jobs ?? []).map((j) => [j.code, j.title]));
  const jobs = gold.data?.jobs ?? [];
  return (
    <div className="space-y-4">
      <GoldSummary />
      {/* The summary's boundary shows the loading and failed states of the same read. */}
      {gold.data && jobs.length === 0 && <p className="rounded-xl border border-line bg-surface p-4 text-[15px] text-ink-2">{NO_GOLD}</p>}
      {jobs.length > 0 && (
          <ul aria-label="Gold per job" className="divide-y divide-line rounded-xl border border-line bg-surface">
            {jobs.map((j) => (
              <li key={j.jobId} className="flex items-start justify-between gap-3 p-4">
                <span>
                  <span className="block text-[17px] font-semibold text-ink">{titles.get(j.jobId) ?? 'Job'}</span>
                  <span className="block text-[15px] text-ink-3">{j.jobId}</span>
                </span>
                <span className="whitespace-nowrap font-mono text-[17px] font-semibold text-ink">{j.withKarigarG} g</span>
              </li>
            ))}
          </ul>
      )}
    </div>
  );
}
