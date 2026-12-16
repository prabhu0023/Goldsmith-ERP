import { ADDED_WITHIN, HUID_FILTERS, WEIGHT_BANDS } from '@goldsmith/shared';
import { SlidersHorizontal, X } from 'lucide-react';
import { Button, Field, Select } from '../ui';
import { activeFilterCount, activeFilters, facetOptions, type StockFacets, type StockFilters } from './stock-queries';

/** The id the Filters button points at (aria-controls), and the button's own id. */
export const FILTER_PANEL_ID = 'stock-filter-panel';
export const FILTER_TOGGLE_ID = 'stock-filter-toggle';
/** Puts focus back on the Filters button, after a control that had it has gone. */
const focusToggle = () => document.getElementById(FILTER_TOGGLE_ID)?.focus();

/**
 * The "Filters" button that sits in the search row. It opens and closes the panel and carries the
 * number of filters set, so a closed panel still says that the list is narrowed.
 */
export function FilterToggle({ count, open, onToggle }: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <Button id={FILTER_TOGGLE_ID} icon={<SlidersHorizontal size={16} aria-hidden />} aria-expanded={open} aria-controls={FILTER_PANEL_ID} onClick={onToggle}>
      Filters
      {count > 0 && (
        <span className="rounded-full bg-gold px-2 text-xs font-bold text-ink">
          {count}
          <span className="sr-only"> set</span>
        </span>
      )}
    </Button>
  );
}

/**
 * The stock filters under the search row. Closed, it shows one removable tag per filter that is set
 * (and "Clear all"), so the narrowing is never hidden. Open, it shows the five dropdowns, each with a
 * visible label, in two groups: what the piece is, and its weight and tagging. A choice applies at
 * once: there is no Apply button. "Any" is the empty value. Controlled: the page holds the filters
 * and whether the panel is open. Escape closes the panel.
 */
export function StockFilterPanel({
  filters,
  facets,
  open,
  onChange,
  onClear,
  onClose,
}: {
  filters: StockFilters;
  facets: StockFacets | undefined;
  open: boolean;
  onChange: (next: StockFilters) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const count = activeFilterCount(filters);
  const set = (key: keyof StockFilters) => (e: { target: { value: string } }) => onChange({ ...filters, [key]: e.target.value });
  const data = (key: 'category' | 'purity', label: string, any: string, list: readonly string[] | undefined) => (
    <Field label={label}>
      <Select value={filters[key]} onChange={set(key)}>
        <option value="">{any}</option>
        {facetOptions(list, filters[key]).map((v) => (
          <option key={v} value={v}>
            {v}
          </option>
        ))}
      </Select>
    </Field>
  );
  if (!open) {
    if (count === 0) return null;
    return (
      <ul aria-label="Filters set" className="mb-4 flex flex-wrap items-center gap-2">
        {activeFilters(filters).map((f) => (
          <li key={f.key}>
            <Button
              size="sm"
              className="rounded-full border-line-2 bg-gold-soft text-ink-2"
              icon={<X size={14} aria-hidden />}
              aria-label={`Remove filter ${f.text}`}
              onClick={() => {
                onChange({ ...filters, [f.key]: '' });
                focusToggle();
              }}
            >
              {f.text}
            </Button>
          </li>
        ))}
        <li>
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              onClear();
              focusToggle();
            }}
          >
            Clear all
          </Button>
        </li>
      </ul>
    );
  }
  return (
    <section
      id={FILTER_PANEL_ID}
      aria-label="Filters"
      className="mb-4 rounded-xl border border-line bg-surface p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          onClose();
          focusToggle();
        }
      }}
    >
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
        <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-3 sm:col-span-2 lg:col-span-3">The piece</p>
        {data('category', 'Category', 'Any category', facets?.categories)}
        {data('purity', 'Purity', 'Any purity', facets?.purities)}
        <p className="mt-1 text-xs font-bold uppercase tracking-[0.1em] text-ink-3 sm:col-span-2 lg:col-span-3">Weight and tagging</p>
        <Field label="Pure gold weight">
          <Select value={filters.weight} onChange={set('weight')}>
            <option value="">Any weight</option>
            {WEIGHT_BANDS.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Added within">
          <Select value={filters.within} onChange={set('within')}>
            <option value="">Any time</option>
            {ADDED_WITHIN.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="HUID">
          <Select value={filters.huid} onChange={set('huid')}>
            <option value="">Any HUID</option>
            {HUID_FILTERS.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-line pt-3">
        <p className="mr-auto text-sm text-ink-3">The list updates as you choose.</p>
        {count > 0 && (
          <Button
            variant="quiet"
            onClick={() => {
              onClear();
              focusToggle();
            }}
          >
            Clear all
          </Button>
        )}
        <Button
          onClick={() => {
            onClose();
            focusToggle();
          }}
        >
          Done
        </Button>
      </div>
    </section>
  );
}
