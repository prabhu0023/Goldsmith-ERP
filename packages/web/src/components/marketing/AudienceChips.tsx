import { AUDIENCES, type Audience } from '@goldsmith/shared';
import { useQuery } from '../../query/use-query';
import { QueryBoundary, cn } from '../ui';
import { audienceLine, audienceQuery, chipLabel } from './broadcast-queries';

/**
 * One chip per audience the server lists ("VIP Bridal · 86", "Everyone · 210") and the line under
 * them with the skipped count (EP-34-S3). Shared by the Broadcast and Catalogue screens so both
 * count and word an audience the same way; the counts come from the server.
 */
export function AudienceChips({ audience, disabled = false, onPick }: { audience: Audience | null; disabled?: boolean; onPick: (a: Audience) => void }) {
  const counts = useQuery(audienceQuery);
  const rows = counts.data?.audiences ?? [];
  const chosen = rows.find((r) => r.audience === audience);
  return (
    <QueryBoundary label="audience counts" query={counts}>
      {counts.data && (
        <>
          <div role="radiogroup" aria-label="Audience" className="flex flex-wrap gap-2">
            {AUDIENCES.map((a) => rows.find((r) => r.audience === a)).flatMap((r) =>
              r ? (
                <button
                  key={r.audience}
                  type="button"
                  role="radio"
                  aria-checked={audience === r.audience}
                  disabled={disabled}
                  onClick={() => onPick(r.audience)}
                  className={cn(
                    'min-h-11 rounded-full border px-4 text-sm font-semibold disabled:opacity-60',
                    audience === r.audience ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-2 hover:bg-paper',
                  )}
                >
                  {chipLabel(r.audience, r.reachable)}
                </button>
              ) : [],
            )}
          </div>
          {chosen && <p className="mt-3 text-sm text-ink-3">{audienceLine(chosen.reachable, chosen.skipped)}</p>}
        </>
      )}
    </QueryBoundary>
  );
}
