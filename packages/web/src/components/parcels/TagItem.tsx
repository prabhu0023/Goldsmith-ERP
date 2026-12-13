import { Check, ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  alsoOnItemLabel,
  capacityWarning,
  checkHuidFormat,
  KIND_NOT_ON_LIST_HINT,
  kindFilledNotice,
  type LivePresenceOther,
  notInParcelMessage,
  PARCEL_MESSAGES,
  sentBackByLabel,
} from '@goldsmith/shared';
import { uploadImage, type UploadAnswer } from '../../api/files-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useParcelPresence } from '../../live/use-live';
import { useNavigation } from '../../shell/navigation';
import { ProblemBanner } from '../problems/ProblemBanner';
import { PrintTagButton } from '../stock/print/PrintTagButton';
import { CategoryPicker, PurityPicker, referenceQuery, SubTypePicker, subTypeQuery } from '../reference/ReferencePicker';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, QueryBoundary, SectionLabel, Select, StepFrame, cn } from '../ui';
import {
  grossToSend,
  type KindLeft,
  kindsLeft,
  type ParcelDetail,
  type ParcelPiece,
  parcelQuery,
  pureGold,
  reserveTag,
  reservedTagTaken,
  saveTag,
  stillToTag,
  updateTag,
} from './parcel-queries';
import { ScalePicker, WeightField } from './ScaleAndWeights';
import { TagWeightCard } from './TagWeightCard';
import { linksById, photoLinksQuery } from '../stock/stock-queries';
import { isKundanPiece, settingPcsToSend, slipRows, slipTotal, slipTypes, visibleTypes } from './stone-slip';
import { useScaleChoice } from './scale-queries';
import { useRefetchWhenBack } from './use-parcel-live';
/** A photo added on the form: the uploaded file id and the name it was picked under. */
export interface TagPhoto {
  id: string;
  name: string;
  /** A local preview of a photo picked on this form (object URL); saved photos load theirs from the server. */
  previewUrl?: string;
}
/**
 * The tag's photos as square thumbnails, each with a remove button, and an Add tile at the end. A
 * photo picked on this form shows its local preview; a saved one (a re-tag) loads its thumbnail.
 */
export function TagPhotoGrid({
  photos,
  uploading,
  onRemove,
  onPick,
}: {
  photos: readonly TagPhoto[];
  uploading: boolean;
  onRemove: (id: string) => void;
  onPick: (files: FileList | null) => void;
}) {
  const saved = photos.filter((p) => !p.previewUrl).map((p) => p.id);
  const urls = linksById(useQuery(photoLinksQuery(saved, 'thumbnail')).data);
  return (
    <ul className="flex flex-wrap gap-3">
      {photos.map((p, i) => {
        const src = p.previewUrl ?? urls.get(p.id);
        return (
          <li key={p.id} className="relative h-24 w-24 overflow-hidden rounded-lg border border-line bg-paper">
            {src ? (
              <img src={src} alt={`View ${i + 1}`} className="h-full w-full object-cover" />
            ) : (
              <span className="flex h-full w-full items-center justify-center text-xs text-ink-3">Photo {i + 1}</span>
            )}
            <button
              type="button"
              aria-label={`Remove photo ${i + 1}`}
              onClick={() => onRemove(p.id)}
              className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-surface/90 text-ink shadow"
            >
              <X size={14} />
            </button>
          </li>
        );
      })}
      <li>
        <label className="flex h-24 w-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-2 bg-surface text-xs font-semibold text-ink-2">
          <ImagePlus size={18} />
          {uploading ? 'Uploading…' : photos.length === 0 ? 'Add photo' : 'Add more'}
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            className="sr-only"
            disabled={uploading}
            onChange={(e) => {
              onPick(e.target.files);
              e.target.value = '';
            }}
          />
        </label>
      </li>
    </ul>
  );
}
/**
 * Uploads the picked files one by one, in the order picked (S7 AC1). The first refusal stops the
 * rest and is returned as the server's sentence; the photos uploaded before it are kept (S7 AC2).
 */
