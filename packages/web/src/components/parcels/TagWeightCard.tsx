import { Plus, Scale } from 'lucide-react';
import { useState } from 'react';
import type { TagWeightUnit } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { ActionButton, ActionError, Button, Card, Field, Input, SectionLabel } from '../ui';
import type { ParcelVerdict } from './match-queries';
import { type ParcelDetail, recordParcelTagWeight } from './parcel-queries';
import { ScalePicker } from './ScaleAndWeights';
import { useScaleChoice } from './scale-queries';
/** The request the card sends: the value as typed, the unit chosen, and the scale when one is known (EP-21-S15). */
export function tagWeightInput(parcel: Pick<ParcelDetail, 'id' | 'version'>, value: string, unit: TagWeightUnit, scaleId: string | undefined) {
  return { parcelId: parcel.id, version: parcel.version, tagWeight: { value: value.trim(), unit }, ...(scaleId ? { scaleId } : {}) };
}
/**
 * Weigh the tags on their own (EP-21-S15). The paper tags are cut off and weighed apart; this is
 * added to the pieces when the parcel is matched. Optional: nothing on the screen waits for it, and
 * a parcel without one counts it as 0.
 */
export function TagWeightCard({ parcel }: { parcel: ParcelDetail }) {
  const saved = parcel.tagWeight;
  const open = parcel.status === 'open';
  const [changing, setChanging] = useState(false);
  const [value, setValue] = useState('');
  const [scaleId, setScaleId] = useState('');
  const choice = useScaleChoice();
  const record = useAction(recordParcelTagWeight);
  const submit = async () => {
    const r = await record.run(tagWeightInput(parcel, value, 'mg', choice.resolve(scaleId)));
    if (r.ok) {
      setValue('');
      setChanging(false);
    }
  };
  const showForm = open && changing;
  const cancel = () => {
    setValue('');
    setChanging(false);
  };
  return (
    <Card>
      <SectionLabel className="mb-2">Tags · weighed apart</SectionLabel>
      {!showForm && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {saved ? (
            <p className="text-[15px] text-ink">
              <span className="font-mono font-semibold tabular">{saved.text}</span>
              {saved.byName && <span className="text-ink-3"> · by {saved.byName}</span>}
            </p>
          ) : (
            <p className="text-sm text-ink-3">Not entered · counted as 0</p>
          )}
          {open && (
            <Button size="sm" variant={saved ? 'quiet' : 'secondary'} icon={saved ? undefined : <Plus size={14} />} onClick={() => setChanging(true)}>
              {saved ? 'Change' : 'Add tag weight'}
            </Button>
          )}
        </div>
      )}
      {showForm && (
        <div className="space-y-3">
          <p className="text-sm text-ink-3">Cut the tags off and weigh them on their own. This is added to the pieces when the parcel is matched.</p>
          <Field label="Weight of the tags">
            <div className="flex items-center gap-2">
              <Input inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => setValue(e.target.value)} className="font-mono text-lg tabular" />
              <span className="w-7 shrink-0 text-sm text-ink-3">mg</span>
            </div>
          </Field>
          <ScalePicker value={scaleId} onChange={setScaleId} label="Which scale are the tags on?" />
          <ActionError refusal={record.refusal} maybeNotSaved={record.maybeNotSaved} onRetry={() => void record.retry()} busy={record.busy} />
          <div className="flex flex-wrap items-center gap-2">
            <ActionButton busy={record.busy} icon={<Scale size={16} />} onClick={() => void submit()}>
              Save the tag weight
            </ActionButton>
            <Button variant="quiet" onClick={cancel}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
/** Why the tags add up to what they do: "Pieces X g + tag weight Y = Z g", or a quiet note that none was entered (EP-23-S15). */
export function TagWeightBreakdown({ verdict: v, className }: { verdict: ParcelVerdict; className?: string }) {
  if (v.tagWeight.entered) {
    return (
      <p className={className ?? 'mt-3 font-mono text-sm text-ink-2 tabular'}>
        Pieces {v.pieces.grossG} g + tag weight {v.tagWeight.text} = {v.tags.grossG} g
      </p>
    );
  }
  if (v.status !== 'open') return null;
  return <p className={className ?? 'mt-3 text-sm text-ink-3'}>Tag weight not entered. Counted as 0.</p>;
}
