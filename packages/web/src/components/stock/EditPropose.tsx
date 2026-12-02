import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { EDIT_MESSAGES, PIECE_MESSAGES } from '@goldsmith/shared';
import type { EditableField } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { PurityPicker } from '../reference/ReferencePicker';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, Select, Textarea } from '../ui';
import { currentValue, type OpenEdit, openLine, pieceEditHistoryQuery, proposeChange, proposeEditAction } from './edit-queries';
import { changeText, FIELD_CHOICES, isWeightField } from './edit-words';
import { pieceQuery, type PieceFacts } from './stock-queries';
/** What the form starts with; a test can start it typed in. */
export interface ProposeDraft {
  field: EditableField;
  to: string;
  reason: string;
}
const EMPTY: ProposeDraft = { field: 'grossG', to: '', reason: '' };
/**
 * Screen 05, left side (EP-25-S2): staff describe the change and why; they never touch the field.
 * The route param `pieceId` is the tag number. The piece and its open proposal come from the
 * server; the server checks the value, the reason and the open-proposal rule.
 */
export function EditPropose() {
  const { route, go } = useNavigation();
  const tagNo = route.params?.pieceId ?? '';
  if (!tagNo) {
    return (
      <div>
        <PageHeader title="Propose a change to a tag" subtitle="Open a piece in Showroom stock and choose Edit tag." />
        <Button variant="primary" onClick={() => go('stock')}>
          Go to showroom stock
        </Button>
      </div>
    );
  }
  return <ProposeFor key={tagNo} tagNo={tagNo} />;
}
function ProposeFor({ tagNo }: { tagNo: string }) {
  const read = useQuery(pieceQuery(tagNo));
  const history = useQuery(pieceEditHistoryQuery(tagNo));
  const piece = read.data?.piece;
  return (
    <QueryBoundary label="piece" query={read}>
      {piece && (
        <QueryBoundary label="edit history" query={history}>
          {history.data && <ProposeForm piece={piece} open={history.data.open} />}
        </QueryBoundary>
      )}
    </QueryBoundary>
  );
}
export function ProposeForm({ piece, open, initial = EMPTY }: { piece: PieceFacts; open: OpenEdit | null; initial?: ProposeDraft }) {
  const { go } = useNavigation();
  const { can } = useSession();
  const [draft, setDraft] = useState<ProposeDraft>(initial);
  const [sentId, setSentId] = useState<string | null>(null);
  const propose = useAction(proposeEditAction);
  const { field, to, reason } = draft;
  const from = currentValue(piece, field);
  const weight = isWeightField(field);
  const change = proposeChange(piece, field, to);
  const back = () => go('stock', { pieceId: piece.tagNo });
  const send = async () => {
    const answer = await propose.run({ tagNo: piece.tagNo, field, to, reason });
    if (answer.ok) setSentId(answer.data.id);
  };
  if (sentId) {
    return (
      <div>
        <PageHeader title="Sent to the owner" subtitle={`${piece.tagNo} stays sellable while he decides.`} />
        <Card>
          <p className="mb-2 text-[15px] font-semibold text-ink">
            <span className="font-mono">{sentId}</span> · {piece.tagNo} · <span className="font-mono tabular">{changeText(field, from, to.trim())}</span>
            {change && <> · {change.change}</>}
          </p>
          <p className="mb-4 text-[15px] text-ink-2">
            The owner will read your reason, ask for a token on his own WhatsApp, and apply the change. You will see the tag update in stock.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="primary" onClick={back}>
              Back to the piece
            </Button>
            <Button onClick={() => go('stock')}>Showroom stock</Button>
          </div>
        </Card>
      </div>
    );
  }
  return (
    <div>
      <Button variant="quiet" icon={<ArrowLeft size={16} />} className="mb-2 -ml-3" onClick={back}>
        Back to the piece
      </Button>
      <PageHeader title="Propose a change to a tag" subtitle="Changing a tag already in the shop: staff ask, the owner does." />
      <div className="max-w-2xl space-y-5">
        <Card>
          <p className="text-[15px] font-semibold text-ink">{piece.name}</p>
          <p className="text-sm text-ink-3">
            <span className="font-mono">{piece.tagNo}</span> · <span className="font-mono tabular">{piece.pureGoldG} g</span> pure gold
          </p>
        </Card>
        {piece.status !== 'in_stock' ? (
          <Notice tone="stop">{piece.status === 'stopped' ? PIECE_MESSAGES.stopped(piece.tagNo) : EDIT_MESSAGES.notInStock(piece.tagNo)}</Notice>
        ) : open ? (
          <Notice tone="wait">
            {EDIT_MESSAGES.alreadyOpen(piece.tagNo)} {openLine(open, piece.tagNo)} The owner has to decide that first.
            {can('listEditProposals') && (
              <>
                {' '}
                <button type="button" className="font-bold underline" onClick={() => go('edit-apply', { editId: open.editId })}>
                  Open it
                </button>
              </>
            )}
          </Notice>
        ) : (
          <Card>
            <SectionLabel className="mb-3">What should change?</SectionLabel>
            <div className="space-y-4">
              <Field label="What should change?">
                <Select value={field} onChange={(e) => setDraft({ ...draft, field: e.target.value as EditableField, to: '' })}>
                  {FIELD_CHOICES.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <p className="mb-1 text-sm font-semibold text-ink-2">From</p>
                  <p className="flex min-h-11 items-center font-mono text-lg tabular text-ink">
                    {from || 'empty'}
                    {weight ? ' g' : ''}
                  </p>
                </div>
                {field === 'purity' ? (
                  <PurityPicker label="To" value={to} onChange={(code) => setDraft({ ...draft, to: code })} />
                ) : (
                  <Field label="To">
                    <Input
                      inputMode={weight ? 'decimal' : field === 'stoneCount' ? 'numeric' : 'text'}
                      value={to}
                      onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                      placeholder={weight ? '0.0000' : ''}
                      className="font-mono"
                    />
                  </Field>
                )}
              </div>
              {change && (
                <p className="text-sm text-ink-2">
                  This is {change.change}. {change.net}
                </p>
              )}
              <Field label="Why? The owner will read this.">
                <Textarea
                  value={reason}
                  onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
                  placeholder="Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag."
                />
              </Field>
            </div>
            <div className="mt-5 rounded-lg border border-wait/40 bg-wait-soft p-3 text-sm text-ink">
              <p className="font-semibold">You cannot change the weight yourself</p>
              <p>This goes to the owner. The piece stays sellable while he decides.</p>
            </div>
            <div className="mt-4">
              <ActionError refusal={propose.refusal} maybeNotSaved={propose.maybeNotSaved} onRetry={() => void propose.retry().then((a) => a.ok && setSentId(a.data.id))} busy={propose.busy} />
            </div>
            <div className="mt-5 flex flex-wrap gap-3">
              <ActionButton variant="primary" size="lg" busy={propose.busy} onClick={() => void send()}>
                Send to the owner
              </ActionButton>
              <Button size="lg" onClick={back}>
                Cancel
              </Button>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
