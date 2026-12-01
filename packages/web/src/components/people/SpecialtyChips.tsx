import { useQuery } from '../../query/use-query';
import { referenceQuery } from '../reference/ReferencePicker';
import { cn, QueryBoundary } from '../ui';
/** One toggle chip; the state is its aria-checked, never colour alone. */
export function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onClick}
      className={cn('min-h-11 rounded-lg border px-4 text-sm font-semibold', on ? 'border-gold bg-gold-soft text-gold-ink' : 'border-line-2 bg-surface text-ink-3 hover:bg-paper')}
    >
      {on ? '✓ ' : ''}
      {children}
    </button>
  );
}
/**
 * What a karigar is best at, from the shop's specialty list (EP-15-S5), active entries in the
 * owner's order. A saved specialty outside the list stays on offer so it can be unticked. The
 * karigar operations still take the names (FU-028).
 */
export function SpecialtyChips({ value, onChange, error }: { value: string[]; onChange: (next: string[]) => void; error?: string }) {
  const query = useQuery(referenceQuery('specialties'));
  const listed = (query.data?.entries ?? []).filter((e) => e.status === 'active').map((e) => e.name);
  const choices = [...listed, ...value.filter((s) => !listed.includes(s))];
  return (
    <fieldset>
      <legend className="mb-1 block text-sm font-semibold text-ink-2">What they are best at</legend>
      <QueryBoundary label="specialty list" query={query}>
        <div className="flex flex-wrap gap-2">
          {choices.map((s) => (
            <Chip key={s} on={value.includes(s)} onClick={() => onChange(value.includes(s) ? value.filter((x) => x !== s) : [...value, s])}>
              {s}
            </Chip>
          ))}
        </div>
      </QueryBoundary>
      {error && <p className="mt-1 text-[13px] font-semibold text-stop">{error}</p>}
    </fieldset>
  );
}
