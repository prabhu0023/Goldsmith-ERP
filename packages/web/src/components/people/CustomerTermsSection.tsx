import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Field, Input, QueryBoundary } from '../ui';
import {
  hasTermsErrors,
  readCustomerTermsQuery,
  setCustomerTermsAction,
  termsFormErrors,
  termsFormFrom,
  termsInput,
} from './customer-terms-queries';
import type { CustomerTerms, TermsErrors, TermsForm } from './customer-terms-queries';
/**
 * "Touch and stone terms" of one customer: the touch add-on per category, in touch points, and the
 * rate per stone type, in rupees per gram. Everyone on the shop floor sees the figures; only the
 * owner and the finance team can change them (the server checks it again).
 */
export function CustomerTermsSection({ customerId }: { customerId: string }) {
  const { can, inTeam } = useSession();
  const terms = useQuery(readCustomerTermsQuery(customerId));
  const canEdit = can('setCustomerTerms') && inTeam('finance');
  return (
    <QueryBoundary label="touch and stone terms" query={terms}>
      {terms.data &&
        (canEdit ? (
          <TermsEditor key={JSON.stringify(termsFormFrom(terms.data))} customerId={customerId} terms={terms.data} />
        ) : (
          <TermsReadOnly terms={terms.data} />
        ))}
    </QueryBoundary>
  );
}
function TermsReadOnly({ terms }: { terms: CustomerTerms }) {
  return (
    <div className="space-y-3">
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        {terms.addOns.map((a) => (
          <div key={a.categoryId} className="contents">
            <dt className="text-ink-3">{a.name}</dt>
            <dd className="font-mono font-semibold text-ink tabular">{a.addOn === null ? 'Not set' : `${a.addOn} points`}</dd>
          </div>
        ))}
      </dl>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
        {terms.stoneRates.map((r) => (
          <div key={r.inclusionTypeId} className="contents">
            <dt className="text-ink-3">{r.name}</dt>
            <dd className="font-mono font-semibold text-ink tabular">{r.ratePerGram === null ? 'Not set' : `${r.ratePerGram} rupees per gram`}</dd>
          </div>
        ))}
      </dl>
      <p className="text-ink-3">Only the owner and the finance team can change these.</p>
    </div>
  );
}
function TermsEditor({ customerId, terms }: { customerId: string; terms: CustomerTerms }) {
  const [form, setForm] = useState<TermsForm>(() => termsFormFrom(terms));
  const [errors, setErrors] = useState<TermsErrors>({ addOns: {}, stoneRates: {} });
  const save = useAction(setCustomerTermsAction);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = termsFormErrors(form);
    setErrors(found);
    if (hasTermsErrors(found)) return;
    void save.run(termsInput(customerId, form));
  };
  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-ink-3">Touch add-on per category, in touch points (for example 7.4). Leave a box empty for no add-on.</p>
      {terms.addOns.map((a) => (
        <Field key={a.categoryId} label={a.retired ? `${a.name} (retired)` : a.name} hint="touch points" error={errors.addOns[a.categoryId]}>
          <Input
            value={form.addOns[a.categoryId] ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, addOns: { ...f.addOns, [a.categoryId]: e.target.value } }))}
            inputMode="decimal"
            autoComplete="off"
          />
        </Field>
      ))}
      <p className="text-ink-3">Rate per stone type, in rupees per gram (for example 500). Leave a box empty for no rate.</p>
      {terms.stoneRates.map((r) => (
        <Field key={r.inclusionTypeId} label={r.retired ? `${r.name} (retired)` : r.name} hint="rupees per gram" error={errors.stoneRates[r.inclusionTypeId]}>
          <Input
            value={form.stoneRates[r.inclusionTypeId] ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, stoneRates: { ...f.stoneRates, [r.inclusionTypeId]: e.target.value } }))}
            inputMode="decimal"
            autoComplete="off"
          />
        </Field>
      ))}
      <ActionButton type="submit" variant="primary" busy={save.busy}>
        Save terms
      </ActionButton>
      <ActionError refusal={save.refusal} maybeNotSaved={save.maybeNotSaved} onRetry={() => void save.retry()} busy={save.busy} />
    </form>
  );
}