export async function uploadInOrder(
  files: readonly { file: Blob; name: string }[],
  upload: (file: Blob, name: string) => Promise<UploadAnswer> = uploadImage,
): Promise<{ added: TagPhoto[]; error: string | null }> {
  const added: TagPhoto[] = [];
  for (const f of files) {
    const r = await upload(f.file, f.name);
    if (!r.ok) return { added, error: r.message };
    added.push({ id: r.id, name: f.name });
  }
  return { added, error: null };
}
/**
 * The hint for a picked kind that is not on the parcel's list, or whose listed count is already
 * tagged (S11 AC2), else null. It is only a hint: any active kind can be saved, and the owner sees
 * the difference at the match.
 */
export function kindNotice(kinds: readonly KindLeft[], kindId: string): string | null {
  if (kindId === '') return null;
  const picked = kinds.find((k) => k.kindId === kindId);
  if (!picked) return KIND_NOT_ON_LIST_HINT;
  return picked.left <= 0 ? kindFilledNotice(picked.count, picked.kind) : null;
}
/** Who else is on this item ("Deepak Rao is also on item 8") and everyone else tagging the parcel (S12). */
export function presenceLines(others: readonly LivePresenceOther[], pieceId: string | null, itemNo: number) {
  return {
    onItem: others.filter((o) => pieceId !== null && o.pieceId === pieceId).map((o) => alsoOnItemLabel(o.name, itemNo)),
    onParcel: [...new Set(others.map((o) => o.name))],
  };
}
/**
 * Whether the form is frozen (S13 AC1, AC4): a released parcel always; a stopped one unless this is
 * the piece the owner asked to re-check.
 */
export function frozenReason(parcel: Pick<ParcelDetail, 'status' | 'resolution' | 'recheckTagNo'>, editing?: Pick<ParcelPiece, 'tagNo'>): string | null {
  if (parcel.status === 'released') return PARCEL_MESSAGES.released;
  if (parcel.status !== 'stopped') return null;
  const recheck = parcel.resolution === 'rechecking' && editing !== undefined && parcel.recheckTagNo === editing.tagNo;
  return recheck ? null : PARCEL_MESSAGES.stopped;
}
/**
 * Step 2 (EP-21-S5, S6, S7, S11, S12, S13): tag one item. Every weight is typed off the scale and
 * nothing is pre-filled. A `pieceId` param (the tag number) opens a saved piece for a re-tag.
 */
