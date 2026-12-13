import { addShopDays, gramsToUnits, isOverPool, JOB_MESSAGES, LEAD_ROUTE_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import type { OperationInput, OperationResult } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useAction } from '../../query/use-action';
import { usePagedQuery } from '../../query/use-paged-query';
import { defineQuery } from '../../query/query-client';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { LeadPhotos } from '../leads/LeadDrawer';
import { leadRoutingQuery } from '../leads/lead-routing-queries';
import { KarigarPicker } from '../people/KarigarPicker';
import { poolBalanceQueryWhen } from '../pool/pool-queries';
import { useMetalPoolEnabled } from '../../shell/pricing';
import { CategoryPicker, PurityPicker, StylePicker } from '../reference/ReferencePicker';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, Textarea } from '../ui';
import { bpPercent, createOrderCopyAndJob, reorderDraftQuery, suggestedGoldQuery } from './job-queries';
import type { ReorderDraft } from './job-queries';
/** What the form holds, as typed. Weights stay text until the server converts them (EP-02-S2). */
export interface OrderCopyValues {
  title: string;
  brief: string;
  qty: string;
  purityId: string;
  styleId: string;
  categoryId: string;
  designId: string;
  targetGrossG: string;
  targetNetG: string;
  toleranceG: string;
  karigarId: string;
  dueDate: string;
  goldIssuedG: string;
}
/** The direct path opens with every field empty (EP-19-S3 AC1). */
export const EMPTY_ORDER_COPY: OrderCopyValues = {
  title: '',
  brief: '',
  qty: '',
  purityId: '',
  styleId: '',
  categoryId: '',
  designId: '',
  targetGrossG: '',
  targetNetG: '',
  toleranceG: '',
  karigarId: '',
  dueDate: '',
  goldIssuedG: '',
};
type GramsField = 'targetGrossG' | 'targetNetG' | 'toleranceG' | 'goldIssuedG';
const GRAMS_FIELDS: readonly GramsField[] = ['targetGrossG', 'targetNetG', 'toleranceG', 'goldIssuedG'];
/** Fields with a place for a sentence under them; a refusal on any other field shows beside the button. */
const FORM_FIELDS = ['title', 'brief', 'qty', 'purityId', 'styleId', 'categoryId', 'targetGrossG', 'targetNetG', 'toleranceG', 'dueDate', 'goldIssuedG'];
/** A reorder draft: the design, its category and style and the maker if still active. No weight (BR-19-8). */
export function valuesFromDraft(draft: ReorderDraft): OrderCopyValues {
  return {
    ...EMPTY_ORDER_COPY,
    designId: draft.designId,
    title: draft.title,
    categoryId: draft.category.id,
    styleId: draft.style.id,
    karigarId: draft.karigar?.id ?? '',
  };
}
/** A grams field on blur: "80.000" becomes "80.0000"; text that is not a weight stays as typed. */
export function gramsOnBlur(text: string): string {
  const parsed = gramsToUnits(text);
  return parsed.ok ? unitsToGrams(parsed.units) : text;
}
const wholeNumber = (text: string): number | null => (/^\d+$/.test(text.trim()) ? Number(text.trim()) : null);
/**
 * The form's own checks, before anything is sent: a weight with more than four decimals and a
 * count that is not a whole number. Everything else (empty fields, the gold figure, the date, the
 * karigar) is the server's to refuse, with the same sentences.
 */
