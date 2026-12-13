import { Check } from 'lucide-react';
import { useState } from 'react';
import { ago, PARCEL_MESSAGES, reweighText, sentBackByLabel } from '@goldsmith/shared';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { entryLabel, referenceQuery } from '../reference/ReferencePicker';
import { ActionButton, ActionError, Button, Card, Field, Notice, PageHeader, QueryBoundary, QueueReview, SectionLabel, Textarea, cn } from '../ui';
import { type ParcelDetail, type ParcelPiece, parcelQuery, qcTick, sendTagBack, typedUnits } from './parcel-queries';
import { WeightField } from './ScaleAndWeights';
import { useParcelChannel, useRefetchWhenBack } from './use-parcel-live';
/** The first photo of a piece as a signed, expiring link (EP-09-S5, EP-21-S7 AC3). */
export const photoAtTaggingQuery = (fileId: string) => defineQuery({ op: 'readFileLinks', input: { files: [{ fileId, size: 'display' }] } });
/** The frozen notice of the check screen (S13 AC2), else null. */
export function checksFrozen(parcel: Pick<ParcelDetail, 'status'>): string | null {
  if (parcel.status === 'stopped') return PARCEL_MESSAGES.checksPaused;
  if (parcel.status === 'released') return PARCEL_MESSAGES.released;
  return null;
}
/** "Matches", the differs sentence, or null while nothing valid is typed (S8 AC1). */
export function reweighLine(piece: Pick<ParcelPiece, 'grossG'>, typed: string): string | null {
  const tag = typedUnits(piece.grossG);
  const again = typedUnits(typed);
  return tag === null || again === null ? null : reweighText(tag, again);
}
/** "This piece is checked by Rajesh Verma 2 h ago." (who and when are left out when the check did not keep them). */
export function checkedNote(piece: Pick<ParcelPiece, 'check'>, now: number): string {
  const by = piece.check?.byName ? ` by ${piece.check.byName}` : '';
  const at = piece.check?.at ? ` ${ago(Date.parse(piece.check.at), now)}` : '';
  return `This piece is checked${by}${at}.`;
}
/** "Checked — on to piece 5", or "Checked" on the last piece. */
export const checkedLabel = (index: number, total: number): string => (index + 1 < total ? `Checked — on to piece ${index + 2}` : 'Checked');
/** The piece to open: the one asked for, else the first not yet checked, else the first. */
export function pieceIndex(pieces: readonly Pick<ParcelPiece, 'tagNo' | 'checked'>[], wanted: string | undefined): number {
  const at = wanted ? pieces.findIndex((p) => p.tagNo === wanted) : pieces.findIndex((p) => !p.checked);
  return Math.max(0, at);
}
/** Screen 07 (EP-21-S8, S9): three things to confirm for each piece, then on to the next. */
export function QcCheck() {
  const { route, go } = useNavigation();
  const parcelId = route.params?.parcelId ?? '';
  const query = useQuery(parcelQuery(parcelId));
  // A stop, a tag or a send-back by someone else reaches this screen through the parcel channel
  // (S8, S9, S13 AC2); events sent while the stream was cut are not replayed, so read it again.
  useParcelChannel(parcelId);
  useRefetchWhenBack(query.refetch);
  if (!parcelId) {
    return (
      <div>
        <PageHeader title="Check this piece" subtitle="Choose a parcel first." />
        <Button onClick={() => go('parcels')}>Back to parcels</Button>
      </div>
    );
  }
  const parcel = query.data?.parcel;
  return (
    <QueryBoundary label="parcel" query={query}>
      {parcel &&
        (parcel.pieces.length === 0 ? (
          <div>
            <PageHeader title="Check this piece" subtitle="Nothing has been tagged on this parcel yet." />
            <Button onClick={() => go('parcel-tag', { parcelId: parcel.id })}>Tag the first item</Button>
          </div>
        ) : (
          <CheckPiece key={parcel.pieces[pieceIndex(parcel.pieces, route.params?.pieceId)].tagNo} parcel={parcel} index={pieceIndex(parcel.pieces, route.params?.pieceId)} />
        ))}
    </QueryBoundary>
  );
}
export function CheckPiece({ parcel, index }: { parcel: ParcelDetail; index: number }) {
  const { go } = useNavigation();
  const { serverNow, canQc } = useSession();
  const pieces = parcel.pieces;
  const piece = pieces[index];
  const done = piece.checked;
  const frozen = checksFrozen(parcel);
  const [reweigh, setReweigh] = useState('');
  const [hallmark, setHallmark] = useState(done && piece.check?.noHallmark !== true);
  const [noHallmark, setNoHallmark] = useState(done && piece.check?.noHallmark === true);
  const [deductions, setDeductions] = useState(done);
  const [sending, setSending] = useState(false);
  const [reason, setReason] = useState('');
  const tick = useAction(qcTick);
  const back = useAction(sendTagBack);
  const purities = useQuery(referenceQuery('purities'));
  const purity = purities.data?.entries.find((e) => e.id === piece.purityId);
  const line = done ? PARCEL_MESSAGES.reweighMatches : reweighLine(piece, reweigh);
  const agrees = line === PARCEL_MESSAGES.reweighMatches;
  // A sent-back piece is checked only after its re-tag (user decision on review finding 3).
  const sentBack = piece.retag !== null;
  // Some pieces carry no hallmark: either answer settles the step; the server stores which one it was.
  const hallmarkSettled = hallmark || noHallmark;
  const ready = agrees && hallmarkSettled && deductions && !sentBack;
  const grossU = typedUnits(piece.grossG) ?? 0;
  const stoneU = typedUnits(piece.stoneG) ?? 0;
  const share = grossU > 0 ? ((stoneU * 100) / grossU).toFixed(1) : '0.0';
  const tagger = (piece.taggedByName ?? '').split(' ')[0] || 'the tagger';
  const at = (i: number) => go('parcel-qc', { parcelId: parcel.id, pieceId: pieces[i].tagNo });
  const finish = async () => {
    const r = await tick.run({ parcelId: parcel.id, tagNo: piece.tagNo, reweighG: reweigh.trim(), scaleAgrees: agrees, hallmark: hallmarkSettled, noHallmark, deductions });
    if (!r.ok) return;
    const next = pieces.findIndex((p, i) => i !== index && !p.checked);
    if (next >= 0) at(next);
    else go('parcel-match', { parcelId: parcel.id });
  };
  const sendBack = async () => {
    const r = await back.run({ parcelId: parcel.id, tagNo: piece.tagNo, version: piece.version, ...(reason.trim() ? { reason: reason.trim() } : {}) });
    if (r.ok) setSending(false);
  };
  return (
    <div>
      <PageHeader
        title="Check this piece before the parcel is matched"
        subtitle={`Piece ${index + 1} of ${pieces.length} in ${parcel.id}. Three things to confirm, then on to the next.`}
        actions={<Button onClick={() => go('parcel-match', { parcelId: parcel.id })}>Back to the match</Button>}
      />
      {frozen && (
        <div className="mb-4">
          <Notice tone="wait">{frozen}</Notice>
        </div>
      )}
      <QueueReview
        index={index}
        total={pieces.length}
        noun="Piece"
        title={`${parcel.progress.checked} of ${pieces.length} pieces checked`}
        onPrev={() => at(index - 1)}
        onNext={() => at(index + 1)}
      >
        <div className="grid gap-5 lg:grid-cols-[16rem_1fr]">
          <div>
            <PhotoAtTagging piece={piece} />
            <p className="mt-2 text-sm text-ink-3">Photo at tagging</p>
            <h2 className="mt-3 text-lg font-semibold text-ink">{piece.name}</h2>
            <p className="text-sm text-ink-2">
              <span className="font-mono">{piece.tagNo}</span>
              {purity && <> · {entryLabel(purity)}</>}
            </p>
            {piece.taggedByName && (
              <p className="text-sm text-ink-3">
                Tagged by {piece.taggedByName}
                {piece.taggedAt && <> {ago(Date.parse(piece.taggedAt), serverNow())}</>}
              </p>
            )}
            {piece.retag && (
              <p className="mt-2 text-sm font-semibold text-wait">
                {sentBackByLabel(piece.retag.byName)}
                {piece.retag.reason && <> · {piece.retag.reason}</>}
              </p>
            )}
          </div>
          <fieldset disabled={frozen !== null || !canQc} className="space-y-4">
            <SectionLabel>Three things to confirm</SectionLabel>
            <Card>
              <p className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
                <Step n={1} ok={agrees} /> Does the scale agree?
              </p>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-sm font-semibold text-ink-2">Tag says</p>
                  <p className="font-mono text-xl font-medium text-ink tabular">{piece.grossG} g</p>
                </div>
                <WeightField label="You re-weigh" value={done ? (piece.check?.reweighG ?? piece.grossG) : reweigh} onChange={setReweigh} />
              </div>
              {line && <p className={cn('mt-2 text-sm font-semibold', agrees ? 'text-live' : 'text-stop')}>{line}</p>}
            </Card>
            <Card>
              <p className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
                <Step n={2} ok={hallmarkSettled} /> Is the hallmark on the piece?
              </p>
              <p className="text-sm text-ink-2">
                HUID on the tag <span className="font-mono font-semibold text-ink">{piece.huid || 'none entered'}</span>
                {purity && <> · purity {entryLabel(purity)}</>}
              </p>
              <label className="mt-3 flex min-h-11 items-center gap-3 text-[15px] text-ink">
                <input type="checkbox" className="h-5 w-5" checked={hallmark} disabled={done} onChange={(e) => { setHallmark(e.target.checked); if (e.target.checked) setNoHallmark(false); }} />
                I read the hallmark on the piece and it matches
              </label>
              <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
                <input type="checkbox" className="h-5 w-5" checked={noHallmark} disabled={done} onChange={(e) => { setNoHallmark(e.target.checked); if (e.target.checked) setHallmark(false); }} />
                There is no hallmark on this piece
              </label>
            </Card>
            <Card>
              <p className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink">
                <Step n={3} ok={deductions} /> Do the deductions look honest?
              </p>
              <p className="text-sm text-ink-2">
                Stones, kemp and lac <span className="font-mono font-semibold text-ink tabular">{piece.stoneG} g</span> of{' '}
                <span className="font-mono tabular">{piece.grossG} g</span> ({share}% of the piece) · pure gold{' '}
                <span className="font-mono font-semibold text-ink tabular">{piece.netG} g</span>
              </p>
              <label className="mt-3 flex min-h-11 items-center gap-3 text-[15px] text-ink">
                <input type="checkbox" className="h-5 w-5" checked={deductions} disabled={done} onChange={(e) => setDeductions(e.target.checked)} />
                I looked at the stones and lac, and they look right
              </label>
            </Card>
            {sentBack && !done && <Notice tone="wait">{PARCEL_MESSAGES.sentBackRetagFirst}</Notice>}
            <ActionError refusal={tick.refusal ?? back.refusal} maybeNotSaved={tick.maybeNotSaved || back.maybeNotSaved} />
            <div className="flex flex-wrap gap-3">
              {done ? (
                <Notice tone="live">{checkedNote(piece, serverNow())}</Notice>
              ) : !canQc ? (
                <Notice tone="wait">{PARCEL_MESSAGES.qcNeedsQcStaff}</Notice>
              ) : (
                <ActionButton variant="primary" size="lg" busy={tick.busy} disabled={!ready} onClick={() => void finish()}>
                  {checkedLabel(index, pieces.length)}
                </ActionButton>
              )}
              {canQc && !sending && (
                <Button size="lg" onClick={() => setSending(true)}>
                  Send this tag back to {tagger}
                </Button>
              )}
            </div>
            {sending && (
              <Card>
                <Field label="Why it goes back (if you want to say)">
                  <Textarea value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Re-weigh, scale differs by 20 mg" />
                </Field>
                <div className="mt-3 flex flex-wrap gap-3">
                  <ActionButton variant="primary" busy={back.busy} onClick={() => void sendBack()}>
                    Send it back to {tagger}
                  </ActionButton>
                  <Button variant="quiet" onClick={() => setSending(false)}>
                    Keep it
                  </Button>
                </div>
              </Card>
            )}
            <p className="text-sm text-ink-3">
              Checking a piece does not put it on the floor. Once all {pieces.length} are checked, the parcel goes to the match step, and if the weights add up you release it there.
            </p>
          </fieldset>
        </div>
      </QueueReview>
    </div>
  );
}
/** The first photo at tagging, or "No photo" when the tag was saved without one (S7 AC3, AC4). */
function PhotoAtTagging({ piece }: { piece: ParcelPiece }) {
  const first = piece.photoFileIds[0];
  if (!first) {
    return <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-closed-soft text-sm text-ink-3">No photo</div>;
  }
  return <SignedPhoto fileId={first} alt={`${piece.name} at tagging`} />;
}
function SignedPhoto({ fileId, alt }: { fileId: string; alt: string }) {
  const links = useQuery(photoAtTaggingQuery(fileId));
  const url = links.data?.links[0]?.url;
  return (
    <QueryBoundary label="photo" query={links}>
      {url && <img src={url} alt={alt} className="aspect-square w-full rounded-xl object-cover" />}
    </QueryBoundary>
  );
}
function Step({ n, ok }: { n: number; ok: boolean }) {
  return (
    <span className={cn('flex h-6 w-6 items-center justify-center rounded-full text-sm font-bold', ok ? 'bg-live text-white' : 'bg-closed-soft text-ink-3')}>
      {ok ? <Check size={14} /> : n}
    </span>
  );
}
