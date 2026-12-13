import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { alreadyWeighedNotice, capacityWarning, PARCEL_MESSAGES, type TagWeightUnit } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { KarigarPicker } from '../people/KarigarPicker';
import { CategoryPicker } from '../reference/ReferencePicker';
import { ActionButton, ActionError, Button, Card, Field, Input, QueryBoundary, SectionLabel, StepFrame } from '../ui';
import { addParcelWeighings, grossToSend, type ParcelDetail, parcelQuery, pureGold, recordParcelArrival, removeParcelWeighing } from './parcel-queries';
import { ScalePicker, WeightField } from './ScaleAndWeights';
import { TagWeightCard } from './TagWeightCard';
import { pinDefaultScale, useScaleChoice } from './scale-queries';
export interface WeighingRow {
  scaleId: string;
  gross: string;
  stone: string;
}
export interface KindRow {
  kindId: string;
  count: string;
}
/** "That is 12 items to tag in the next step": the rows' counts added up; there is no total field (S2 AC4). */
export function itemsToTag(kinds: readonly KindRow[]): number {
  return kinds.reduce((sum, k) => {
    const n = Number(k.count);
    return sum + (k.count !== '' && Number.isInteger(n) && n > 0 ? n : 0);
  }, 0);
}
export const itemsToTagLine = (n: number): string => `That is ${n} item${n === 1 ? '' : 's'} to tag in the next step`;
/** A kind picked without a whole number of pieces (the prototype's sentence), else null. */
export function kindRowsRefusal(kinds: readonly KindRow[]): string | null {
  const bad = kinds.some((k) => k.kindId !== '' && !(Number.isInteger(Number(k.count)) && Number(k.count) > 0));
  return bad ? 'Every kind of item needs a whole number of pieces.' : null;
}
/**
 * The arrival request from the form: the weighings in order (labels and positions are the
 * server's), the manifest rows that name a kind, and for a parcel with no job its karigar and PO.
 */
export function arrivalInput(
  parcel: Pick<ParcelDetail, 'id' | 'version'> | undefined,
  rows: readonly WeighingRow[],
  kinds: readonly KindRow[],
  who: { karigarId: string; poRef: string },
  resolveScale: (id: string) => string | undefined,
  tagWeight?: { value: string; unit: TagWeightUnit },
) {
  const weighings = rows.map((r) => ({ scaleId: resolveScale(r.scaleId) ?? '', grossG: grossToSend(r.gross), stoneG: r.stone.trim() }));
  const manifest = kinds.filter((k) => k.kindId !== '' && Number(k.count) > 0).map((k) => ({ kindId: k.kindId, count: Number(k.count) }));
  const tags = tagWeight && tagWeight.value.trim() !== '' ? { tagWeight: { value: tagWeight.value.trim(), unit: tagWeight.unit } } : {};
  if (parcel) return { parcelId: parcel.id, version: parcel.version, weighings, manifest, ...tags };
  const poRef = who.poRef.trim();
  return { karigarId: who.karigarId, ...(poRef ? { poRef } : {}), weighings, manifest, ...tags };
}
/**
 * Step 1 (EP-21-S2, S3, S4): weigh the whole parcel, or each tray, then say what is inside. With a
 * `parcelId` it records the arrival of a handed-over parcel; without one it receives a parcel with
 * no job from a picked karigar and an optional PO reference.
 */