export function orderCopyErrors(v: OrderCopyValues): Partial<Record<keyof OrderCopyValues, string>> {
  const found: Partial<Record<keyof OrderCopyValues, string>> = {};
  for (const field of GRAMS_FIELDS) {
    const text = v[field].trim();
    if (!text) continue;
    const parsed = gramsToUnits(text);
    if (!parsed.ok) found[field] = parsed.error;
  }
  const qty = wholeNumber(v.qty);
  if (qty === null || qty < 1) found.qty = JOB_MESSAGES.qtyRequired;
  return found;
}
/** The lead line a send makes (EP-30-S5): the lead code, the zero-based line, the lead's photos. */
export interface LeadSend {
  leadId: string;
  lineNo: number;
  referenceImageFileIds?: string[];
}
/** The send as the server takes it. The gold issued is what was typed, never the hint (FR-19-4). */
export function orderCopyInput(v: OrderCopyValues, lead?: LeadSend): OperationInput<'createOrderCopyAndJob'> {
  return {
    title: v.title.trim(),
    brief: v.brief.trim(),
    qty: wholeNumber(v.qty) ?? 0,
    purityId: v.purityId,
    ...(v.styleId ? { styleId: v.styleId } : {}),
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    ...(v.designId ? { designId: v.designId } : {}),
    targetGrossG: v.targetGrossG.trim(),
    targetNetG: v.targetNetG.trim(),
    toleranceG: v.toleranceG.trim(),
    karigarId: v.karigarId,
    dueDate: v.dueDate,
    goldIssuedG: v.goldIssuedG.trim(),
    ...(lead ? { leadId: lead.leadId, lineNo: lead.lineNo } : {}),
    ...(lead?.referenceImageFileIds?.length ? { referenceImageFileIds: lead.referenceImageFileIds } : {}),
  };
}
/** Where a refusal shows: under its field when the form has one, else beside "Send the order copy". */
export function orderCopyRefusal(refusal: { field?: string; message: string } | null): { field: string; message: string } | { notice: string } | null {
  if (!refusal) return null;
  return refusal.field && FORM_FIELDS.includes(refusal.field) ? { field: refusal.field, message: refusal.message } : { notice: refusal.message };
}
/** The form after an answer: cleared once sent, kept as typed after a refusal (EP-19-S3 AC4). */
export const valuesAfterSend = (v: OrderCopyValues, sent: boolean): OrderCopyValues => (sent ? EMPTY_ORDER_COPY : v);
/** The input of the gold hint, or null until a karigar, a whole number of pieces and a weight above zero are given. */
export function suggestionInput(v: OrderCopyValues): { karigarId: string; qty: number; targetGrossG: string } | null {
  const qty = wholeNumber(v.qty);
  const gross = gramsToUnits(v.targetGrossG);
  if (!v.karigarId || qty === null || qty < 1 || !gross.ok || gross.units <= 0) return null;
  return { karigarId: v.karigarId, qty, targetGrossG: unitsToGrams(gross.units) };
}
/** "161.1200 g suggested · 160.0000 g target + 0.7% wastage" (EP-19-S4 AC1). */
export const suggestionHint = (s: { suggestedG: string; targetG: string; allowanceBp: number }): string =>
  `${s.suggestedG} g suggested · ${s.targetG} g target + ${bpPercent(s.allowanceBp)}% wastage`;
/**
 * `order-copy` (EP-19-S3, S4, EP-30-S5). With a `leadId` and `lineNo` it is the make route of a lead
 * line; without a lead: build the order copy, pick the karigar and date,
 * type the gold issued, send. With a `designId` param it opens as a reorder draft (S13).
 */
export function OrderCopyPage() {
  const { route } = useNavigation();
  const designId = route.params?.designId;
  const leadId = route.params?.leadId;
  const lineNo = route.params?.lineNo;
  if (leadId) return <LeadOrderCopy leadId={leadId} lineNo={lineNo !== undefined && /^\d+$/.test(lineNo) ? Number(lineNo) : null} />;
  return designId ? <ReorderDraftForm designId={designId} /> : <OrderCopyForm initial={EMPTY_ORDER_COPY} />;
}
type RoutingLead = OperationResult<'readLeadRouting'>['lead'];
type RoutingLine = RoutingLead['lines'][number];
/** The lead's own title up to the first " · ": "Sharma · haram" reads "Sharma". */
const titleHead = (title: string): string => title.split(' · ')[0];
/**
 * The form's first values for a lead line (EP-30-S5 AC1): the line name as title, "{name} · {style}. "
 * as the start of the brief, the line's quantity and approximate weight, and a due date three days
 * before the customer needs it, when there is a date. Nothing else is guessed.
 */
