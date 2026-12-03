import { halfStepsToGrams, type ScaleField, trimGrams } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import type { ScaleItem } from '../parcels/scale-queries';
import { ActionButton, ActionError, Button, Card, Field, Input, PageHeader, QueryBoundary, SectionLabel, StatusChip } from '../ui';
import {
  allScalesQuery,
  createScaleAction,
  EMPTY_SCALE_FORM,
  formErrors,
  formOf,
  isScaleField,
  type ScaleForm as Form,
  scaleLine,
  counterValue,
  updateScaleAction,
  updateScaleAssignmentAction,
  updateScaleStatusAction,
} from './scale-admin';
/** The add and edit form (EP-14-S3, S5). The same checks as the server, so the owner sees the sentence before sending. */
export function ScaleForm({ scale, onDone }: { scale?: ScaleItem; onDone: () => void }) {
  const create = useAction(createScaleAction);
  const update = useAction(updateScaleAction);
  const save = scale ? update : create;
  const [form, setForm] = useState<Form>(scale ? formOf(scale) : EMPTY_SCALE_FORM);
  const [errors, setErrors] = useState<Partial<Record<ScaleField, string>>>({});
  const change = (patch: Partial<Form>) => setForm((f) => ({ ...f, ...patch }));
  // A refusal that belongs to one field shows under it; any other (a conflict, "retired") shows by the button.
  const serverField = save.refusal && isScaleField(save.refusal.field) ? save.refusal.field : null;
  const shown: Partial<Record<ScaleField, string>> = { ...errors, ...(serverField && save.refusal ? { [serverField]: save.refusal.message } : {}) };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const found = formErrors(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const answer = scale ? await update.run({ scaleId: scale.id, version: scale.version, ...form }) : await create.run(form);
    if (answer.ok) onDone();
  };
  const retry = async () => {
    const answer = await save.retry();
    if (answer.ok) onDone();
  };
  return (
    <form onSubmit={(e) => void submit(e)} className="mt-3 rounded-xl border border-line-2 bg-paper p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Scale name" error={shown.name}>
          <Input value={form.name} onChange={(e) => change({ name: e.target.value })} />
        </Field>
        <Field label="Smallest step (g)" error={shown.readability}>
          <Input value={form.readability} onChange={(e) => change({ readability: e.target.value })} inputMode="decimal" placeholder="0.0001" className="font-mono" />
        </Field>
        <Field label="Heaviest load (g)" error={shown.capacity}>
          <Input value={form.capacity} onChange={(e) => change({ capacity: e.target.value })} inputMode="decimal" placeholder="600" className="font-mono" />
        </Field>
      </div>
      <div className="mt-3">
        <ActionError
          refusal={save.refusal && !serverField ? save.refusal : null}
          maybeNotSaved={save.maybeNotSaved}
          onRetry={() => void retry()}
          busy={save.busy}
        />
      </div>
      <div className="mt-3 flex gap-2">
        <ActionButton type="submit" variant="primary" busy={save.busy}>
          {scale ? 'Save this scale' : 'Add this scale'}
        </ActionButton>
        <Button onClick={onDone}>Cancel</Button>
      </div>
    </form>
  );
}
/** The counter a scale sits at: the owner types it, and empty clears it (EP-14-S8). */
function CounterField({ scale }: { scale: ScaleItem }) {
  const assign = useAction(updateScaleAssignmentAction);
  const [text, setText] = useState(scale.counterKey ?? '');
  const save = (e: FormEvent) => {
    e.preventDefault();
    void assign.run({ scaleId: scale.id, version: scale.version, counterKey: counterValue(text) });
  };
  return (
    <form onSubmit={save} className="mt-2 flex flex-wrap items-end gap-2">
      <Field label="Counter" hint="Where this scale sits. Leave empty for none." className="min-w-[10rem] flex-1">
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Counter 2" />
      </Field>
      <ActionButton type="submit" size="sm" busy={assign.busy}>
        Save counter
      </ActionButton>
      <div className="w-full">
        <ActionError refusal={assign.refusal} maybeNotSaved={assign.maybeNotSaved} onRetry={() => void assign.retry()} busy={assign.busy} />
      </div>
    </form>
  );
}
/** One scale in the list: its name and figures, and for the owner Edit and Retire or Reactivate (EP-14-S5, S7). */
function ScaleRow({ scale, owner, editing, onEdit }: { scale: ScaleItem; owner: boolean; editing: boolean; onEdit: (open: boolean) => void }) {
  const status = useAction(updateScaleStatusAction);
  const retired = scale.status === 'retired';
  const flip = () => void status.run({ scaleId: scale.id, version: scale.version, status: retired ? 'active' : 'retired' });
  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-[12rem] flex-1">
          <p className="text-[15px] font-semibold text-ink">
            {scale.name} {retired && <StatusChip tone="closed" label="Retired" className="ml-2" />}
          </p>
          <p className="text-sm text-ink-3">
            {scaleLine(scale)} <span className="font-mono">· ½ step = {halfStep(scale)} g</span>
            {scale.counterKey && <span> · at {scale.counterKey}</span>}
          </p>
        </div>
        {owner && !retired && (
          <Button size="sm" onClick={() => onEdit(!editing)}>
            {editing ? 'Close' : 'Edit'}
          </Button>
        )}
        {owner && (
          <ActionButton size="sm" busy={status.busy} onClick={flip}>
            {retired ? 'Reactivate' : 'Retire'}
          </ActionButton>
        )}
      </div>
      <div className="mt-2">
        <ActionError refusal={status.refusal} maybeNotSaved={status.maybeNotSaved} onRetry={() => void status.retry()} busy={status.busy} />
      </div>
      {owner && !retired && <CounterField key={`${scale.id}-${scale.version}`} scale={scale} />}
      {editing && !retired && <ScaleForm key={`${scale.id}-${scale.version}`} scale={scale} onDone={() => onEdit(false)} />}
    </li>
  );
}
/** Half of the smallest step, exact: a step of 1 unit (0.0001 g) has a half of 0.00005 g (G10). */
const halfStep = (scale: ScaleItem): string => trimGrams(halfStepsToGrams(scale.readabilityUnits));
/** Screen 14. One match rule with no settings; the only thing set up is the scales in the shop (EP-14). */
export function ScalesRules() {
  const { can } = useSession();
  const owner = can('createScale');
  const query = useQuery(allScalesQuery);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Scales & rules"
        subtitle="One match rule for any parcel that ever arrives. It does not depend on the size of the parcel or the number of pieces. It is worked out from the scales used; nothing is set by hand."
      />
      <Card>
        <SectionLabel>The only rule · it has no settings</SectionLabel>
        <p className="mt-2 text-[15px] text-ink">A parcel matches when every item is tagged and the weight gap is no bigger than the scales could cause.</p>
        <p className="mt-3 rounded-lg bg-paper px-4 py-3 font-mono text-sm text-ink">
          ceiling = sum of ( ½ × the scale's smallest step ) for every weighing taken
        </p>
        <p className="mt-2 text-sm text-ink-3">
          Each weighing can be off by half a step. Add them up. That is the most the instruments alone can explain. The same ceiling applies to gross, stones and pure gold.
        </p>
      </Card>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <SectionLabel>Set up once · the scales in the shop</SectionLabel>
            <p className="mt-1 text-sm text-ink-3">
              Each scale is named once with its smallest step. Every weighing remembers which scale it was on. Staff never retype it.
            </p>
          </div>
          {owner && editing === null && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              Add a scale
            </Button>
          )}
        </div>
        <QueryBoundary label="scales" query={query}>
          <ul className="mt-4 divide-y divide-line">
            {query.data?.items.map((s) => (
              <ScaleRow key={s.id} scale={s} owner={owner} editing={editing === s.id} onEdit={(open) => setEditing(open ? s.id : null)} />
            ))}
          </ul>
        </QueryBoundary>
        {editing === 'new' && <ScaleForm onDone={() => setEditing(null)} />}
        {!owner && <p className="mt-3 text-sm text-ink-3">Only the owner can add or change a scale.</p>}
        <p className="mt-3 text-sm text-ink-3">
          A scale that an open parcel was weighed on cannot be retired, or have its smallest step changed, until that parcel is released. A retired scale is not offered to staff, and old weighings still show its name.
        </p>
      </Card>
      <p className="text-sm text-ink-3">
        No parcel size and no piece count appears in the rule, only grams and the scales used. Trays are never required, but because they sharpen the ceiling and pin a gap to one tray, they are worth using on big parcels.
      </p>
    </div>
  );
}
