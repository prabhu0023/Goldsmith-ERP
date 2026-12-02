import { karigarDueLabel } from '@goldsmith/shared';
import { Briefcase, Coins, User } from 'lucide-react';
import { useState } from 'react';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { Button, QueryBoundary, StatusChip, cn } from '../ui';
import { KarigarJobSheet } from './KarigarJobSheet';
import { jobLine, type MyJob, myBenchQuery, myProfileQuery } from './karigar-queries';
type Tab = 'jobs' | 'gold' | 'me';
const TABS: readonly { id: Tab; label: string; icon: typeof Briefcase }[] = [
  { id: 'jobs', label: 'Jobs', icon: Briefcase },
  { id: 'gold', label: 'Gold', icon: Coins },
  { id: 'me', label: 'Me', icon: User },
];
export const EMPTY_BENCH = 'Nothing on your bench. New work from the desk shows up here.';
/** "Vijay Kumar · KG-04" from the karigar's own record, else the session's name. */
export const karigarTitle = (profile: { name: string; id: string } | null | undefined, fallback: string): string =>
  profile ? `${profile.name} · ${profile.id}` : fallback;
/**
 * The karigar phone (`k-jobs`, EP-20-S2, S3, S11): the bench from the server, filtered to the
 * signed-in karigar (EP-20-S1). Jobs, Gold and Me tabs; a job opens its sheet.
 */
export function KarigarPortal() {
  const { user } = useSession();
  const profile = useQuery(myProfileQuery);
  const [tab, setTab] = useState<Tab>('jobs');
  const [openId, setOpenId] = useState<string | null>(null);
  const subtitle = tab === 'jobs' ? (openId ? 'Job sheet' : 'My jobs') : tab === 'gold' ? 'Gold with me' : 'About me';
  return (
    <div className="flex min-h-full flex-col">
      <header className="border-b border-line bg-surface px-4 py-3">
        <p className="truncate text-[15px] font-semibold text-ink">{karigarTitle(profile.data?.profile, user.name)}</p>
        <h1 className="text-[15px] text-ink-3">{subtitle}</h1>
      </header>
      <div className="flex-1 space-y-4 p-4">
        {tab === 'jobs' && openId && <KarigarJobSheet jobId={openId} onBack={() => setOpenId(null)} />}
        {tab === 'jobs' && !openId && <JobsTab onOpen={setOpenId} />}
        {tab === 'gold' && <p className="text-[15px] text-ink-2">Gold with me</p>}
        {tab === 'me' && <MeTab />}
      </div>
      <nav aria-label="Phone tabs" className="sticky bottom-0 grid grid-cols-3 border-t border-line bg-surface">
        {TABS.map((t) => {
          const Icon = t.icon;
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              aria-current={on ? 'page' : undefined}
              onClick={() => {
                setTab(t.id);
                setOpenId(null);
              }}
              className={cn('flex min-h-14 flex-col items-center justify-center gap-0.5 text-[15px] font-semibold', on ? 'text-gold-ink' : 'text-ink-3')}
            >
              <Icon size={20} aria-hidden />
              {t.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
/** The open jobs by agreed date, and the jobs delivered this year (EP-20-S3). */
export function JobsTab({ onOpen }: { onOpen: (jobId: string) => void }) {
  const bench = useQuery(myBenchQuery);
  const b = bench.data;
  return (
    <QueryBoundary label="jobs" query={bench} size="karigar">
      {b && (
        <>
          <section aria-label="My jobs" className="space-y-3">
            <h2 className="text-[15px] font-bold uppercase tracking-[0.1em] text-ink-4">My jobs · {b.jobs.length}</h2>
            {b.jobs.length === 0 && <p className="rounded-xl border border-line bg-surface p-4 text-[15px] text-ink-2">{EMPTY_BENCH}</p>}
            {b.jobs.map((j) => (
              <JobCard key={j.code} job={j} onOpen={() => onOpen(j.code)} />
            ))}
          </section>
          <div className="rounded-xl border border-line bg-surface p-4">
            <p className="text-[15px] font-semibold text-ink">Finished jobs</p>
            <p className="text-[15px] text-ink-3">{b.finishedThisYear} delivered this year</p>
          </div>
        </>
      )}
    </QueryBoundary>
  );
}
function JobCard({ job, onOpen }: { job: MyJob; onOpen: () => void }) {
  const { shopToday } = useSession();
  const due = karigarDueLabel(job.agreedDate, shopToday());
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        'block min-h-14 w-full rounded-xl border bg-surface p-4 text-left shadow-sm active:bg-paper',
        due?.late ? 'border-stop border-l-4' : 'border-line',
      )}
    >
      <span className="flex items-start justify-between gap-2">
        <span className="text-[17px] font-semibold text-ink">{job.title ?? 'Job'}</span>
        <span className={cn('whitespace-nowrap text-[15px] font-semibold', due?.late ? 'text-stop' : 'text-ink-3')}>{due?.text ?? 'No date agreed yet'}</span>
      </span>
      <span className="mt-0.5 block text-[15px] text-ink-3">{[jobLine(job), job.code].filter(Boolean).join(' · ')}</span>
      <span className="mt-2 block text-[15px] text-ink-2">
        Target <b className="font-mono">{job.targetGrossG}</b> g · gold <b className="font-mono">{job.targetNetG}</b> g
      </span>
      <span className="mt-2 block">
        <StatusChip kind="job" value={job.stopped ? 'stopped' : job.status} size="karigar" />
      </span>
    </button>
  );
}
/** The Me tab: "Sign out" for now; EP-20 item 5 adds the profile (EP-16-S12). */
function MeTab() {
  const { signOut } = useSession();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-3">
      <Button
        size="lg"
        block
        onClick={() => {
          setError(null);
          void signOut().then(setError);
        }}
      >
        Sign out
      </Button>
      {error && (
        <p role="alert" className="text-[15px] font-semibold text-stop">
          {error}
        </p>
      )}
    </div>
  );
}