export function valuesFromLeadLine(lead: Pick<RoutingLead, 'neededBy'>, line: RoutingLine): OrderCopyValues {
  const name = line.name ?? '';
  return {
    ...EMPTY_ORDER_COPY,
    title: name,
    brief: `${name}${line.style ? ` · ${line.style}` : ''}. `,
    qty: line.qty === null ? '' : String(line.qty),
    targetGrossG: line.approxWeightG ?? '',
    dueDate: lead.neededBy ? addShopDays(lead.neededBy, -3) : '',
  };
}
/** "From the Sharma lead · 2 × Kundan Choker, Kundan · this becomes a job on the karigar’s phone". */
export const leadOrderCopySubtitle = (lead: Pick<RoutingLead, 'title'>, line: RoutingLine): string =>
  `From the ${titleHead(lead.title)} lead · ${line.qty ?? 1} × ${line.name ?? ''}${line.style ? `, ${line.style}` : ''} · this becomes a job on the karigar’s phone`;
/** "LD-2026-208 · Ramesh Sharma · line 1 of 2, Temple Haram": the lead a make route starts from, as the lead screens name it. */
export const leadSourceText = (lead: Pick<RoutingLead, 'leadId' | 'customerName' | 'title' | 'lineCount'>, line: RoutingLine): string =>
  `${lead.leadId} · ${lead.customerName ?? titleHead(lead.title)} · line ${line.lineNo + 1} of ${lead.lineCount}${line.name ? `, ${line.name}` : ''}`;
