import { LEAD_MESSAGES } from '@goldsmith/shared';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, DetailDrawer, DrawerSection, Field, Input, Notice, QueryBoundary, StatusChip } from '../ui';
import { formatCustomerPhone } from '../people/customer-rows';
import { canConvert, canMarkLost, convertLabel, slaLine, weightLabel } from './lead-rows';
import type { LeadDetail } from './lead-rows';
import { sourceLabel } from './util';
import { LeadApprovalsSection } from './LeadApprovals';
import { LeadWorkOrders } from './WorkOrderInfo';
/** Starting or losing a lead changes the inbox, the drawer, the rail badge, the late-lead list and the convert screen. */
const affectsReads = () => [{ op: 'listLeads' }, { op: 'readLead' }, { op: 'readRailBadges' }, { op: 'readLateLeads' }, { op: 'readLeadRouting' }];
export const startWorkingLead = defineAction({ op: 'startWorkingLead', affects: affectsReads });
export const markLeadLost = defineAction({ op: 'markLeadLost', affects: affectsReads });
/** One lead: what they want, the photo, and the two actions (EP-28-S3 AC5, S4 AC4, S10, S11). */
export function LeadDrawer({ leadId, onClose }: { leadId: string; onClose: () => void }) {
  const detail = useQuery(defineQuery({ op: 'readLead', input: { leadId } }));
  const lead = detail.data?.lead;
  return (
    <DetailDrawer
      open
      onClose={onClose}
      title={lead?.title ?? 'Lead'}
      subtitle={lead ? `${lead.leadId} · ${sourceLabel[lead.source]} · ${lead.ageLabel}` : leadId}
    >
      <QueryBoundary label="lead" query={detail}>
        {lead && <LeadBody lead={lead} />}
      </QueryBoundary>
    </DetailDrawer>
  );
}
export function LeadBody({ lead }: { lead: LeadDetail }) {
  const sla = slaLine(lead);
  return (
    <>
      <p className="mb-3 flex flex-wrap items-center gap-2">
        <StatusChip kind="lead" value={lead.state} />
        {sla && <span className={sla.late ? 'font-semibold text-stop' : 'text-ink-3'}>{sla.label}</span>}
        {!sla && lead.state === 'being_worked' && <span className="font-semibold text-live">being worked</span>}
      </p>
      <DrawerSection title="Who it is for" defaultOpen>
        <p className="font-semibold text-ink">{lead.customerName ?? 'Not given'}</p>
        {lead.phone && <p className="text-sm text-ink-3">{formatCustomerPhone(lead.phone)}</p>}
        {lead.customerId && <p className="text-sm text-ink-3">Known customer {lead.customerId}</p>}
        {lead.neededBy && <p className="mt-1 text-sm text-ink-2">Needed by {lead.neededBy}</p>}
      </DrawerSection>
      <DrawerSection title="What they want" defaultOpen>
        <ul className="divide-y divide-line">
          {lead.items.map((i, n) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: lines carry no id and keep their stored position
            <li key={n} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span>
                <span className="block font-semibold text-ink">
                  {i.qty ?? 1} × {i.name ?? 'Item'}
                </span>
                {i.style && <span className="block text-sm text-ink-3">{i.style}</span>}
              </span>
              {i.approxWeightG !== null && <span className="font-mono text-sm font-medium text-ink tabular">about {weightLabel(i.approxWeightG)} each</span>}
            </li>
          ))}
        </ul>
      </DrawerSection>
      {lead.attachmentFileIds.length > 0 && (
        <DrawerSection title="Photo" defaultOpen>
          <LeadPhotos fileIds={lead.attachmentFileIds} />
        </DrawerSection>
      )}
      {lead.note && (
        <DrawerSection title="Anything else they said" defaultOpen>
          <p>{lead.note}</p>
        </DrawerSection>
      )}
      {lead.lostReason && (
        <DrawerSection title="Why it was lost" defaultOpen>
          <p>{lead.lostReason}</p>
        </DrawerSection>
      )}
      {canConvert(lead.state) && <LeadWorkOrders leadId={lead.leadId} />}
      <LeadApprovalsSection leadId={lead.leadId} />
      <LeadActions lead={lead} />
    </>
  );
}
/** Thumbnails through signed, expiring links (EP-09-S5, EP-28-S4 AC4). */
export function LeadPhotos({ fileIds }: { fileIds: string[] }) {
  const links = useQuery(defineQuery({ op: 'readFileLinks', input: { files: fileIds.map((fileId) => ({ fileId, size: 'thumbnail' as const })) } }));
  return (
    <QueryBoundary label="photo" query={links}>
      <div className="flex flex-wrap gap-2">
        {(links.data?.links ?? []).map((l) => (
          <img key={l.fileId} src={l.url} alt="What the customer showed, attached to the lead" className="h-24 w-24 rounded-lg border border-line object-cover" />
        ))}
      </div>
    </QueryBoundary>
  );
}
function LeadActions({ lead }: { lead: LeadDetail }) {
  const { can } = useSession();
  const { go } = useNavigation();
  const start = useAction(startWorkingLead);
  return (
    <div className="mt-4 space-y-4">
      {lead.state === 'needs_glance' && <Notice tone="wait">{LEAD_MESSAGES.notGlanced}</Notice>}
      {lead.state === 'opened' && can('startWorkingLead') && (
        <div className="flex flex-col items-start gap-1">
          <ActionButton variant="primary" busy={start.busy} onClick={() => void start.run({ leadId: lead.leadId })}>
            Start working
          </ActionButton>
          <ActionError refusal={start.refusal} maybeNotSaved={start.maybeNotSaved} onRetry={() => void start.retry()} busy={start.busy} />
        </div>
      )}
      {canConvert(lead.state) && can('readLeadRouting') && (
        <Button variant={lead.state === 'converted' || lead.state === 'opened' ? 'secondary' : 'primary'} onClick={() => go('lead-convert', { leadId: lead.leadId })}>
          {convertLabel(lead.state)}
        </Button>
      )}
      {canConvert(lead.state) && can('createApproval') && (
        <Button variant="secondary" onClick={() => go('approval-new', { leadId: lead.leadId })}>
          Send on approval
        </Button>
      )}
      {canMarkLost(lead.state) && can('markLeadLost') && <MarkLost leadId={lead.leadId} />}
    </div>
  );
}
/** "Mark lost" with the reason box (EP-28-S11). The server gives the sentence for an empty reason. */
export function MarkLost({ leadId }: { leadId: string }) {
  const [reason, setReason] = useState('');
  const lose = useAction(markLeadLost);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void lose.run({ leadId, reason });
  };
  return <MarkLostForm reason={reason} onReason={setReason} onSubmit={submit} busy={lose.busy} refusal={lose.refusal} maybeNotSaved={lose.maybeNotSaved} onRetry={() => void lose.retry()} />;
}
/** The form itself, with the refusal shown under the button and the typed reason kept. */
export function MarkLostForm(props: {
  reason: string;
  onReason: (reason: string) => void;
  onSubmit: (e: FormEvent) => void;
  busy: boolean;
  refusal: { message: string } | null;
  maybeNotSaved: boolean;
  onRetry: () => void;
}) {
  return (
    <form onSubmit={props.onSubmit} className="space-y-2 border-t border-line pt-4">
      <Field label="Why was it lost?" hint="For example: bought elsewhere. Do not type the customer's name or phone here.">
        <Input value={props.reason} onChange={(e) => props.onReason(e.target.value)} autoComplete="off" />
      </Field>
      <ActionButton type="submit" variant="secondary" busy={props.busy}>
        Mark lost
      </ActionButton>
      <ActionError refusal={props.refusal} maybeNotSaved={props.maybeNotSaved} onRetry={props.onRetry} busy={props.busy} />
    </form>
  );
}
