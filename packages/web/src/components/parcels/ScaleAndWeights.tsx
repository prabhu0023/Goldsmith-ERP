import { scaleOptionLabel } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { Field, Input, QueryBoundary, Select } from '../ui';
import { rememberScale, useScaleChoice } from './scale-queries';

/**
 * Pick the scale from the server's registry (EP-14). Its readability sets how exact the match must
 * be. An empty or retired `value` shows the remembered scale, else the first active one; a pick
 * is remembered for the session.
 */
export function ScalePicker({ value, onChange, label = 'Which scale is this on?' }: { value: string; onChange: (id: string) => void; label?: string }) {
  const choice = useScaleChoice();
  const remember = useAction(rememberScale);
  return (
    <QueryBoundary label="scales" query={choice.query}>
      {choice.scales && (
        <Field label={label}>
          <Select
            value={choice.resolve(value) ?? ''}
            onChange={(e) => {
              onChange(e.target.value);
              void remember.run({ scaleId: e.target.value });
            }}
          >
            {choice.scales.map((s) => (
              <option key={s.id} value={s.id}>
                {scaleOptionLabel(s.name, s.readabilityUnits)}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </QueryBoundary>
  );
}

/** A typed weight in grams. Never pre-filled. A `warning` (not shown by colour alone) replaces the hint. */
export function WeightField({
  label,
  value,
  onChange,
  hint,
  warning,
  error,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string;
  warning?: string | null;
  error?: string;
  className?: string;
}) {
  const shownHint = warning ? (
    <span role="status" className="font-semibold text-wait">
      ⚠ {warning}
    </span>
  ) : (
    hint
  );
  return (
    <Field label={label} hint={shownHint} error={error} className={className}>
      <div className="flex items-center gap-2">
        <Input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0.0000"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="font-mono text-lg tabular"
          aria-invalid={!!error}
        />
        <span className="w-7 shrink-0 text-sm text-ink-3">g</span>
      </div>
    </Field>
  );
}
