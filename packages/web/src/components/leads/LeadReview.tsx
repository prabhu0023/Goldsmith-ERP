import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, StatusChip } from '../ui';
import { ItemsEditor } from './ItemsEditor';
import { LeadPhotos } from './LeadDrawer';
import { copiesLine, keepInput, receivedLine, reviewChip, reviewForm, slaLine } from './lead-rows';
import type { LeadDetail, ReviewForm } from './lead-rows';
import { sourceLabel } from './util';
/** Keeping or closing a lead changes the inbox, this lead and the late-lead list. */
const affectsReads = () => [{ op: 'listLeads' }, { op: 'readLead' }, { op: 'readLateLeads' }];
export const confirmLead = defineAction({ op: 'confirmLead', affects: affectsReads });
export const markLeadNotAnOrder = defineAction({ op: 'markLeadNotAnOrder', affects: affectsReads });
/** Run an action; once the server took it, back to the inbox. A refusal stays on screen with its sentence. */
export async function runThenLeads<I>(run: (input: I) => Promise<{ ok: boolean }>, input: I, go: (id: 'leads') => void): Promise<void> {
  if ((await run(input)).ok) go('leads');
}
function Sure({ check }: { check: 'sure' | 'check this' }) {
  return check === 'check this' ? <StatusChip tone="wait" label="Check this" /> : <StatusChip tone="live" label="Sure" />;
}
/** Screen 17, left side (EP-29-S8 to S10): check what the system read against what the customer sent, then keep it or close it. */
export function LeadReview() {
  const { can } = useSession();
  if (!can('readLead')) {
    return (
      <div>
        <PageHeader title="Check a lead" />
        <Card>
          <p className="text-[15px] text-ink-2">Your role cannot see the leads.</p>
        </Card>
      </div>
    );
  }
  return <RouteReview />;
}
function RouteReview() {
  const { route } = useNavigation();
  return <LeadReviewScreen leadId={route.params?.leadId ?? ''} />;
}
function NotFound() {
  const { go } = useNavigation();
  return (
    <div>
      <PageHeader title="Check a lead" />
      <Card>
        <p className="mb-3 text-[15px] text-ink-2">That lead was not found.</p>
        <Button onClick={() => go('leads')}>Back to leads</Button>
      </Card>
    </div>
  );
}
/** lead-review for one lead (the route's `leadId` param): its read, then the form; an unknown id is not found. */
export function LeadReviewScreen({ leadId }: { leadId: string }) {
  const detail = useQuery(defineQuery({ op: 'readLead', input: { leadId }, enabled: leadId !== '' }));
  if (leadId === '' || detail.error?.code === 'not_found') return <NotFound />;
  const lead = detail.data?.lead;
  return (
    <QueryBoundary label="lead" query={detail}>
      {lead && <ReviewState key={`${lead.leadId}:${lead.version}`} lead={lead} />}
    </QueryBoundary>
  );
}
function ReviewState({ lead }: { lead: LeadDetail }) {
  const { go } = useNavigation();
  const { shopToday } = useSession();
  const [form, setForm] = useState<ReviewForm>(() => reviewForm(lead));
  const keep = useAction(confirmLead);
  const close = useAction(markLeadNotAnOrder);
  return (
    <LeadReviewView
      lead={lead}
      today={shopToday()}
      form={form}
      onChange={(patch) => setForm((f) => ({ ...f, ...patch }))}
      keep={{ busy: keep.busy, refusal: keep.refusal, maybeNotSaved: keep.maybeNotSaved, onRetry: () => void keep.retry().then((a) => a.ok && go('leads')) }}
      onKeep={() => void runThenLeads(keep.run, keepInput(lead, form), go)}
      notAnOrder={{ busy: close.busy, refusal: close.refusal, maybeNotSaved: close.maybeNotSaved, onRetry: () => void close.retry().then((a) => a.ok && go('leads')) }}
      onNotAnOrder={() => void runThenLeads(close.run, { leadId: lead.leadId }, go)}
      onBack={() => go('leads')}
    />
  );
}
interface ActionState {
  busy: boolean;
  refusal: { message: string } | null;
  maybeNotSaved: boolean;
  onRetry: () => void;
}
export interface LeadReviewViewProps {
  lead: LeadDetail;
  /** The shop's date now, YYYY-MM-DD, for "today". */
  today: string;
  form: ReviewForm;
  onChange: (patch: Partial<ReviewForm>) => void;
  keep: ActionState;
  onKeep: () => void;
  notAnOrder: ActionState;
  onNotAnOrder: () => void;
  onBack: () => void;
}
/** The review as drawn: what they sent on the left, what the system pulled out on the right. */
export function LeadReviewView(p: LeadReviewViewProps) {
  const { lead, form, onChange } = p;
  const check = (key: string) => lead.fields.find((f) => f.key === key)?.check ?? 'sure';
  const unreadable = lead.confidence === 'unreadable';
  const chip = reviewChip(lead);
  const sla = slaLine(lead);
  const open = lead.state !== 'needs_glance';
  const received = receivedLine(lead.receivedAt, lead.senderLabel, p.today);
  const copies = copiesLine(lead.copies);
  return (
    <div>
      <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={p.onBack} className="mb-2 -ml-3">
        All leads
      </Button>
      <PageHeader
        title={lead.title.split(' · ')[0] + (unreadable ? '' : ' enquiry')}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <StatusChip tone={chip.tone} label={chip.label} />
            {sla && <span className={sla.late ? 'font-semibold text-stop' : ''}>{sla.label}</span>}
          </span>
        }
      />
      {open && (
        <div className="mb-4">
          <Notice tone="wait">This lead has already been opened. Changes here are not saved.</Notice>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card>
          <SectionLabel className="mb-3">What they sent · {sourceLabel[lead.source]}</SectionLabel>
          <blockquote className="whitespace-pre-wrap rounded-lg border border-line bg-paper p-4 text-[15px] leading-relaxed text-ink-2">
            {lead.message || 'No message.'}
          </blockquote>
          {lead.customerName && <p className="mt-2 text-sm font-semibold text-ink-2">— {lead.customerName}</p>}
          {received && <p className="mt-3 text-sm text-ink-3">{received}</p>}
          {copies && <p className="mt-1 text-sm text-ink-3">{copies}</p>}
          {lead.attachmentFileIds.length > 0 && (
            <div className="mt-3">
              <LeadPhotos fileIds={lead.attachmentFileIds} />
            </div>
          )}
          {unreadable && (
            <p className="mt-3 text-sm font-semibold text-stop">
              The system could not read this. Look at the original, type in what they want, or close it as not an order.
            </p>
          )}
        </Card>
        <Card className="space-y-5">
          <SectionLabel>What the system pulled out · fix anything wrong</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Field label="Customer">
                <Input value={form.customerName} onChange={(e) => onChange({ customerName: e.target.value })} autoComplete="off" />
              </Field>
              <div className="mt-1.5">
                <Sure check={check('customer')} />
              </div>
            </div>
            <div>
              <Field label="Phone">
                <Input value={form.phone} onChange={(e) => onChange({ phone: e.target.value })} inputMode="tel" autoComplete="off" />
              </Field>
              <div className="mt-1.5">
                <Sure check={check('phone')} />
              </div>
            </div>
          </div>
          <div>
            <p className="mb-1 text-sm font-semibold text-ink-2">Wants</p>
            <ItemsEditor rows={form.rows} onChange={(rows) => onChange({ rows })} weightFlagged={check('weight') === 'check this'} />
            <div className="mt-1.5">
              <Sure check={check('items')} />
            </div>
          </div>
          <div className="max-w-xs">
            <Field label="Needed by">
              <Input type="date" value={form.neededBy} onChange={(e) => onChange({ neededBy: e.target.value })} />
            </Field>
            <div className="mt-1.5">
              <Sure check={check('neededBy')} />
            </div>
          </div>
          {!open && (
            <div className="flex flex-col gap-2 border-t border-line pt-4">
              <div className="flex flex-wrap gap-2">
                <ActionButton variant="primary" busy={p.keep.busy} onClick={p.onKeep}>
                  Looks right — keep the lead
                </ActionButton>
                <ActionButton variant="secondary" busy={p.notAnOrder.busy} onClick={p.onNotAnOrder}>
                  Not an order
                </ActionButton>
              </div>
              <ActionError refusal={p.keep.refusal} maybeNotSaved={p.keep.maybeNotSaved} onRetry={p.keep.onRetry} busy={p.keep.busy} />
              <ActionError
                refusal={p.notAnOrder.refusal}
                maybeNotSaved={p.notAnOrder.maybeNotSaved}
                onRetry={p.notAnOrder.onRetry}
                busy={p.notAnOrder.busy}
              />
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
