import { type ReactNode, useState } from 'react';
import { halfStepsMgText, MATCH_MESSAGES, mgText } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ProblemBanner } from '../problems/ProblemBanner';
import { ActionButton, ActionError, Button, Card, Notice, PageHeader, QueryBoundary, SectionLabel, Select, Textarea } from '../ui';
import {
  ownerAcceptLoss,
  ownerRecheckTag,
  ownerSendBack,
  type ParcelVerdict,
  type RecentGaps,
  recentGapsQuery,
  signedMg,
  timesCeiling,
  verdictQuery,
} from './match-queries';
import { KindDifference } from './KindDifference';
import { type ParcelDetail, parcelQuery } from './parcel-queries';
import { TagWeightBreakdown } from './TagWeightCard';
import { useParcelChannel, useRefetchWhenBack } from './use-parcel-live';
/** The accept-loss button opens at 3 trimmed characters, as the server rules (S11 AC2). */
export const reasonReady = (reason: string): boolean => reason.trim().length >= 3;
/** Screen 22 (EP-23-S9 to S11, S13): a parcel that will not add up. Three ways out, owner only. */
export function OwnerClearMismatch() {
  const { route, go } = useNavigation();
  const { can } = useSession();
  const parcelId = route.params?.parcelId ?? '';
  const parcel = useQuery(parcelQuery(parcelId));
  const verdict = useQuery(verdictQuery(parcelId));
  const gaps = useQuery(recentGapsQuery(parcelId, can('readKarigarRecentGaps')));
  useParcelChannel(parcelId);
  useRefetchWhenBack(parcel.refetch);
  useRefetchWhenBack(verdict.refetch);
  if (!parcelId) {
    return (
      <div>
        <PageHeader title="A parcel that will not add up" subtitle="Choose a stopped parcel from the parcels list." />
        <Button onClick={() => go('parcels')}>Back to parcels</Button>
      </div>
    );
  }
  return (
    <QueryBoundary label="parcel" query={parcel}>
      <QueryBoundary label="verdict" query={verdict}>
        {parcel.data && verdict.data && (
          <ClearView
            parcel={parcel.data.parcel}
            verdict={verdict.data.verdict}
            gapsPanel={
              can('readKarigarRecentGaps') ? (
                <QueryBoundary label="karigar's recent gaps" query={gaps}>
                  {gaps.data && <GapsPanel gaps={gaps.data} />}
                </QueryBoundary>
              ) : null
            }
          />
        )}
      </QueryBoundary>
    </QueryBoundary>
  );
}
export function ClearView({ parcel, verdict: v, gapsPanel }: { parcel: ParcelDetail; verdict: ParcelVerdict; gapsPanel: ReactNode }) {
  const { go } = useNavigation();
  const { role } = useSession();
  const owner = role === 'owner';
  const [tagNo, setTagNo] = useState('');
  const [reason, setReason] = useState('');
  const sendBack = useAction(ownerSendBack);
  const recheck = useAction(ownerRecheckTag);
  const acceptLoss = useAction(ownerAcceptLoss);
  const first = v.karigar.name.split(' ')[0] || 'the karigar';
  const waiting = v.status === 'stopped' && v.verdict === 'mismatch';
  const sentBack = v.resolution === 'sent_back';
  const locked = !owner || v.openProblem || sentBack;
  if (!waiting && !v.openProblem) {
    return (
      <div>
        <PageHeader title={`${parcel.id} is not waiting for you`} subtitle="It does not have a gap that needs the owner." />
        <Button variant="primary" onClick={() => go('parcel-match', { parcelId: parcel.id })}>
          Open the match screen
        </Button>
      </div>
    );
  }
  const gap = v.gapUnits ?? { gross: 0, stone: 0, net: 0 };
  const worst = Math.max(Math.abs(gap.gross), Math.abs(gap.stone), Math.abs(gap.net));
  const times = timesCeiling(worst, v.ceiling.halfSteps);
  const missing = mgText(Math.abs(gap.net));
  const rows = [
    { label: 'On the scale', said: v.said.grossG, tags: v.tags.grossG, gap: gap.gross },
    { label: 'Stones and other', said: v.said.stoneG, tags: v.tags.stoneG, gap: gap.stone },
    { label: 'Pure gold', said: v.said.netG, tags: v.tags.netG, gap: gap.net, bold: true },
  ];
  const at = { parcelId: parcel.id, version: v.version };
  const refusal = sendBack.refusal ?? recheck.refusal ?? acceptLoss.refusal;
  const maybeNotSaved = sendBack.maybeNotSaved || recheck.maybeNotSaved || acceptLoss.maybeNotSaved;
  return (
    <div>
      <PageHeader
        title={waiting ? `${parcel.id} will not add up` : `${parcel.id} is stopped`}
        subtitle={
          waiting
            ? `${v.karigar.name} · all ${v.expected} items tagged, but the gold is ${missing} ${gap.net < 0 ? 'short of' : 'over'} the parcel. Staff cannot release it. This is yours.`
            : 'A problem was raised on this parcel. Read it and clear it when it is dealt with.'
        }
        actions={<Button onClick={() => go('parcels')}>Back to parcels</Button>}
      />
      {!owner && (
        <div className="mb-5">
          <Notice tone="stop">Only the owner can clear a parcel. This page is for reading.</Notice>
        </div>
      )}
      {v.openProblem && (
        <div className="mb-5 space-y-3">
          <ProblemBanner targetKind="parcel" targetId={parcel.id} />
          <p className="text-sm text-ink-2">{MATCH_MESSAGES.clearProblemScreen}</p>
        </div>
      )}
      {sentBack && <p className="mb-5 text-sm text-ink-2">{MATCH_MESSAGES.sentBack}</p>}
      {waiting && (
        <>
          <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
            <Card>
              <SectionLabel className="mb-3">What does not match</SectionLabel>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[28rem] text-left">
                  <thead>
                    <tr className="border-b border-line text-xs font-bold uppercase tracking-[0.1em] text-ink-4">
                      <th className="py-2 pr-3" />
                      <th className="py-2 pr-3 text-right font-bold">Parcel said</th>
                      <th className="py-2 pr-3 text-right font-bold">{v.expected} tags say</th>
                      <th className="py-2 text-right font-bold">Gap</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label} className="border-b border-line last:border-0">
                        <td className={`py-3 pr-3 text-[15px] text-ink ${r.bold ? 'font-semibold' : ''}`}>{r.label}</td>
                        <td className="py-3 pr-3 text-right font-mono text-lg tabular">{r.said}</td>
                        <td className="py-3 pr-3 text-right font-mono text-lg tabular">{r.tags}</td>
                        <td className={`py-3 text-right font-mono text-lg tabular ${r.gap === 0 ? 'text-live' : 'font-semibold text-stop'}`}>{signedMg(r.gap)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TagWeightBreakdown verdict={v} />
              <KindDifference parcel={parcel} />
              <p className="mt-3 text-[15px] text-ink-2">
                {gap.stone === 0 ? 'The stones match. All the gap is in the gold.' : 'The stones do not match either.'} The scales could only explain{' '}
                {halfStepsMgText(v.ceiling.halfSteps)}. {times > 1 ? `This is ${times} times that. ` : ''}Real gold, not rounding.
              </p>
            </Card>
            {gapsPanel}
          </div>
          <SectionLabel className="mb-3 mt-8">Your three ways out</SectionLabel>
          <div className="mb-3">
            <ActionError refusal={refusal} maybeNotSaved={maybeNotSaved} />
          </div>
          <div className="grid gap-5 lg:grid-cols-3">
            <Card className="flex flex-col">
              <h3 className="text-[15px] font-semibold text-ink">Send the parcel back to {first}</h3>
              <p className="mt-1 text-sm text-ink-2">
                He finds the missing {missing} and returns the parcel. All {v.expected} pieces stay off the floor until he does. The expected answer when the gold is genuinely missing.
              </p>
              <ActionButton
                className="mt-auto self-start"
                variant="primary"
                busy={sendBack.busy}
                disabled={locked}
                onClick={() => void sendBack.run(at).then((r) => r.ok && go('parcels'))}
              >
                Send it back
              </ActionButton>
            </Card>
            <Card className="flex flex-col">
              <h3 className="text-[15px] font-semibold text-ink">Have staff re-check a tag</h3>
              <p className="mt-1 text-sm text-ink-2">
                If one piece looks mis-weighed, send it back to tagging. Often a single figure typed wrong closes the whole gap. The parcel stays stopped; only that tag reopens.
              </p>
              <Select className="my-3" aria-label="Tag to redo" value={tagNo} onChange={(e) => setTagNo(e.target.value)} disabled={locked}>
                <option value="">Point to a tag to redo</option>
                {parcel.pieces.map((p) => (
                  <option key={p.tagNo} value={p.tagNo}>
                    {p.tagNo} · {p.name} · {p.grossG} g
                  </option>
                ))}
              </Select>
              <ActionButton
                className="mt-auto self-start"
                busy={recheck.busy}
                disabled={locked || !tagNo}
                onClick={() => void recheck.run({ ...at, tagNo }).then((r) => r.ok && go('parcels'))}
              >
                Send this tag back
              </ActionButton>
            </Card>
            <Card className="flex flex-col">
              <h3 className="text-[15px] font-semibold text-ink">Accept the loss and release anyway</h3>
              <p className="mt-1 text-sm text-ink-2">
                You judge the {missing} is genuine wastage, not an error. The parcel goes live and the loss is booked against {first}. Needs a reason, kept against your name. This is the
                only way a mismatched parcel ever reaches stock.
              </p>
              <label className="mt-3 block text-sm font-semibold text-ink-2" htmlFor="loss-reason">
                Reason — why this loss is acceptable
              </label>
              <Textarea id="loss-reason" className="mt-1" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} disabled={locked} />
              <ActionButton
                className="mt-3 self-start"
                variant="danger"
                busy={acceptLoss.busy}
                disabled={locked || !reasonReady(reason)}
                onClick={() => void acceptLoss.run({ ...at, reason }).then((r) => r.ok && go('parcel-match', { parcelId: parcel.id }))}
              >
                Release with the loss booked
              </ActionButton>
            </Card>
          </div>
          <p className="mt-4 text-sm text-ink-3">Releasing a parcel that does not add up is logged against you, with your reason. Nothing here can be done by staff.</p>
        </>
      )}
    </div>
  );
}
/** "IS THIS LIKE HIM?" (S13): his last six gaps, newest first, and today's against his usual. */
export function GapsPanel({ gaps }: { gaps: RecentGaps }) {
  const most = Math.max(1, ...gaps.gaps.map((g) => Math.abs(g.gapUnits)));
  const issued = gaps.goldIssuedG ? `gold issued this job ${gaps.goldIssuedG} g` : null;
  return (
    <Card>
      <SectionLabel className="mb-3">Is this like him?</SectionLabel>
      <p className="text-[15px] font-semibold text-ink">
        {gaps.karigar.name} · {gaps.karigar.id}
      </p>
      {(gaps.karigar.specialty || issued) && <p className="mb-3 text-sm text-ink-3">{[gaps.karigar.specialty, issued].filter(Boolean).join(' · ')}</p>}
      {gaps.gaps.length > 0 ? (
        <>
          <p className="mb-2 text-sm font-semibold text-ink-2">{gaps.gaps.length === 1 ? 'His last parcel, gold gap' : `His last ${gaps.gaps.length} parcels, gold gap`}</p>
          <ul className="mb-3 flex items-end gap-2" aria-label="His last parcels, gold gap">
            {gaps.gaps.map((g) => (
              <li key={g.parcelId} className="flex flex-col items-center gap-1" title={g.parcelId}>
                <span className="w-8 rounded-t bg-gold/60" style={{ height: `${Math.max(4, Math.round((Math.abs(g.gapUnits) / most) * 48))}px` }} />
                <span className="font-mono text-xs tabular text-ink-2">{g.gapMg}</span>
              </li>
            ))}
          </ul>
          {gaps.usual && <p className="text-[15px] font-semibold text-ink">{gaps.usual.line}</p>}
          {gaps.usual?.notHisNormal && <p className="text-sm text-ink-2">{MATCH_MESSAGES.notHisNormal}</p>}
        </>
      ) : (
        <p className="text-sm text-ink-2">{MATCH_MESSAGES.noEarlierParcels}</p>
      )}
    </Card>
  );
}
