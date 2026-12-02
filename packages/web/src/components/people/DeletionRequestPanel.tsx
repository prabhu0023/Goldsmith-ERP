import type { OperationResult } from '@goldsmith/shared';
import { useState } from 'react';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Field, Input, QueryBoundary, StatusChip } from '../ui';
import { consentTimeLabel } from './customer-rows';
type DeletionRequestRow = OperationResult<'listDeletionRequests'>['items'][number];
/** Recording or deciding changes the requests shown; the run changes the customer, so they are read again too. */
const affectsRequests = () => [{ op: 'listDeletionRequests' }, { op: 'listCustomers' }, { op: 'readCustomer' }];
export const createDeletionRequest = defineAction({ op: 'createDeletionRequest', affects: affectsRequests });
export const decideDeletionRequest = defineAction({ op: 'decideDeletionRequest', affects: affectsRequests });
const STATUS_TEXT: Record<DeletionRequestRow['status'], string> = {
  open: 'Waiting for the owner',
  approved: 'Approved, being carried out',
  refused: 'Refused',
  done: 'Personal data erased',
};
/**
 * The customer's deletion requests (EP-39-S7, S8). Staff and the owner record a request the
 * customer makes at the counter; the owner approves or refuses an open one with a reason.
 */
export function DeletionRequestPanel({ customerId }: { customerId: string }) {
  const requests = useQuery(defineQuery({ op: 'listDeletionRequests', input: { customerId } }));
  return (
    <QueryBoundary label="deletion requests" query={requests}>
      {requests.data && <DeletionRequestBody customerId={customerId} items={requests.data.items} />}
    </QueryBoundary>
  );
}
function DeletionRequestBody({ customerId, items }: { customerId: string; items: readonly DeletionRequestRow[] }) {
  const { can } = useSession();
  const open = items.find((r) => r.status === 'open');
  const latest = items[0];
  return (
    <div className="space-y-3">
      {latest ? (
        <p>
          <span className="font-mono">{latest.id}</span> · <StatusChip tone={latest.status === 'open' ? 'wait' : 'closed'} label={STATUS_TEXT[latest.status]} /> · received at the counter{' '}
          {consentTimeLabel(latest.receivedAtLocal)} · {latest.recordedBy ?? 'Unknown'}
          {latest.reason ? ` · Reason: ${latest.reason}` : ''}
        </p>
      ) : (
        <p>No deletion request has been recorded.</p>
      )}
      {open ? (
        can('decideDeletionRequest') ? <DecideRequest request={open} /> : <p>The owner will approve or refuse it.</p>
      ) : (
        can('createDeletionRequest') && <RecordRequest customerId={customerId} />
      )}
    </div>
  );
}
function RecordRequest({ customerId }: { customerId: string }) {
  const record = useAction(createDeletionRequest);
  return (
    <div className="flex flex-col items-start gap-1">
      <p>Record it when the customer asks, in person, to have their details deleted. The owner then decides.</p>
      <ActionButton size="sm" busy={record.busy} onClick={() => void record.run({ customerId, receivedVia: 'counter' })}>
        Record deletion request
      </ActionButton>
      <ActionError refusal={record.refusal} maybeNotSaved={record.maybeNotSaved} onRetry={() => void record.retry()} busy={record.busy} />
    </div>
  );
}
function DecideRequest({ request }: { request: DeletionRequestRow }) {
  const [reason, setReason] = useState('');
  const decide = useAction(decideDeletionRequest);
  const refusal = decide.refusal;
  const onReason = refusal?.code === 'validation' && refusal.field === 'reason' ? refusal.message : undefined;
  const beside = refusal && !onReason ? refusal : null;
  const send = (decision: 'approve' | 'refuse') =>
    void decide.run({ requestId: request.id, version: request.version, decision, reason });
  return (
    <div className="space-y-3">
      <p>Approving erases the name, phone, address, birthday and anniversary, the linked leads and their files. It cannot be undone.</p>
      <Field label="Reason" hint="Do not type the customer's name or phone here. The reason is kept in the security log." error={onReason}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} autoComplete="off" />
      </Field>
      <div className="flex flex-wrap items-start gap-2">
        <ActionButton size="sm" variant="danger" busy={decide.busy} onClick={() => send('approve')}>
          Approve
        </ActionButton>
        <ActionButton size="sm" busy={decide.busy} onClick={() => send('refuse')}>
          Refuse
        </ActionButton>
      </div>
      <ActionError refusal={beside} maybeNotSaved={decide.maybeNotSaved} onRetry={() => void decide.retry()} busy={decide.busy} />
    </div>
  );
}