/** `order-copy` from one line of a lead: reads the lead's lines and photos, then shows the form (EP-30-S5). */
export function LeadOrderCopy({ leadId, lineNo }: { leadId: string; lineNo: number | null }) {
  const { go } = useNavigation();
  const routing = useQuery(leadRoutingQuery(leadId));
  const detail = useQuery(defineQuery({ op: 'readLead', input: { leadId } }));
  const lead = routing.data?.lead;
  const line = lead && lineNo !== null ? lead.lines.find((l) => l.lineNo === lineNo) : undefined;
  const back = (
    <Button variant="quiet" onClick={() => go('lead-convert', { leadId })} className="mb-2 -ml-3">
      Back to the lead
    </Button>
  );
  return (
    <QueryBoundary label="lead" query={routing}>
      {lead && lineNo !== null && line?.route && (
        <div>
          <PageHeader title="Order copy to a karigar" />
          <Card className="space-y-3">
            <Notice tone="wait">{LEAD_ROUTE_MESSAGES.alreadyRouted}</Notice>
            <Button onClick={() => go('lead-convert', { leadId })}>Back to the lead</Button>
          </Card>
        </div>
      )}
      {lead && lineNo !== null && line && !line.route && (
        <QueryBoundary label="lead photos" query={detail}>
          {detail.data && (
            <div>
              {back}
              <OrderCopyForm
                key={`${leadId}-${lineNo}`}
                initial={valuesFromLeadLine(lead, line)}
                lead={{
                  send: { leadId, lineNo, referenceImageFileIds: detail.data.lead.attachmentFileIds },
                  subtitle: leadOrderCopySubtitle(lead, line),
                  source: leadSourceText(lead, line),
                }}
              />
            </div>
          )}
        </QueryBoundary>
      )}
      {lead && (lineNo === null || !line) && (
        <div>
          <PageHeader title="Order copy to a karigar" />
          <Card className="space-y-3">
            <p className="text-[15px] text-ink-2">Choose the line of the lead to make first.</p>
            <Button onClick={() => go('lead-convert', { leadId })}>Back to the lead</Button>
          </Card>
        </div>
      )}
    </QueryBoundary>
  );
}
export function ReorderDraftForm({ designId }: { designId: string }) {
  const draft = useQuery(reorderDraftQuery(designId));
  const d = draft.data?.draft;
  return (
    <QueryBoundary label="reorder draft" query={draft}>
      {d && <OrderCopyForm key={d.designId} initial={valuesFromDraft(d)} karigarNote={d.karigarNote} />}
    </QueryBoundary>
  );
}
export function OrderCopyForm({
  initial,
  karigarNote = null,
  lead,
}: {
  initial: OrderCopyValues;
  karigarNote?: string | null;
  /** Set when the send is the make route of a lead line (EP-30-S5); `source` names the lead and line the form came from. */
  lead?: { send: LeadSend; subtitle: string; source?: string };
}) {
  const { go } = useNavigation();
  const [values, setValues] = useState<OrderCopyValues>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof OrderCopyValues, string>>>({});
  const [sent, setSent] = useState<string | null>(null);
  const send = useAction(createOrderCopyAndJob);
  const metalPool = useMetalPoolEnabled();
  const balance = useQuery(poolBalanceQueryWhen(metalPool));
  const pickerList = usePagedQuery({ op: 'listKarigarPicker', input: {} });
  const suggestion = useQuery(suggestedGoldQuery(suggestionInput(values)));
  const karigar = pickerList.items.find((k) => k.id === values.karigarId);
  const firstName = karigar?.name.split(' ')[0];
  const change = (next: Partial<OrderCopyValues>) => setValues((prev) => ({ ...prev, ...next }));
  const blur = (field: GramsField) => change({ [field]: gramsOnBlur(values[field]) });
  const routed = orderCopyRefusal(send.refusal);
  const errorOf = (field: keyof OrderCopyValues): string | undefined =>
    errors[field] ?? (routed && 'field' in routed && routed.field === field ? routed.message : undefined);
  // A warning only: the server decides when the gold is issued (EP-18-S10).
  const overPool = metalPool && balance.data !== undefined && isOverPool(balance.data.balanceUnits, values.goldIssuedG);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSent(null);
    const found = orderCopyErrors(values);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    settle(await send.run(orderCopyInput(values, lead?.send)));
  };
  const settle = (answer: Awaited<ReturnType<typeof send.run>>) => {
    setValues((prev) => valuesAfterSend(prev, answer.ok));
    if (!answer.ok) return;
    // From a lead the answer is the job code on the convert screen, not a card here (EP-30-S5 AC3).
    if (lead) go('lead-convert', { leadId: lead.send.leadId, sent: answer.data.id });
    else setSent(answer.data.id);
  };
  const grams = (field: GramsField, label: string, placeholder: string, hint?: string, extraError?: string) => (
    <Field label={label} hint={hint} error={errorOf(field) ?? extraError}>
      <Input
        inputMode="decimal"
        className="font-mono"
        value={values[field]}
        onChange={(e) => change({ [field]: e.target.value })}
        onBlur={() => blur(field)}
        placeholder={placeholder}
      />
    </Field>
  );
  return (
    <form onSubmit={(e) => void submit(e)}>
      <PageHeader title="Order copy to a karigar" subtitle={lead?.subtitle ?? 'This becomes a job on the karigar’s phone.'} />
      <div className="space-y-5">
        {sent && (
          <Card className="space-y-3">
            <Notice tone="live">Sent as {sent}. It is on the karigar’s phone to accept.</Notice>
            <Button onClick={() => go('job-tracker')}>See the job tracker</Button>
          </Card>
        )}
        {lead?.source && (
          <Card className="space-y-1">
            <SectionLabel>Filled in from this lead</SectionLabel>
            <p className="text-[15px] font-semibold text-ink">{lead.source}</p>
          </Card>
        )}
        <Card className="space-y-4">
          <SectionLabel>What you send · the brief</SectionLabel>
          {lead?.send.referenceImageFileIds && lead.send.referenceImageFileIds.length > 0 && <LeadPhotos fileIds={lead.send.referenceImageFileIds} />}
          {values.designId && <p className="text-sm text-ink-3">Reorder of design {values.designId}. Weights are typed fresh, never copied.</p>}
          <Field label="What it is" error={errorOf('title')}>
            <Input value={values.title} onChange={(e) => change({ title: e.target.value })} placeholder="Chettinad long haram" autoComplete="off" />
          </Field>
          <Field label="The brief, in your words and theirs" error={errorOf('brief')}>
            <Textarea className="min-h-32" value={values.brief} onChange={(e) => change({ brief: e.target.value })} />
          </Field>
        </Card>
        <Card className="space-y-4">
          <SectionLabel>The targets and who makes it</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="How many" error={errorOf('qty')}>
              <Input inputMode="numeric" value={values.qty} onChange={(e) => change({ qty: e.target.value })} />
            </Field>
            <div>
              <PurityPicker label="Purity" value={values.purityId} onChange={(purityId) => change({ purityId })} error={errorOf('purityId')} />
            </div>
            <div>
              <StylePicker label="Style" value={values.styleId} onChange={(styleId) => change({ styleId })} error={errorOf('styleId')} />
            </div>
            <div>
              <CategoryPicker label="Category" value={values.categoryId} onChange={(categoryId) => change({ categoryId })} error={errorOf('categoryId')} />
            </div>
            {grams('targetGrossG', 'Finished piece should weigh (g)', '80.0000', 'each')}
            {grams('targetNetG', 'Gold inside it, after stones (g)', '70.0000', 'each')}
            {grams('toleranceG', 'Allowed to be off by (g)', '0.5000', 'on the finished weight')}
          </div>
          <div className="max-w-md">
            <KarigarPicker label="Who makes it" value={values.karigarId} onChange={(karigarId) => change({ karigarId })} />
            {karigarNote && !values.karigarId && (
              <div className="mt-2">
                <Notice tone="wait">{karigarNote}</Notice>
              </div>
            )}
          </div>
        </Card>
        <Card className="space-y-4">
          <SectionLabel>The due date and the gold you hand over</SectionLabel>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date" hint="3 days before the customer needs it, for QC" error={errorOf('dueDate')}>
              <Input type="date" value={values.dueDate} onChange={(e) => change({ dueDate: e.target.value })} />
            </Field>
            {grams(
              'goldIssuedG',
              `Pure gold issued${firstName ? ` to ${firstName}` : ''} (g)`,
              '',
              suggestion.data ? suggestionHint(suggestion.data) : 'Type the gold you hand over. A suggestion shows once you give the karigar, how many and the weight.',
              overPool && balance.data ? `The metal pool holds ${balance.data.balanceG} g.` : undefined,
            )}
          </div>
          {metalPool && (
            <div className="text-sm text-ink-3">
              <QueryBoundary label="metal pool balance" query={balance}>
                {balance.data && <p>{balance.data.balanceG} g in the metal pool</p>}
              </QueryBoundary>
            </div>
          )}
        </Card>
        <ActionError
          refusal={routed && 'notice' in routed ? { message: routed.notice } : null}
          maybeNotSaved={send.maybeNotSaved}
          onRetry={() => void send.retry().then(settle)}
          busy={send.busy}
        />
        <ActionButton type="submit" variant="primary" size="lg" busy={send.busy}>
          Send the order copy
        </ActionButton>
        <p className="max-w-3xl text-sm text-ink-3">
          On send this becomes a karigar job{metalPool ? ' and the gold issued is drawn from the metal pool' : ' and the gold issued is recorded on it'}. The karigar accepts and confirms the date, works it, marks it ready, and hands it over as a parcel.
        </p>
      </div>
    </form>
  );
}
