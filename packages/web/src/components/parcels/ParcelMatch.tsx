import { Check, Circle } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  bandLine,
  fmtDate,
  fmtTime,
  halfStepsMgText,
  lastDigitLine,
  MATCH_MESSAGES,
  mgText,
  PARCEL_MESSAGES,
  releaseButtonLabel,
  settlesNote,
  taggedLine,
} from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ProblemBanner } from '../problems/ProblemBanner';
import { StopTheLine } from '../problems/StopTheLine';
import { ActionButton, ActionError, Button, Card, MatchGauge, Notice, QueryBoundary, SectionLabel, StatusChip, StepFrame, cn } from '../ui';
import { halfStepsAsGrams, type ParcelVerdict, releaseParcel, signedMg, timesCeiling, unitsAsGrams, verdictQuery } from './match-queries';
import { KindDifference } from './KindDifference';
import { type ParcelDetail, parcelQuery } from './parcel-queries';
import { TagWeightBreakdown } from './TagWeightCard';
import { useParcelChannel, useRefetchWhenBack } from './use-parcel-live';
/** Step 3 (EP-23-S3 to S6): the parcel said against the tags say, the gauge and the release. */
export function ParcelMatch() {
  const { route, go } = useNavigation();
  const parcelId = route.params?.parcelId ?? '';
  const parcel = useQuery(parcelQuery(parcelId));
  const verdict = useQuery(verdictQuery(parcelId));
  // tag.saved and parcel.stopped reach this screen on parcel:<code>; events sent while the
  // stream was cut are not replayed, so both reads run again on reconnect (S3 AC5).
  useParcelChannel(parcelId);
  useRefetchWhenBack(parcel.refetch);
  useRefetchWhenBack(verdict.refetch);
  if (!parcelId) {
    return (
      <StepFrame step={3} title="Match and release" subtitle="Choose a parcel first.">
        <Button onClick={() => go('parcels')}>Back to parcels</Button>
      </StepFrame>
    );
  }
  return (
    <QueryBoundary label="parcel" query={parcel}>
      <QueryBoundary label="verdict" query={verdict}>
        {parcel.data && verdict.data && <MatchView parcel={parcel.data.parcel} verdict={verdict.data.verdict} />}
      </QueryBoundary>
    </QueryBoundary>
  );
}
export function MatchView({ parcel, verdict: v }: { parcel: ParcelDetail; verdict: ParcelVerdict }) {
  const { go } = useNavigation();
  const { role } = useSession();
  const release = useAction(releaseParcel);
  const pieces = parcel.pieces;
  const released = v.status === 'released';
  const stopped = v.status === 'stopped';
  const allChecked = v.tagged > 0 && v.checked === v.tagged;
  const gateOk = v.verdict === 'exact' || v.verdict === 'last_digit';
  const missing = v.expected - v.tagged;
  const halfSteps = v.ceiling.halfSteps;
  const net = v.gapUnits?.net ?? 0;
  const scaleNames = [...new Set(parcel.weighings.map((w) => w.scaleId))].join(', ');
  const rows = [
    { label: 'On the scale', note: 'everything together', said: v.said.grossG, tags: v.tags.grossG, gap: v.gapUnits?.gross ?? 0 },
    { label: 'Stones, pearls, lac', note: 'anything not gold', said: v.said.stoneG, tags: v.tags.stoneG, gap: v.gapUnits?.stone ?? 0 },
    { label: 'Pure gold', note: 'what we are really counting', said: v.said.netG, tags: v.tags.netG, gap: net, bold: true },
  ];
  const run = () => void release.run({ parcelId: parcel.id, version: v.version });
  return (
    <StepFrame
      step={3}
      maxStep={3}
      onStep={(st) => (st === 1 ? go('parcel-arrival', { parcelId: parcel.id }) : go('parcel-tag', { parcelId: parcel.id }))}
      title={`${parcel.id} · ${v.karigar.name}`}
      subtitle={
        <>
          {parcel.poRef ? `Order ${parcel.poRef} · ` : ''}
          {parcel.arrivedAt && `arrived ${fmtDate(Date.parse(parcel.arrivedAt))} ${fmtTime(Date.parse(parcel.arrivedAt))} · `}
          {v.expected} items · weighed on {scaleNames || 'no scale yet'}
        </>
      }
    >
      <div className="space-y-5">
        <ProblemBanner targetKind="parcel" targetId={parcel.id} />
        {released && (
          <Notice tone="live">
            Released by {v.releasedByName} on {v.releasedAt ? `${fmtDate(Date.parse(v.releasedAt))} ${fmtTime(Date.parse(v.releasedAt))}` : ''}. {v.tagged} pieces are in stock.
            {v.resolution === 'loss_accepted' && ' The owner accepted the loss.'}
          </Notice>
        )}
        <Card>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <SectionLabel>Every item on the list must be tagged</SectionLabel>
            <p className="text-[15px] font-semibold text-ink">
              {taggedLine(v.tagged, v.expected)} <span className="font-normal text-ink-3">· no allowance here</span>
            </p>
          </div>
          {pieces.length > 0 && (
            <ul className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {pieces.map((p) => (
                <li key={p.tagNo} className="flex items-center justify-between gap-3 border-b border-line py-1.5 text-sm">
                  <span className="min-w-0 truncate text-ink-2">
                    <span className="font-mono text-ink">{p.tagNo}</span> · {p.name}
                  </span>
                  <span className="font-mono tabular text-ink-2">{p.netG} g</span>
                </li>
              ))}
            </ul>
          )}
          <KindDifference parcel={parcel} />
          {missing > 0 && !stopped && !released && (
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Notice tone="wait">
                {missing} item{missing === 1 ? '' : 's'} still to tag.
              </Notice>
              <Button variant="primary" onClick={() => go('parcel-tag', { parcelId: parcel.id })}>
                Keep tagging
              </Button>
            </div>
          )}
        </Card>
        <Card>
          <SectionLabel className="mb-3">And all three weights must agree</SectionLabel>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[34rem] text-left">
              <thead>
                <tr className="border-b border-line text-xs font-bold uppercase tracking-[0.1em] text-ink-4">
                  <th className="py-2 pr-3 font-bold" />
                  <th className="py-2 pr-3 text-right font-bold">The parcel said</th>
                  <th className="py-2 pr-3 text-right font-bold">The {v.expected} tags say</th>
                  <th className="py-2 text-right font-bold">Gap</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-b border-line last:border-0">
                    <td className="py-3 pr-3">
                      <p className={cn('text-[15px] text-ink', r.bold && 'font-semibold')}>{r.label}</p>
                      <p className="text-sm text-ink-3">{r.note}</p>
                    </td>
                    <td className="py-3 pr-3 text-right font-mono text-lg tabular text-ink">{r.said}</td>
                    <td className="py-3 pr-3 text-right font-mono text-lg tabular text-ink">{v.tagged > 0 ? r.tags : '—'}</td>
                    <td
                      className={cn(
                        'py-3 text-right font-mono text-lg tabular',
                        v.gapUnits === null ? 'text-ink-4' : r.gap === 0 ? 'text-live' : v.verdict === 'mismatch' ? 'font-semibold text-stop' : 'text-wait',
                      )}
                    >
                      {v.gapUnits === null ? '' : signedMg(r.gap)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TagWeightBreakdown verdict={v} />
          {v.gapUnits !== null && (
            <div className="mt-5 max-w-2xl">
              <SectionLabel className="mb-3">The gap on pure gold, either way</SectionLabel>
              <MatchGauge gapG={unitsAsGrams(net)} ceilingG={halfStepsAsGrams(halfSteps)} caption={bandLine(halfSteps, v.ceiling.weighings)} />
            </div>
          )}
        </Card>
        {v.verdict === 'exact' && <Notice tone="live">{MATCH_MESSAGES.everythingMatches}</Notice>}
        {v.verdict === 'last_digit' && v.gapUnits && (
          <Notice tone="wait">
            {lastDigitLine(Math.max(Math.abs(v.gapUnits.gross), Math.abs(v.gapUnits.stone), Math.abs(net)), halfSteps)}. You can release it, and the release is logged.
          </Notice>
        )}
        {v.verdict === 'mismatch' && v.gapUnits && (
          <Notice tone="stop">
            Gold unaccounted for: {mgText(Math.abs(net))} {net < 0 ? 'short' : 'over'}, {timesCeiling(Math.max(Math.abs(v.gapUnits.gross), Math.abs(v.gapUnits.stone), Math.abs(net)), halfSteps)} times
            what rounding could explain. {MATCH_MESSAGES.stoppedNotice}
          </Notice>
        )}
        {v.tagged > 0 && <QcPanel parcel={parcel} open={v.status === 'open'} />}
        {!released && (
          <Card>
            {stopped || v.verdict === 'mismatch' ? (
              <div className="space-y-3">
                <p className="text-[15px] font-semibold text-stop">{MATCH_MESSAGES.stoppedNotice}</p>
                {v.resolution === 'sent_back' && (
                  <p className="text-sm text-ink-2">The owner sent this parcel back to {v.karigar.name}. It reopens at the weighing step when he hands it over again.</p>
                )}
                {v.resolution === 'rechecking' && v.recheckTagNo && (
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-sm text-ink-2">
                      The owner asked for <span className="font-mono font-semibold">{v.recheckTagNo}</span> to be weighed again.
                    </p>
                    <Button variant="primary" onClick={() => go('parcel-tag', { parcelId: parcel.id, pieceId: v.recheckTagNo ?? '' })}>
                      Re-tag {v.recheckTagNo}
                    </Button>
                  </div>
                )}
                {role === 'owner' && (
                  <Button variant="primary" onClick={() => go('parcel-clear', { parcelId: parcel.id })}>
                    Open the owner's screen
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <p className="max-w-xl text-sm text-ink-2">
                  {v.jobId ? `${settlesNote(v.karigar.name)} ` : ''}Each piece must be checked first.
                </p>
                <ActionButton variant="primary" size="lg" busy={release.busy} disabled={!gateOk || !allChecked} onClick={run}>
                  {releaseButtonLabel(v.tagged)}
                </ActionButton>
              </div>
            )}
            {!stopped && gateOk && !allChecked && (
              <p className="mt-3 text-sm font-semibold text-wait">
                Check every piece first. {v.tagged - v.checked} still to check.
              </p>
            )}
            <div className="mt-3">
              <ActionError refusal={release.refusal} maybeNotSaved={release.maybeNotSaved} onRetry={() => void release.retry()} busy={release.busy} />
            </div>
          </Card>
        )}
        {!released && role !== 'karigar' && (
          <div>
            <StopTheLine targetKind="parcel" targetId={parcel.id} pieces={pieces.length} />
          </div>
        )}
        <Card className="bg-paper">
          <SectionLabel className="mb-3">The only three answers this screen can give</SectionLabel>
          <div className="grid gap-3 md:grid-cols-3">
            <Answer chip={<StatusChip kind="verdict" value="exact" />} now={v.verdict === 'exact'} title="0 mg">
              Staff release it. The owner never sees the parcel at all. The normal day.
            </Answer>
            <Answer chip={<StatusChip kind="verdict" value="last_digit" />} now={v.verdict === 'last_digit'} title={`Up to ${halfStepsMgText(halfSteps)} here`}>
              Rounding across {v.ceiling.weighings || 'all the'} weighings can produce this with no gold lost. Staff can release it, and the release is logged.
            </Answer>
            <Answer chip={<StatusChip kind="verdict" value="mismatch" />} now={v.verdict === 'mismatch'} title={`More than ${halfStepsMgText(halfSteps)}`}>
              More than rounding could explain. The parcel stops dead. Only the owner can clear it.
            </Answer>
          </div>
          <p className="mt-3 text-sm text-ink-3">
            {v.ceiling.weighings > 0 && v.ceiling.line
              ? `Ceiling: ${v.ceiling.line}. It follows the scales used; there is nothing to set.`
              : 'The ceiling comes from the scales used. There is nothing to set.'}
          </p>
        </Card>
      </div>
    </StepFrame>
  );
}
function Answer({ chip, title, now, children }: { chip: ReactNode; title: string; now: boolean; children: ReactNode }) {
  return (
    <div className={cn('rounded-xl border bg-surface p-4', now ? 'border-gold ring-2 ring-gold/40' : 'border-line')}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        {chip}
        {now && <span className="text-xs font-bold uppercase tracking-[0.1em] text-gold-ink">This parcel</span>}
      </div>
      <p className="font-mono text-lg font-semibold text-ink">{title}</p>
      <p className="mt-1 text-sm text-ink-2">{children}</p>
    </div>
  );
}
/** Which pieces are checked, and the way into `parcel-qc` (closes FU-EP21-07). */
function QcPanel({ parcel, open }: { parcel: ParcelDetail; open: boolean }) {
  const { go } = useNavigation();
  const { canQc } = useSession();
  const pieces = parcel.pieces;
  const checked = pieces.filter((p) => p.checked).length;
  const all = pieces.length > 0 && checked === pieces.length;
  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <SectionLabel>Checks before release</SectionLabel>
          <p className="mt-1 text-[15px] font-semibold text-ink">
            {checked} of {pieces.length} pieces checked
          </p>
          <p className="text-sm text-ink-3">Scale, hallmark and deductions, one piece at a time.</p>
        </div>
        {open && !all && canQc && (
          <Button variant="primary" onClick={() => go('parcel-qc', { parcelId: parcel.id })}>
            {checked === 0 ? 'Start checking' : 'Keep checking'}
          </Button>
        )}
        {open && !all && !canQc && <p className="max-w-sm text-sm text-ink-3">{PARCEL_MESSAGES.qcNeedsQcStaff}</p>}
      </div>
      <ul className="grid gap-1 sm:grid-cols-2">
        {pieces.map((p) => (
          <li key={p.tagNo}>
            <button
              type="button"
              onClick={() => go('parcel-qc', { parcelId: parcel.id, pieceId: p.tagNo })}
              className="flex min-h-9 w-full items-center gap-2 rounded px-2 text-left text-sm text-ink-2 hover:bg-closed-soft"
            >
              {p.checked ? <Check size={16} className="shrink-0 text-live" /> : <Circle size={16} className="shrink-0 text-ink-4" />}
              <span className="font-mono">{p.tagNo}</span>
              <span className="truncate text-ink-3">{p.checked ? 'checked' : 'still to check'}</span>
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
