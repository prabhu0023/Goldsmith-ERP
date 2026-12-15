import type { ReactNode } from 'react';
import { Card, SectionLabel } from '../ui';
/** A numbered section heading, the way the parcel screens number their steps. */
export function NumberedSection({ n, title, hint, children }: { n: number; title: string; hint?: string; children: ReactNode }) {
  return (
    <Card>
      <div className="mb-3 flex items-baseline gap-3">
        <span className="font-mono text-sm font-semibold text-gold-ink">{n}</span>
        <div>
          <SectionLabel>{title}</SectionLabel>
          {hint && <p className="mt-0.5 text-sm text-ink-3">{hint}</p>}
        </div>
      </div>
      {children}
    </Card>
  );
}
/** One row of the one-row totals strip: label over figure. */
export function TotalsStrip({ items }: { items: readonly { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-2 gap-3 rounded-lg border border-line bg-paper px-4 py-3 sm:grid-cols-4">
      {items.map((i) => (
        <div key={i.label}>
          <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-4">{i.label}</dt>
          <dd className="font-mono text-lg font-semibold tabular text-ink">{i.value}</dd>
        </div>
      ))}
    </dl>
  );
}
