import { useState } from 'react';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { Button, QueryBoundary } from '../ui';
import { myProfileQuery, wastagePercent } from './karigar-queries';
export const NOT_LINKED = 'Your account is not linked to a karigar record yet. Ask the owner to link it.';
/**
 * The Me tab (EP-16-S12, EP-20-S2 AC5): the karigar's own record from Read My karigar profile,
 * keyed from the session, and "Sign out". An account with no linked record gets a plain sentence.
 */
export function MeTab() {
  const profile = useQuery(myProfileQuery);
  const p = profile.data?.profile;
  return (
    <div className="space-y-4">
      <QueryBoundary label="your details" query={profile} size="karigar">
        {p === null && <p className="rounded-xl border border-line bg-surface p-4 text-[15px] text-ink-2">{NOT_LINKED}</p>}
        {p && (
          <section aria-label="About me" className="rounded-xl border border-line bg-surface">
            <p className="border-b border-line p-4 text-[17px] font-semibold text-ink">
              {p.name} · {p.id}
            </p>
            <dl className="divide-y divide-line">
              <Row label="Phone" value={p.phone ?? 'Not recorded'} />
              <Row label="Workshop" value={p.workshopLocation ?? 'Not recorded'} />
              <Row label="Best at" value={p.specialties.length > 0 ? p.specialties.join(', ') : 'Not recorded'} />
              <Row label="Allowance" value={`${wastagePercent(p.wastageBp)} wastage allowed`} />
              <Row label="Finished jobs" value={String(p.finishedJobs)} />
            </dl>
          </section>
        )}
      </QueryBoundary>
      <SignOut />
    </div>
  );
}
function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="p-4">
      <dt className="text-[15px] text-ink-3">{label}</dt>
      <dd className="text-[17px] text-ink">{value}</dd>
    </div>
  );
}
function SignOut() {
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