export function TagItem() {
  const { route, go } = useNavigation();
  const parcelId = route.params?.parcelId ?? '';
  const pieceTagNo = route.params?.pieceId ?? '';
  if (!parcelId) {
    return (
      <StepFrame step={2} title="Tag one item" subtitle="Choose a parcel first.">
        <Button onClick={() => go('parcels')}>Back to parcels</Button>
      </StepFrame>
    );
  }
  return <TagScreen key={`${parcelId}:${pieceTagNo}`} parcelId={parcelId} pieceTagNo={pieceTagNo} />;
}
function TagScreen({ parcelId, pieceTagNo }: { parcelId: string; pieceTagNo: string }) {
  const { go } = useNavigation();
  const query = useQuery(parcelQuery(parcelId));
  // Events on the parcel channel sent while the stream was cut are not replayed, so read it again (S11 AC4).
  useRefetchWhenBack(query.refetch);
  const parcel = query.data?.parcel;
  const editing = pieceTagNo ? parcel?.pieces.find((p) => p.tagNo === pieceTagNo) : undefined;
  const reserve = useAction(reserveTag);
  const [reserved, setReserved] = useState<string | null>(null);
  // Bumped by this person's own save: the form opens fresh for the next item, with empty weights.
  // Another person's save does not remount it, so what is typed here stays (S11 AC2, S13 AC2).
  const [saves, setSaves] = useState(0);
  const wantsNumber = parcel !== undefined && !pieceTagNo && (reserved === null || reservedTagTaken(parcel, reserved));
  const run = reserve.run;
  useEffect(() => {
    if (!wantsNumber) return;
    void run({}).then((r) => {
      if (r.ok) setReserved(r.data.tagNo);
    });
  }, [wantsNumber, run]);
  const others = useParcelPresence(parcelId, pieceTagNo || reserved);
  return (
    <QueryBoundary label="parcel" query={query}>
      {parcel &&
        (parcel.weighings.length === 0 ? (
          <StepFrame step={1} title="Weigh the parcel first" subtitle="Tags are drawn against the parcel's weights, so it has to be weighed before anything is tagged.">
            <Button variant="primary" onClick={() => go('parcel-arrival', { parcelId })}>
              Weigh the parcel
            </Button>
          </StepFrame>
        ) : pieceTagNo && !editing ? (
          <StepFrame step={2} title={`Re-tag ${pieceTagNo}`}>
            <Notice tone="stop">{notInParcelMessage(pieceTagNo)}</Notice>
          </StepFrame>
        ) : (
          <TagForm
            key={saves}
            parcel={parcel}
            editing={editing}
            reservedTagNo={reserved}
            others={others}
            onSaved={() => {
              setSaves((n) => n + 1);
              setReserved(null);
            }}
          />
        ))}
    </QueryBoundary>
  );
}
/** The sub-type held after the kind changes from `before` to `after`: kept for the same kind, else cleared (it belongs to one category). */
export const subTypeAfterKindChange = (before: string, after: string, subTypeId: string): string => (before === after ? subTypeId : '');
export interface TagFormProps {
  parcel: ParcelDetail;
  editing?: ParcelPiece;
  /** The tag number reserved for a new piece; null while it is on its way. */
  reservedTagNo: string | null;
  others: readonly LivePresenceOther[];
  onSaved: () => void;
}
export function TagForm({ parcel, editing, reservedTagNo, others, onSaved }: TagFormProps) {
  const { go } = useNavigation();
  const kinds = kindsLeft(parcel, editing);
  const tagged = parcel.progress.tagged;
  const expected = parcel.progress.expected;
  const itemNo = editing ? editing.itemNo : tagged + 1;
  const frozen = frozenReason(parcel, editing);
  const recheck = parcel.status === 'stopped' && frozen === null;
  const [kindId, setKindId] = useState(editing?.kindId ?? kinds.find((k) => k.left > 0)?.kindId ?? '');
  const [subTypeId, setSubTypeId] = useState(editing?.subTypeId ?? '');
  // A sub-type belongs to one category, so choosing another category clears it.
  const pickKind = (id: string) => {
    setSubTypeId(subTypeAfterKindChange(kindId, id, subTypeId));
    setKindId(id);
  };
  const [tagNo, setTagNo] = useState(editing?.tagNo ?? reservedTagNo ?? '');
  // A number reserved after the form opened (or again, because another save took it, S11 AC3)
  // replaces the shown one unless the person typed their own.
  const shownReserved = useRef(reservedTagNo);
  useEffect(() => {
    if (editing || reservedTagNo === null) return;
    const before = shownReserved.current;
    shownReserved.current = reservedTagNo;
    setTagNo((t) => (t === '' || t === before ? reservedTagNo : t));
  }, [editing, reservedTagNo]);
  const [huid, setHuid] = useState(editing?.huid ?? '');
  const [huidError, setHuidError] = useState<string | null>(null);
  const [purityId, setPurityId] = useState(editing?.purityId ?? '');
  // Style, collection and description are no longer asked on the tag form; a re-tag keeps what was saved.
  const styleId = editing?.styleId ?? '';
  const collection = editing?.collection ?? '';
  const [size, setSize] = useState(editing?.size ?? '');
  const note = editing?.note ?? '';
  const [trayNo, setTrayNo] = useState(editing?.trayNo ? String(editing.trayNo) : '');
  const [photos, setPhotos] = useState<TagPhoto[]>(editing?.photoFileIds.map((id) => ({ id, name: id })) ?? []);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // The scale comes from the registry and is pinned to the default once known (EP-14-S9). The
  // weights always start empty, also on a re-tag (BR-21-1, S9 AC4).
  const choice = useScaleChoice();
  const { defaultId } = choice;
  const [scaleId, setScaleId] = useState(defaultId ?? '');
  useEffect(() => setScaleId((id) => (id === '' && defaultId ? defaultId : id)), [defaultId]);
  const scale = choice.scaleOf(scaleId);
  const [gross, setGross] = useState('');
  const [stone, setStone] = useState('');
  // The stone slip: one box per stone type, keyed by the type's code. A re-tag starts from what was saved.
  const [slip, setSlip] = useState<Record<string, string>>(() => Object.fromEntries((editing?.stones ?? []).map((s) => [s.typeId, s.weightG])));
  const [wax, setWax] = useState(editing?.waxG ?? '');
  const categories = useQuery(referenceQuery('categories')).data?.entries ?? [];
  const styles = useQuery(referenceQuery('styles')).data?.entries ?? [];
  const styleName = styles.find((e) => e.id === styleId)?.name;
  const subTypeName = useQuery(subTypeQuery()).data?.entries.find((e) => e.id === subTypeId)?.name;
  const kundan = isKundanPiece(styleName, subTypeName);
  // Setting pieces are a count (stone_count), never part of the stone weight.
  const [settingPcs, setSettingPcs] = useState(editing?.stoneCount == null ? '' : String(editing.stoneCount));
  const types = slipTypes(useQuery(referenceQuery('inclusionTypes')).data?.entries ?? [], (editing?.stones ?? []).map((s) => s.typeId));
  const useSlip = types.length > 0;
  const slipSum = useSlip ? slipTotal(types, slip, kundan, wax) : null;
  const stoneShown = useSlip ? (slipSum ?? '') : stone;
  const [formError, setFormError] = useState<string | null>(null);
  const save = useAction(saveTag);
  const update = useAction(updateTag);
  const action = editing ? update : save;
  const gold = pureGold([{ gross, stone: stoneShown }]);
  const filled = kindNotice(kinds, kindId);
  const listed = kinds.map((k) => ({ id: k.kindId, remaining: Math.max(0, k.left) }));
  const pieceId = editing ? editing.tagNo : reservedTagNo;
  const presence = presenceLines(others, pieceId, itemNo);
  const trays = parcel.weighings.length > 1 ? parcel.weighings : [];
  const lastItem = !editing && tagged + 1 >= expected;
  const addPhotos = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    setUploadError(null);
    setUploading(true);
    const files = Array.from(list, (file) => ({ file, name: file.name }));
    const out = await uploadInOrder(files);
    // Uploads go in order and stop at the first refusal, so added[i] is files[i].
    const withPreview = out.added.map((p, i) => ({ ...p, previewUrl: URL.createObjectURL(files[i].file) }));
    setPhotos((ps) => [...ps, ...withPreview]);
    setUploadError(out.error);
    setUploading(false);
  };
  const submit = async (stop: boolean) => {
    setFormError(null);
    if (!kindId) return setFormError('Pick the kind of item from the list.');
    const pcs = settingPcsToSend(kundan, settingPcs, editing?.stoneCount ?? null);
    if (!pcs.ok) return setFormError(pcs.message);
    const picked = kinds.find((k) => k.kindId === kindId);
    const input = {
      parcelId: parcel.id,
      tagNo: tagNo.trim(),
      kindId,
      ...(subTypeId ? { subTypeId } : {}),
      // The tag takes the kind's name (the list's own wording when the parcel lists it); a re-tag of the same kind keeps the name it was saved with.
      name: (editing && editing.kindId === kindId ? editing.name : '') || picked?.kind || categories.find((c) => c.id === kindId)?.name || '',
      ...(huid.trim() ? { huid: huid.trim().toUpperCase() } : {}),
      ...(purityId ? { purityId } : {}),
      ...(styleId ? { styleId } : {}),
      ...(collection.trim() ? { collection: collection.trim() } : {}),
      ...(size.trim() ? { size: size.trim() } : {}),
      // Setting pieces are asked for on a Kundan piece only; any other re-tag keeps the figure saved before.
      ...(pcs.value != null ? { stoneCount: pcs.value } : {}),
      grossG: grossToSend(gross),
      stoneG: stoneShown.trim(),
      ...(useSlip ? { inclusions: slipRows(types, slip, kundan) } : {}),
      ...(useSlip && kundan && wax.trim() ? { waxG: wax.trim() } : {}),
      scaleId: choice.resolve(scaleId) ?? '',
      ...(trayNo ? { trayNo: Number(trayNo) } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      photoFileIds: photos.map((p) => p.id),
    };
    const r = editing ? await update.run({ ...input, version: editing.version }) : await save.run(input);
    if (!r.ok) return;
    if (stop) return go('parcels');
    if (editing) return go('parcel-qc', { parcelId: parcel.id, pieceId: editing.tagNo });
    if (lastItem) return go('parcel-match', { parcelId: parcel.id });
    onSaved();
  };
  return (
    <StepFrame
      step={2}
      maxStep={tagged >= expected ? 3 : 2}
      onStep={(st) => (st === 1 ? go('parcel-arrival', { parcelId: parcel.id }) : go('parcel-match', { parcelId: parcel.id }))}
      title={editing ? `Re-tag ${editing.tagNo}` : `Tag item ${Math.min(itemNo, expected)} of ${expected}`}
      subtitle="Put the piece on the balance and read each figure off. Nothing is pre-filled. Every piece is its own weight."
    >
      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <aside className="space-y-4">
          <Card>
            <SectionLabel className="mb-2">This parcel</SectionLabel>
            <p className="text-sm text-ink-2">
              <span className="font-mono text-[15px] font-semibold text-ink">{parcel.id}</span> · {parcel.karigar.name}
            </p>
            <p className="mt-3 text-[26px] font-semibold leading-tight text-ink">
              {tagged} of {expected} <span className="text-sm font-normal text-ink-3">items tagged so far</span>
            </p>
            <p className="mt-1 flex justify-between text-sm text-ink-3">
              pure gold so far <span className="font-mono text-ink-2 tabular">{parcel.netSoFarG} g</span>
            </p>
            <div className="mt-3 h-1.5 rounded-full bg-closed-soft" role="progressbar" aria-valuemin={0} aria-valuemax={expected} aria-valuenow={tagged}>
              <div className="h-1.5 rounded-full bg-gold" style={{ width: `${expected ? (tagged / expected) * 100 : 0}%` }} />
            </div>
            {presence.onParcel.length > 0 && <p className="mt-3 text-sm text-ink-2">Also tagging: {presence.onParcel.join(', ')}</p>}
          </Card>
          <TagWeightCard parcel={parcel} />
          <Card>
            <SectionLabel className="mb-2">Still to tag</SectionLabel>
            {stillToTag(parcel).length === 0 ? (
              <p className="text-sm text-ink-2">Every item on the list has a tag.</p>
            ) : (
              <ul className="space-y-1 text-sm text-ink-2">
                {stillToTag(parcel).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
          </Card>
          {parcel.pieces.length > 0 && (
            <Card>
              <SectionLabel className="mb-2">Tagged</SectionLabel>
              <ul className="space-y-1">
                {parcel.pieces.map((p) => {
                  const canOpen = parcel.status === 'open' || (parcel.resolution === 'rechecking' && parcel.recheckTagNo === p.tagNo);
                  return (
                    <li key={p.tagNo}>
                      <button
                        type="button"
                        disabled={!canOpen}
                        onClick={() => go('parcel-tag', { parcelId: parcel.id, pieceId: p.tagNo })}
                        className={cn(
                          'flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm',
                          p.tagNo === editing?.tagNo ? 'bg-gold-soft font-semibold text-ink' : 'text-ink-2',
                          canOpen && 'hover:bg-closed-soft',
                        )}
                      >
                        <Check size={14} className="shrink-0 text-live" />
                        <span className="font-mono">{p.tagNo}</span>
                        <span className="truncate text-ink-3">{p.retag ? sentBackByLabel(p.retag.byName) : p.kind}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </aside>
        <div className="space-y-5">
          <ProblemBanner targetKind="parcel" targetId={parcel.id} />
          {frozen && <Notice tone="stop">{frozen}</Notice>}
          {recheck && <Notice tone="wait">The owner asked for {editing?.tagNo} to be weighed again. Type the figures fresh off the scale.</Notice>}
          {editing?.retag && (
            <Notice tone="wait">
              {sentBackByLabel(editing.retag.byName)}
              {editing.retag.reason && <> · {editing.retag.reason}</>}
            </Notice>
          )}
          {presence.onItem.map((line) => (
            <Notice key={line} tone="wait">
              {line}
            </Notice>
          ))}
          {editing && (
            <Card>
              <div className="flex flex-wrap items-center gap-3">
                <PrintTagButton tagNos={[editing.tagNo]} label="Print label" />
                <p className="text-sm text-ink-3">Prints the saved tag. Save the tag first if you changed anything.</p>
              </div>
            </Card>
          )}
          {!frozen && !editing && expected > 0 && tagged >= expected ? (
            <Card>
              <p className="mb-3 text-[15px] text-ink-2">Every item on the list is tagged.</p>
              <Button variant="primary" onClick={() => go('parcel-match', { parcelId: parcel.id })}>
                Go to match and release
              </Button>
            </Card>
          ) : (
            <fieldset disabled={frozen !== null} className="space-y-5">
              <Card>
                <SectionLabel className="mb-3">What it is</SectionLabel>
                <div className="grid items-start gap-4 sm:grid-cols-2">
                  <div>
                    <CategoryPicker
                      label="Kind of item"
                      value={kindId}
                      onChange={pickKind}
                      listed={listed}
                      listedLabel="On this parcel"
                      otherLabel="Other kinds"
                    />
                    {filled ? (
                      <p className="mt-1 text-[13px] font-semibold text-wait">{filled}</p>
                    ) : (
                      <p className="mt-1 text-[13px] text-ink-3">Kinds on this parcel's list come first. Any other kind can be picked.</p>
                    )}
                  </div>
                  <Field label="New tag number" hint={editing ? 'The tag on this piece.' : 'Given by the system. Write this on the tag.'}>
                    <Input value={tagNo} readOnly aria-readonly="true" tabIndex={-1} className="cursor-default bg-paper font-mono" />
                  </Field>
                  <div className="empty:hidden">
                    <SubTypePicker label="Sub-type" categoryId={kindId} value={subTypeId} onChange={setSubTypeId} />
                  </div>
                  <PurityPicker label="Purity" value={purityId} onChange={setPurityId} />
                  <Field label="Hallmark HUID" error={huidError ?? undefined}>
                    <Input
                      value={huid}
                      onChange={(e) => setHuid(e.target.value.toUpperCase())}
                      onBlur={() => {
                        const c = checkHuidFormat(huid);
                        setHuidError(c.ok ? null : c.message);
                      }}
                      placeholder="From the hallmark"
                      className="font-mono"
                    />
                  </Field>
                  <Field label="Size">
                    <Input value={size} maxLength={40} onChange={(e) => setSize(e.target.value)} placeholder="28 inches" />
                  </Field>
                  {trays.length > 0 && (
                    <Field label="Which tray is it from?">
                      <Select value={trayNo} onChange={(e) => setTrayNo(e.target.value)}>
                        <option value="">Pick a tray</option>
                        {trays.map((w) => (
                          <option key={w.trayNo} value={String(w.trayNo)}>
                            {w.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                </div>
                <p className="mb-2 mt-5 text-sm font-semibold text-ink-2">Photos · {photos.length} added</p>
                <TagPhotoGrid photos={photos} uploading={uploading} onRemove={(id) => setPhotos(photos.filter((x) => x.id !== id))} onPick={(files) => void addPhotos(files)} />
                {uploadError && <p className="mt-2 text-[13px] font-semibold text-stop">{uploadError}</p>}
              </Card>
              <Card>
                <SectionLabel className="mb-3">What it weighs · on the balance</SectionLabel>
                <ScalePicker value={scaleId} onChange={setScaleId} label="Which scale is this piece on?" />
                <p className="mb-3 mt-1 text-sm text-ink-3">Remembered for the next piece. Change it when you move to another scale.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <WeightField
                    label="On the scale now"
                    value={gross}
                    onChange={setGross}
                    hint={editing ? `Was ${editing.grossG} g` : undefined}
                    warning={scale ? capacityWarning(scale, gross) : null}
                  />
                  {useSlip ? (
                    <Field label="Stone weight (total of the slip)" hint={editing ? `Was ${editing.stoneG} g` : 'Adds up from the boxes below.'}>
                      <p className="font-mono text-lg tabular text-ink" data-testid="slip-total">
                        {slipSum ?? '—'} g
                      </p>
                    </Field>
                  ) : (
                    <WeightField label="Stones, kemp, lac on this piece" value={stone} onChange={setStone} hint={editing ? `Was ${editing.stoneG} g` : undefined} />
                  )}
                </div>
                {useSlip && (
                  <div className="mt-4">
                    <p className="mb-2 text-sm font-semibold text-ink-2">Stones on this piece · grams, taken off the gross</p>
                    <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                      {visibleTypes(types, kundan).map((t) => (
                        <WeightField key={t.id} label={t.name} value={slip[t.id] ?? ''} onChange={(v) => setSlip((cur) => ({ ...cur, [t.id]: v }))} />
                      ))}
                      {kundan && <WeightField label="Wax weight" value={wax} onChange={setWax} />}
                      {kundan && (
                        <Field label="Setting pcs">
                          <Input inputMode="numeric" value={settingPcs} onChange={(e) => setSettingPcs(e.target.value)} />
                        </Field>
                      )}
                    </div>
                  </div>
                )}
                <div className="mt-5 flex items-center justify-between gap-4 rounded-xl bg-gold-soft px-4 py-3">
                  <div>
                    <p className="text-xs font-bold uppercase tracking-[0.1em] text-gold-ink">Pure gold in this piece</p>
                    <p className={gold ? 'mt-1 font-mono text-sm text-ink-2 tabular' : 'mt-1 text-sm text-ink-2'}>{gold ? gold.formula : 'On the scale less the stones'}</p>
                  </div>
                  <p className="font-mono text-[22px] font-semibold text-ink tabular">{gold ? `${gold.netG} g` : '—'}</p>
                </div>
                <p className="mt-3 text-sm text-ink-3">This piece is drawn against the parcel total. It does not match until all {expected} are in.</p>
                <div className="mt-4">
                  <ActionError
                    refusal={formError ? { message: formError } : action.refusal}
                    maybeNotSaved={action.maybeNotSaved}
                    onRetry={() => void action.retry()}
                    busy={action.busy}
                  />
                </div>
                <div className="mt-5 flex flex-wrap gap-3">
                  <ActionButton variant="primary" size="lg" busy={action.busy} disabledReason={uploading ? 'Wait for the photos to upload.' : undefined} onClick={() => void submit(false)}>
                    {editing ? 'Save tag' : lastItem ? 'Save tag · go to match' : `Save tag · go to item ${tagged + 2}`}
                  </ActionButton>
                  {!editing && (
                    <ActionButton size="lg" busy={action.busy} disabledReason={uploading ? 'Wait for the photos to upload.' : undefined} onClick={() => void submit(true)}>
                      Save and stop here
                    </ActionButton>
                  )}
                  <Button variant="quiet" size="lg" onClick={() => go('parcels')}>
                    Cancel
                  </Button>
                </div>
              </Card>
            </fieldset>
          )}
          <Card className="bg-paper">
            <SectionLabel className="mb-2">Why nothing is pre-filled</SectionLabel>
            <p className="text-sm text-ink-2">
              Every piece weighs something different, so there is no standard piece. The scale figure is always typed fresh, never guessed from the last one.
            </p>
          </Card>
        </div>
      </div>
    </StepFrame>
  );
}
