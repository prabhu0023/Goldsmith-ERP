import { OctagonAlert } from 'lucide-react';
import { fmtAuditTime, type ProblemTargetKind } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError } from '../ui';
import { clearProblemAction, type ProblemView, problemsOnQuery, roleWord } from './problem-queries';
export const CLEAR_WORDS = 'Clear it and start again';
/**
 * The open problems on one parcel, job or piece (EP-24-S8 AC4, S9, S12), read from the server
 * and refetched by the live events. Anyone may read them; only the owner gets the button to clear
 * one, and the server refuses anyone else (S9 AC1). Nothing shows while there is none, or while
 * the read is loading or not allowed.
 */
export function ProblemBanner({ targetKind, targetId }: { targetKind: ProblemTargetKind; targetId: string }) {
  const read = useQuery(problemsOnQuery(targetKind, targetId));
  const problems = read.data?.problems ?? [];
  if (problems.length === 0) return null;
  return <ProblemBannerList problems={problems} />;
}
function ProblemBannerList({ problems }: { problems: readonly ProblemView[] }) {
  const { role } = useSession();
  const owner = role === 'owner';
  const clear = useAction(clearProblemAction);
  return (
    <div className="space-y-2">
      {problems.map((p) => (
        <div key={p.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-stop/40 border-l-4 border-l-stop bg-stop-soft p-4">
          <OctagonAlert size={20} className="shrink-0 text-stop" aria-hidden />
          <div className="min-w-[12rem] flex-1">
            <p className="text-[15px] font-semibold text-ink">Stopped: {p.text}</p>
            <p className="text-sm text-ink-2">
              {[p.raisedByName, roleWord(p.raisedByRole)].filter(Boolean).join(' · ')} · {fmtAuditTime(p.raisedAt)}
            </p>
            <p className="text-sm text-ink-2">{owner ? 'Only you can start it again.' : 'Only the owner can start it again.'}</p>
          </div>
          {owner && (
            <ActionButton variant="primary" busy={clear.busy} onClick={() => void clear.run({ problemId: p.id })}>
              {CLEAR_WORDS}
            </ActionButton>
          )}
        </div>
      ))}
      <ActionError refusal={clear.refusal} maybeNotSaved={clear.maybeNotSaved} onRetry={() => void clear.retry()} busy={clear.busy} />
    </div>
  );
}