export function ParcelArrival() {
  const { route } = useNavigation();
  const parcelId = route.params?.parcelId ?? '';
  if (!parcelId) return <ArrivalForm key="new" />;
  return <HandedOverArrival key={parcelId} parcelId={parcelId} />;
}
function HandedOverArrival({ parcelId }: { parcelId: string }) {
  const query = useQuery(parcelQuery(parcelId));
  const parcel = query.data?.parcel;
  return (
    <QueryBoundary label="parcel" query={query}>
      {parcel && (parcel.weighings.length > 0 ? <AlreadyWeighed parcel={parcel} /> : <ArrivalForm parcel={parcel} />)}
    </QueryBoundary>
  );
}
/** S2 AC5: a weighed parcel shows its saved figures and carries on; trays can still be added or removed before tagging (S3). */
export function AlreadyWeighed({ parcel }: { parcel: ParcelDetail }) {
  const { go } = useNavigation();
  const next = parcel.stage === 3 || parcel.status === 'stopped' ? 'parcel-match' : 'parcel-tag';
  const remove = useAction(removeParcelWeighing);
  // A mistyped tray comes off before the first tag; the last weighing stays (S3).
  const removable = parcel.pieces.length === 0 && parcel.status === 'open' && parcel.weighings.length > 1;
  return (
    <StepFrame step={1} title={alreadyWeighedNotice(parcel.id)} subtitle="Its weights and list are saved. Carry on from where it got to.">
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <Card>
            <SectionLabel className="mb-3">Saved weighings</SectionLabel>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-ink-3">
                  <th className="py-1 font-semibold">Weighing</th>
                  <th className="py-1 font-semibold">Scale</th>
                  <th className="py-1 text-right font-semibold">Everything</th>
                  <th className="py-1 text-right font-semibold">Stones</th>
                  <th className="py-1 text-right font-semibold">Pure gold</th>
                  {removable && <th className="py-1" />}
                </tr>
              </thead>
              <tbody className="font-mono tabular">
                {parcel.weighings.map((w) => (
                  <tr key={w.trayNo}>
                    <td className="py-1 font-sans">{w.label}</td>
                    <td className="py-1">{w.scaleId ?? '—'}</td>
                    <td className="py-1 text-right">{w.grossG} g</td>
                    <td className="py-1 text-right">{w.stoneG} g</td>
                    <td className="py-1 text-right">{w.netG} g</td>
                    {removable && (
                      <td className="py-1 text-right font-sans">
                        <ActionButton
                          variant="ghost"
                          size="sm"
                          busy={remove.busy}
                          icon={<Trash2 size={14} />}
                          aria-label={`Remove ${w.label}`}
                          onClick={() => void remove.run({ parcelId: parcel.id, version: parcel.version, trayNo: w.trayNo })}
                        >
                          Remove this tray
                        </ActionButton>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <ActionError refusal={remove.refusal} maybeNotSaved={remove.maybeNotSaved} />
            <p className="mt-3 font-mono text-[15px] font-semibold text-ink tabular">
              Pure gold {parcel.totals.netG} g · {parcel.totals.grossG} − {parcel.totals.stoneG}
            </p>
          </Card>
          <Card>
            <SectionLabel className="mb-2">What is inside</SectionLabel>
            <ul className="space-y-1 text-sm text-ink-2">
              {parcel.manifest.map((m, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: manifest rows have no id of their own and keep their order
                <li key={i}>
                  {m.kind} · {m.count}
                </li>
              ))}
            </ul>
          </Card>
          {parcel.pieces.length === 0 && parcel.status === 'open' && <AddTray parcel={parcel} />}
          <TagWeightCard parcel={parcel} />
        </div>
        <Card className="lg:self-start">
          <Button variant="primary" onClick={() => go(next, { parcelId: parcel.id })}>
            Carry on with this parcel
          </Button>
        </Card>
      </div>
    </StepFrame>
  );
}
/** Add one more tray to a weighed parcel before any tag is saved (S3 AC4). */
function AddTray({ parcel }: { parcel: ParcelDetail }) {
  const choice = useScaleChoice();
  const { defaultId } = choice;
  const [row, setRow] = useState<WeighingRow>({ scaleId: defaultId ?? '', gross: '', stone: '' });
  useEffect(() => setRow((r) => pinDefaultScale([r], defaultId)[0]), [defaultId]);
  const add = useAction(addParcelWeighings);
  const scale = choice.scaleOf(row.scaleId);
  const trayNo = parcel.weighings.length + 1;
  const submit = async () => {
    const r = await add.run({
      parcelId: parcel.id,
      version: parcel.version,
      weighings: [{ scaleId: choice.resolve(row.scaleId) ?? '', grossG: grossToSend(row.gross), stoneG: row.stone.trim() }],
    });
    if (r.ok) setRow({ scaleId: row.scaleId, gross: '', stone: '' });
  };
  return (
    <Card>
      <SectionLabel className="mb-3">Add Tray {trayNo} · before tagging starts</SectionLabel>
      <ScalePicker value={row.scaleId} onChange={(scaleId) => setRow({ ...row, scaleId })} label="Which scale is this tray on?" />
      <div className="mt-3 grid items-start gap-4 sm:grid-cols-2">
        <WeightField
          label="Everything"
          hint="All on this tray together"
          value={row.gross}
          onChange={(gross) => setRow({ ...row, gross })}
          warning={scale ? capacityWarning(scale, row.gross) : null}
        />
        <WeightField label="Stones & non-gold" hint="Stones, pearls, lac" value={row.stone} onChange={(stone) => setRow({ ...row, stone })} />
      </div>
      <div className="mt-4 space-y-2">
        <ActionError refusal={add.refusal} maybeNotSaved={add.maybeNotSaved} onRetry={() => void add.retry()} busy={add.busy} />
        <ActionButton busy={add.busy} icon={<Plus size={16} />} onClick={() => void submit()}>
          Add Tray {trayNo}
        </ActionButton>
      </div>
    </Card>
  );
}
/** The paper tags cut off and weighed apart, always in mg (EP-21-S15). Optional. */
function TagWeightInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Tags (cut off)" hint="Optional">
      <div className="flex items-center gap-2">
        <Input inputMode="decimal" autoComplete="off" placeholder="0" value={value} onChange={(e) => onChange(e.target.value)} className="font-mono text-lg tabular" />
        <span className="w-7 shrink-0 text-sm text-ink-3">mg</span>
      </div>
    </Field>
  );
}
export function ArrivalForm({ parcel }: { parcel?: ParcelDetail }) {
  const { go } = useNavigation();
  const [karigarId, setKarigarId] = useState('');
  const [poRef, setPoRef] = useState('');
  const [trays, setTrays] = useState(false);
  // A row starts on '' and is pinned to the default scale once that is known, so picking a scale
  // for one tray never moves another (EP-14-S9).
  const choice = useScaleChoice();
  const { defaultId } = choice;
  const [rows, setRows] = useState<WeighingRow[]>([{ scaleId: defaultId ?? '', gross: '', stone: '' }]);
  useEffect(() => setRows((rs) => pinDefaultScale(rs, defaultId)), [defaultId]);
  const [kinds, setKinds] = useState<KindRow[]>([{ kindId: '', count: '' }]);
  const [tagValue, setTagValue] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const arrive = useAction(recordParcelArrival);
  const setRow = (i: number, patch: Partial<WeighingRow>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const setKind = (i: number, patch: Partial<KindRow>) => setKinds(kinds.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const warningFor = (r: WeighingRow) => {
    const scale = choice.scaleOf(r.scaleId);
    return scale ? capacityWarning(scale, r.gross) : null;
  };
  const gold = pureGold(rows);
  const total = itemsToTag(kinds);
  const start = async () => {
    setFormError(null);
    const refusal = kindRowsRefusal(kinds);
    if (refusal) return setFormError(refusal);
    const r = await arrive.run(arrivalInput(parcel, rows, kinds, { karigarId, poRef }, choice.resolve, { value: tagValue, unit: 'mg' }));
    if (r.ok) go('parcel-tag', { parcelId: r.data.id });
  };
  const title = parcel ? `A parcel has arrived from ${parcel.karigar.name}` : 'A parcel has arrived';
  const subtitle = parcel?.jobId ? `Against job ${parcel.jobId} · weigh the whole thing first, then say what is inside` : PARCEL_MESSAGES.noJobSubtitle;
  return (
    <StepFrame step={1} title={title} subtitle={subtitle}>
      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          {!parcel && (
            <Card>
              <SectionLabel className="mb-3">1 · Who sent it</SectionLabel>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <KarigarPicker label="Which karigar?" value={karigarId} onChange={setKarigarId} />
                </div>
                <Field label="Order reference (optional)">
                  <Input value={poRef} maxLength={40} onChange={(e) => setPoRef(e.target.value)} placeholder="PO-2026-915" />
                </Field>
              </div>
            </Card>
          )}
          <Card>
            <SectionLabel className="mb-1">{parcel ? '1' : '2'} · Weigh the whole parcel</SectionLabel>
            <p className="mb-4 text-sm text-ink-3">Put it on the scale as it came, then type what the scale shows.</p>
            <div className="space-y-5">
              {rows.map((r, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a tray is its position; removing one renumbers the rest
                <div key={i} className={trays ? 'rounded-lg border border-line p-4' : ''}>
                  {trays && (
                    <div className="mb-3 flex items-center justify-between">
                      <p className="text-[15px] font-semibold text-ink">Tray {i + 1}</p>
                      {rows.length > 1 && (
                        <Button variant="ghost" size="sm" icon={<Trash2 size={14} />} onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label={`Remove tray ${i + 1}`}>
                          Remove
                        </Button>
                      )}
                    </div>
                  )}
                  <ScalePicker value={r.scaleId} onChange={(scaleId) => setRow(i, { scaleId })} label={trays ? 'Which scale is this tray on?' : 'Which scale is this on?'} />
                  <p className="mb-3 mt-1 text-sm text-ink-3">The scale sets how exact the match must be. Pick the one you are really using.</p>
                  <div className={`grid items-start gap-4 ${trays ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
                    <WeightField
                      label="Everything"
                      hint={trays ? 'All on this tray together' : 'All on the scale together'}
                      value={r.gross}
                      onChange={(gross) => setRow(i, { gross })}
                      warning={warningFor(r)}
                    />
                    <WeightField label="Stones & non-gold" hint="Stones, pearls, lac" value={r.stone} onChange={(stone) => setRow(i, { stone })} />
                    {!trays && <TagWeightInput value={tagValue} onChange={setTagValue} />}
                  </div>
                </div>
              ))}
            </div>
            {trays ? (
              <div className="mt-4 flex flex-wrap gap-2">
                <Button icon={<Plus size={16} />} onClick={() => setRows([...rows, { scaleId: defaultId ?? '', gross: '', stone: '' }])}>
                  Add another tray
                </Button>
                <Button
                  variant="quiet"
                  onClick={() => {
                    setTrays(false);
                    setRows(rows.slice(0, 1));
                  }}
                >
                  Weigh it as one parcel
                </Button>
              </div>
            ) : (
              <p className="mt-4 text-sm text-ink-3">
                Too heavy for this balance?{' '}
                <button type="button" className="font-semibold text-gold-ink underline" onClick={() => setTrays(true)}>
                  Weigh it in trays
                </button>
                . Each tray is its own weighing on its own scale, and they add up.
              </p>
            )}
            {trays && (
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <TagWeightInput value={tagValue} onChange={setTagValue} />
              </div>
            )}
            <div className="mt-5 flex items-center justify-between gap-4 rounded-xl bg-gold-soft px-4 py-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-gold-ink">Pure gold in this parcel</p>
                <p className={gold ? 'mt-1 font-mono text-sm text-ink-2 tabular' : 'mt-1 text-sm text-ink-2'}>{gold ? gold.formula : 'Everything less the stones'}</p>
              </div>
              <p className="font-mono text-[22px] font-semibold text-ink tabular">{gold ? `${gold.netG} g` : '—'}</p>
            </div>
          </Card>
          <Card>
            <SectionLabel className="mb-1">{parcel ? '2' : '3'} · Say what is inside · mixed is fine</SectionLabel>
            <p className="mb-3 text-sm text-ink-3">List the items. Counts add up as you go. You never set a total.</p>
            <div className="space-y-3">
              {kinds.map((k, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a manifest row is its position until it is saved
                <div key={i} className="flex items-end gap-3">
                  <div className="flex-1">
                    <CategoryPicker label={i === 0 ? 'Kind of item' : 'Another kind'} value={k.kindId} onChange={(kindId) => setKind(i, { kindId })} />
                  </div>
                  <Field label="How many" className="w-28">
                    <Input inputMode="numeric" value={k.count} onChange={(e) => setKind(i, { count: e.target.value.replace(/\D/g, '') })} placeholder="0" />
                  </Field>
                  {kinds.length > 1 && (
                    <Button variant="ghost" icon={<Trash2 size={16} />} onClick={() => setKinds(kinds.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`} />
                  )}
                </div>
              ))}
            </div>
            <Button className="mt-4" icon={<Plus size={16} />} onClick={() => setKinds([...kinds, { kindId: '', count: '' }])}>
              Add another kind of item
            </Button>
            <p className="mt-4 text-[15px] font-semibold text-ink">{itemsToTagLine(total)}</p>
          </Card>
        </div>
        <div className="space-y-5 lg:sticky lg:top-4 lg:self-start">
          <Card>
            <SectionLabel className="mb-2">Open the parcel for tagging</SectionLabel>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Pure gold</dt>
                <dd className="font-mono font-semibold text-ink tabular">{gold ? `${gold.netG} g` : '—'}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Items to tag</dt>
                <dd className="font-mono font-semibold text-ink tabular">{total}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-3">Tag weight</dt>
                <dd className={tagValue.trim() ? 'font-mono font-semibold text-ink tabular' : 'text-ink-3'}>{tagValue.trim() ? `${tagValue.trim()} mg` : 'Not entered'}</dd>
              </div>
            </dl>
            <p className="mt-3 text-sm text-ink-2">
              The {total ? `${total} ` : ''}tags plus the tag weight must add up to the parcel weight on this scale. A gap never stops tagging; the owner is told after.
            </p>
            <div className="mt-4 space-y-2">
              <ActionError
                refusal={formError ? { message: formError } : arrive.refusal}
                maybeNotSaved={arrive.maybeNotSaved}
                onRetry={() => void arrive.retry()}
                busy={arrive.busy}
              />
            </div>
            <ActionButton variant="primary" size="lg" block className="mt-5" busy={arrive.busy} onClick={() => void start()}>
              Start tagging · 0 of {total}
            </ActionButton>
            <Button variant="quiet" block className="mt-2" onClick={() => go('parcels')}>
              Back to parcels
            </Button>
          </Card>
          {parcel?.jobId && (
            <Card>
              <SectionLabel className="mb-2">The job it came back from</SectionLabel>
              <p className="font-mono text-sm text-ink-2">{parcel.jobId}</p>
            </Card>
          )}
        </div>
      </div>
    </StepFrame>
  );
}
