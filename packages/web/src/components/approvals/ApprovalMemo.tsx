import { APPROVAL_LINE_WORDS, journeyDateLabel } from '@goldsmith/shared';
import { Printer } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ScalePicker, WeightField } from '../parcels/ScaleAndWeights';
import { useScaleChoice } from '../parcels/scale-queries';
import { ActionButton, ActionError, Button, Card, cn, Field, Notice, PageHeader, QueryBoundary, Textarea } from '../ui';
import {
  type ApprovalLine,
  type ApprovalRecord,
  approvalQuery,
  gapWords,
  ownerDecideApprovalReturnAction,
  returnApprovalPieceAction,
  tagsToParam,
} from './approval-queries';
import { StatusWords } from './ApprovalsList';
import { NumberedSection, TotalsStrip } from './MemoParts';
/** The two sentences a weighing can end with. */
export const RETURN_WORDS = {
  returned: 'Returned to the store.',
  held: 'The weight is different. The owner has been told. The piece stays on approval until the owner decides.',
} as const;
/** One aligned grid for the heading and every line: # / tag / item / purity / gross / stone / net / status. */
const GRID = 'grid grid-cols-[3.5rem_7.5rem_minmax(0,1fr)_4rem_6rem_6rem_6rem_minmax(0,13rem)] items-center gap-3';
/** The words a line ends or stays with. A sold line names its stock-out code. */
export function lineWords(l: Pick<ApprovalLine, 'status' | 'soldOn'>): string {
  return l.status === 'sold' && l.soldOn ? `${APPROVAL_LINE_WORDS.sold} · ${l.soldOn}` : APPROVAL_LINE_WORDS[l.status];
}
/** A memo: the customer and due date, every piece with its state, the return weighing, the owner's decision and the sale. */
export function ApprovalMemo({ initialApprovalId }: { initialApprovalId?: string }) {
  const { route, go } = useNavigation();
  const { role } = useSession();
  const approvalId = initialApprovalId ?? route.params?.approvalId ?? '';
  const read = useQuery(approvalQuery(approvalId));
  const [picked, setPicked] = useState<string[]>([]);
  const [results, setResults] = useState<{ tagNo: string; outcome: 'returned' | 'held' }[]>([]);
  const memo = read.data?.approval;
  const toggle = (tagNo: string) => setPicked((now) => (now.includes(tagNo) ? now.filter((t) => t !== tagNo) : [...now, tagNo]));
  const sellable = (memo?.lines ?? []).filter((l) => l.status === 'out').map((l) => l.tagNo);
  const selected = picked.filter((t) => sellable.includes(t));
  return (
    <div>
      <PageHeader
        title={memo ? `Memo ${memo.id}` : 'Approval memo'}
        subtitle={memo ? <StatusWords row={memo} /> : undefined}
        actions={
          <>
            <Button icon={<Printer size={16} />} onClick={() => go('approval-print', { approvalId })}>
              Print the memo
            </Button>
            <Button onClick={() => go('on-approval')}>All memos</Button>
          </>
        }
      />
      <QueryBoundary label="memo" query={read}>
        {memo && (
          <div className="space-y-5">
            <Card>
              <dl className="grid gap-4 sm:grid-cols-4">
                <Fact label="Customer">
                  {memo.customer.name}
                  {memo.customer.phone ? <span className="block font-mono text-sm text-ink-3">{memo.customer.phone}</span> : null}
                </Fact>
                <Fact label="Due back">{journeyDateLabel(memo.dueDate)}</Fact>
                <Fact label="Lead">
                  {memo.leadId ? (
                    <Button variant="quiet" size="sm" className="-ml-3 font-mono" onClick={() => go('lead-convert', { leadId: memo.leadId ?? '' })}>
                      {memo.leadId}
                    </Button>
                  ) : (
                    'No lead'
                  )}
                </Fact>
                <Fact label="Made by">{memo.createdByName}</Fact>
              </dl>
              {memo.note && <p className="mt-3 text-sm text-ink-2">{memo.note}</p>}
            </Card>
            {results.length > 0 && (
              <ul className="space-y-2">
                {results.map((r) => (
                  <li key={r.tagNo}>
                    <Notice tone={r.outcome === 'returned' ? 'live' : 'wait'}>
                      <span className="font-mono">{r.tagNo}</span> · {RETURN_WORDS[r.outcome]}
                    </Notice>
                  </li>
                ))}
              </ul>
            )}
            <NumberedSection n={1} title="Pieces">
              <div className="space-y-3">
                <div className={cn(GRID, 'border-b border-line pb-2 text-xs font-bold uppercase tracking-[0.1em] text-ink-4')}>
                  <span>#</span>
                  <span>Tag</span>
                  <span>Item</span>
                  <span>Purity</span>
                  <span className="text-right">Gross</span>
                  <span className="text-right">Stone</span>
                  <span className="text-right">Net</span>
                  <span>Status</span>
                </div>
                <ul className="divide-y divide-line">
                  {memo.lines.map((l) => (
                    <li key={l.tagNo} className="py-3">
                      <LineRow
                        line={l}
                        approvalId={memo.id}
                        checked={selected.includes(l.tagNo)}
                        onToggle={() => toggle(l.tagNo)}
                        isOwner={role === 'owner'}
                        onResult={(tagNo, outcome) => setResults((now) => [...now.filter((r) => r.tagNo !== tagNo), { tagNo, outcome }])}
                      />
                    </li>
                  ))}
                </ul>
                <TotalsStrip
                  items={[
                    { label: 'Pieces', value: String(memo.totals.count) },
                    { label: 'Gross', value: `${memo.totals.grossG} g` },
                    { label: 'Stone', value: `${memo.totals.stoneG} g` },
                    { label: 'Net', value: `${memo.totals.netG} g` },
                  ]}
                />
              </div>
            </NumberedSection>
            <MemoActions memo={memo} selected={selected} onSell={() => go('stock-out', { approvalId: memo.id, tags: tagsToParam(selected) })} />
          </div>
        )}
      </QueryBoundary>
    </div>
  );
}
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-bold uppercase tracking-[0.1em] text-ink-4">{label}</dt>
      <dd className="mt-0.5 text-[15px] text-ink">{children}</dd>
    </div>
  );
}
function MemoActions({ memo, selected, onSell }: { memo: ApprovalRecord; selected: string[]; onSell: () => void }) {
  if (memo.status === 'closed') return <p className="text-[15px] font-semibold text-ink">All pieces are back or sold.</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="primary" size="lg" disabled={selected.length === 0} onClick={onSell}>
        Sell the selected pieces
      </Button>
      <p className="text-sm text-ink-3">Tick the pieces the customer is keeping. The rest are weighed when they come back.</p>
    </div>
  );
}
function LineRow({
  line: l,
  approvalId,
  checked,
  onToggle,
  isOwner,
  onResult,
}: {
  line: ApprovalLine;
  approvalId: string;
  checked: boolean;
  onToggle: () => void;
  isOwner: boolean;
  onResult: (tagNo: string, outcome: 'returned' | 'held') => void;
}) {
  return (
    <div className="space-y-3">
      <div className={GRID}>
        <span className="flex items-center gap-2 font-mono text-sm text-ink-3">
          {l.status === 'out' && <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Sell ${l.tagNo}`} className="h-4 w-4" />}
          {l.position}
        </span>
        <span className="font-mono text-sm font-semibold text-ink">{l.tagNo}</span>
        <span className="min-w-0 text-[15px] text-ink">
          <span className="block truncate">{l.name}</span>
          {l.huid && <span className="block font-mono text-xs text-ink-3">{l.huid}</span>}
        </span>
        <span className="text-sm text-ink-2">{l.purity ?? '–'}</span>
        <span className="text-right font-mono text-sm tabular text-ink">{l.grossG}</span>
        <span className="text-right font-mono text-sm tabular text-ink">{l.stoneG}</span>
        <span className="text-right font-mono text-sm tabular text-ink">{l.netG}</span>
        <span className={cn('text-sm', l.status === 'held' ? 'font-semibold text-wait' : 'text-ink-2')}>{lineWords(l)}</span>
      </div>
      {l.status === 'out' && <ReturnPanel line={l} approvalId={approvalId} onResult={onResult} />}
      {l.status === 'held' && (
        <div className="rounded-lg border border-wait/40 bg-wait-soft/40 p-3">
          <p className="text-sm font-semibold text-wait">
            Weight differs · waiting for the owner{l.heldGapG ? ` · ${gapWords(l.heldGapG)}` : ''}
          </p>
          {isOwner && <DecisionPanel line={l} approvalId={approvalId} />}
        </div>
      )}
    </div>
  );
}
/** The piece is back: pick the scale, weigh it, and the server says whether it matches the tag. */
function ReturnPanel({ line, approvalId, onResult }: { line: ApprovalLine; approvalId: string; onResult: (tagNo: string, outcome: 'returned' | 'held') => void }) {
  const [scaleId, setScaleId] = useState('');
  const [grossG, setGrossG] = useState('');
  const action = useAction(returnApprovalPieceAction);
  const scales = useScaleChoice();
  const scale = scales.resolve(scaleId);
  const check = async () => {
    if (!scale) return;
    const result = await action.run({ approvalId, tagNo: line.tagNo, grossG: grossG.trim(), scaleId: scale });
    if (result.ok) {
      onResult(line.tagNo, result.data.outcome);
      setGrossG('');
    }
  };
  return (
    <div className="rounded-lg border border-line bg-paper p-3">
      <p className="mb-2 text-sm font-semibold text-ink">Returned</p>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-start">
        <ScalePicker value={scaleId} onChange={setScaleId} />
        <WeightField label="Gross weight now" value={grossG} onChange={setGrossG} hint={`Tag says ${line.grossG} g`} />
        <div className="sm:pt-7">
          <ActionButton variant="secondary" busy={action.busy} disabled={grossG.trim() === '' || !scale} onClick={() => void check()}>
            Check the weight
          </ActionButton>
        </div>
      </div>
      <div className="mt-2">
        <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} />
      </div>
    </div>
  );
}
/** The owner's answer to a piece that came back at a different weight. */
function DecisionPanel({ line, approvalId }: { line: ApprovalLine; approvalId: string }) {
  const [note, setNote] = useState('');
  const action = useAction(ownerDecideApprovalReturnAction);
  const decide = (decision: 'accept' | 'reject') => void action.run({ approvalId, tagNo: line.tagNo, decision, note: note.trim() });
  return (
    <div className="mt-3 space-y-3">
      <Field label="Why" hint="At least 3 characters. It goes in the record.">
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-3">
        <ActionButton variant="primary" busy={action.busy} onClick={() => decide('accept')}>
          Accept it back into stock
        </ActionButton>
        <ActionButton variant="secondary" busy={action.busy} onClick={() => decide('reject')}>
          Do not accept
        </ActionButton>
      </div>
      <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} />
    </div>
  );
}
