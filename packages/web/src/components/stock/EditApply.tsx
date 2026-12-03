import { useState } from 'react';
import { EDIT_MESSAGES } from '@goldsmith/shared';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { settingsQuery } from '../settings/settings-queries';
import { ActionButton, ActionError, Button, Card, Notice, OtpPanel, PageHeader, QueryBoundary, SectionLabel, StatusChip } from '../ui';
import {
  agoText,
  applyEditAction,
  askLine,
  cardLine,
  decidedWhen,
  decisionWords,
  EDIT_QUEUE_INPUT,
  type EditItem,
  editProposalQuery,
  firstName,
  netLine,
  ownerAgreeEditAction,
  queueNotice,
  refuseEditAction,
} from './edit-queries';
/**
 * Screen 05, right side (EP-25-S4, S5, S7, S10): the owner reads the request, takes a token from
 * his own WhatsApp and applies it, or refuses. Without an `editId` param it is the owner's queue
 * ("STAFF WANTS A CODE"). The token digits never reach the browser; whether a token is needed is
 * shown from `readSettings`, and the server decides.
 */
export function EditApply() {
  const { route } = useNavigation();
  const editId = route.params?.editId;
  return editId ? <ApplyFor key={editId} editId={editId} /> : <EditQueue />;
}
function EditQueue() {
  const { can } = useSession();
  return (
    <div>
      <PageHeader title="Apply a proposed change" subtitle="Changes staff have asked for, waiting on the owner." />
      {can('listEditProposals') ? (
        <QueueList />
      ) : (
        <Card>
          <p className="text-[15px] text-ink-2">Only the owner sees the edits waiting for him. Open a piece in Showroom stock to see its edits.</p>
        </Card>
      )}
    </div>
  );
}
export function QueueList() {
  const list = usePagedQuery({ op: 'listEditProposals', input: EDIT_QUEUE_INPUT });
  const notice = queueNotice(list.items);
  return (
    <QueryBoundary label="edits waiting for you" query={pagedBoundaryQuery(list)}>
      {list.items.length === 0 ? (
        <Card>
          <p className="text-[15px] text-ink-2">Nothing is waiting. No staff member has asked for a change.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {notice && <Notice tone="wait">{notice}</Notice>}
          <SectionLabel>STAFF WANTS A CODE</SectionLabel>
          <ul className="space-y-3">
            {list.items.map((e) => (
              <li key={e.editId}>
                <QueueCard edit={e} />
              </li>
            ))}
          </ul>
          {list.hasMore && (
            <Button onClick={list.loadMore} disabled={list.loadingMore}>
              Show more
            </Button>
          )}
        </div>
      )}
    </QueryBoundary>
  );
}
function QueueCard({ edit }: { edit: EditItem }) {
  const { go } = useNavigation();
  const { serverNow } = useSession();
  const agree = useAction(ownerAgreeEditAction);
  const refuse = useAction(refuseEditAction);
  const open = () => go('edit-apply', { editId: edit.editId });
  return (
    <Card className="border-l-4 border-l-wait">
      <p className="text-[15px] font-semibold text-ink">{cardLine(edit, serverNow())}</p>
      {edit.reason && <p className="mt-1 text-[15px] text-ink-2">“{edit.reason}”</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        <ActionButton variant="primary" busy={agree.busy} onClick={() => void agree.run({ editId: edit.editId, version: edit.version }).then((a) => a.ok && open())}>
          Send the code
        </ActionButton>
        <ActionButton variant="danger" busy={refuse.busy} onClick={() => void refuse.run({ editId: edit.editId, version: edit.version })}>
          Refuse
        </ActionButton>
        <Button variant="quiet" onClick={open}>
          Open
        </Button>
      </div>
      <ActionError refusal={agree.refusal ?? refuse.refusal} maybeNotSaved={agree.maybeNotSaved || refuse.maybeNotSaved} />
    </Card>
  );
}
/** One proposal by its code: the panel, or the server's not-found sentence. */
export function ApplyFor({ editId }: { editId: string }) {
  const { go } = useNavigation();
  const read = useQuery(editProposalQuery(editId));
  if (read.error?.code === 'not_found') {
    return (
      <div>
        <PageHeader title="Apply a proposed change" />
        <Notice tone="wait">{read.error.message}</Notice>
        <Button variant="quiet" onClick={() => go('edit-apply')}>
          All waiting edits
        </Button>
      </div>
    );
  }
  const edit = read.data?.edit;
  return (
    <QueryBoundary label="edit" query={read}>
      {edit && <EditPanel edit={edit} />}
    </QueryBoundary>
  );
}
export function EditPanel({ edit }: { edit: EditItem }) {
  const { go } = useNavigation();
  const { can } = useSession();
  const open = edit.status === 'proposed' || edit.status === 'token_sent';
  const net = netLine(edit);
  const when = decidedWhen(edit);
  return (
    <div>
      <PageHeader
        title="Apply a proposed change"
        subtitle="Only the owner can apply this, and only with a token from his own WhatsApp."
        actions={<StatusChip kind="edit" value={edit.status} />}
      />
      <div className="max-w-2xl space-y-5">
        <Card className="border-l-4 border-l-wait">
          <p className="text-[15px] font-semibold text-ink">{askLine(edit)}</p>
          <p className="text-sm text-ink-3">{edit.pieceName}</p>
          {edit.reason && <p className="mt-1 text-[15px] text-ink-2">“{edit.reason}”</p>}
          {net && <p className="mt-2 text-sm text-ink-2">{net}</p>}
        </Card>
        {!open && (
          <Notice tone={edit.status === 'applied' ? 'live' : 'wait'}>
            {[decisionWords(edit), when].filter(Boolean).join(' · ')}.
            {edit.status === 'refused' && <> The tag is as it was.{edit.refuseReason && <> “{edit.refuseReason}”</>}</>}
            {edit.status === 'void' && <> The piece left stock before this was decided.</>}
          </Notice>
        )}
        {open && !can('ownerAgreeEdit') && (
          <Notice tone="wait">{edit.status === 'token_sent' ? "Waiting for the owner's code." : 'Waiting for the owner. Only he can agree to this and apply it.'}</Notice>
        )}
        {open && can('ownerAgreeEdit') && <OwnerSteps edit={edit} />}
        <Button variant="quiet" onClick={() => go('stock', { pieceId: edit.tagNo })}>
          Back to the piece
        </Button>
      </div>
    </div>
  );
}
function OwnerSteps({ edit }: { edit: EditItem }) {
  const { user, serverNow } = useSession();
  const settings = useQuery(settingsQuery);
  const agree = useAction(ownerAgreeEditAction);
  const apply = useAction(applyEditAction);
  const refuse = useAction(refuseEditAction);
  const [code, setCode] = useState('');
  const [sendNote, setSendNote] = useState<string | null>(null);
  // Until the rule is read the token is asked for; the server decides either way.
  const needToken = settings.data?.settings.requireEditToken ?? true;
  const tokenSent = edit.status === 'token_sent';
  const failedSend = sendNote ?? (edit.token && !edit.token.sent ? EDIT_MESSAGES.sendFailed : null);
  const proposer = firstName(edit.proposedBy.name);
  const askToken = async () => {
    setSendNote(null);
    setCode('');
    const a = await agree.run({ editId: edit.editId, version: edit.version });
    if (a.ok && !a.data.sent) setSendNote(a.data.message ?? EDIT_MESSAGES.sendFailed);
  };
  const runApply = () => void apply.run({ editId: edit.editId, version: edit.version, ...(needToken ? { token: code } : {}) });
  return (
    <>
      <Card>
        <SectionLabel className="mb-3">1 · Do you agree with the change?</SectionLabel>
        <div className="flex flex-wrap gap-3">
          {needToken && (
            <ActionButton variant="primary" busy={agree.busy} onClick={() => void askToken()}>
              {tokenSent ? 'Send a new token' : 'Yes, send me a token'}
            </ActionButton>
          )}
          <ActionButton variant="danger" busy={refuse.busy} onClick={() => void refuse.run({ editId: edit.editId, version: edit.version })}>
            Refuse
          </ActionButton>
        </div>
        {!needToken && <p className="mt-2 text-sm text-ink-2">The shop rule asks for no token. Apply the change below, or refuse it.</p>}
        <div className="mt-3 space-y-2">
          <ActionError refusal={agree.refusal} maybeNotSaved={agree.maybeNotSaved} onRetry={() => void agree.retry()} busy={agree.busy} />
          <ActionError refusal={refuse.refusal} maybeNotSaved={refuse.maybeNotSaved} onRetry={() => void refuse.retry()} busy={refuse.busy} />
        </div>
      </Card>
      {needToken && (
        <Card className={tokenSent ? '' : 'opacity-60'}>
          <SectionLabel className="mb-3">2 · Enter the token sent to your WhatsApp</SectionLabel>
          {tokenSent ? (
            <div className="space-y-3">
              {edit.token && edit.token.sent && !sendNote && (
                <p className="text-sm text-ink-3">
                  To {firstName(user.name)}'s phone · {agoText(edit.token.issuedAt, serverNow()) === 'just now' ? 'now' : agoText(edit.token.issuedAt, serverNow())}
                </p>
              )}
              {failedSend && <Notice tone="stop">{failedSend}</Notice>}
              <OtpPanel recipient={firstName(user.name)} context={`JGD: confirm edit to ${edit.tagNo}.`} token={null} value={code} onChange={setCode} error={apply.refusal?.message} />
            </div>
          ) : (
            <p className="text-sm text-ink-3">Agree first, and a token is sent to your phone.</p>
          )}
        </Card>
      )}
      <Card className={!needToken || tokenSent ? '' : 'opacity-60'}>
        <SectionLabel className="mb-3">{needToken ? '3' : '2'} · Apply it</SectionLabel>
        <p className="mb-3 text-sm text-ink-2">
          {edit.netAfterG !== null ? `Pure gold becomes ${edit.netAfterG} g. ` : ''}The change is kept against {proposer}'s name{needToken ? ', your token,' : ''} and the old and new values.
          Staff see it update in stock.
        </p>
        <ActionButton variant="primary" size="lg" busy={apply.busy} disabled={needToken && (!tokenSent || code.length !== 6)} onClick={runApply}>
          Apply the change
        </ActionButton>
        {(!needToken || !tokenSent) && (
          <div className="mt-3">
            <ActionError refusal={apply.refusal} maybeNotSaved={apply.maybeNotSaved} onRetry={() => void apply.retry()} busy={apply.busy} />
          </div>
        )}
        {needToken && tokenSent && apply.maybeNotSaved && (
          <div className="mt-3">
            <ActionError refusal={null} maybeNotSaved onRetry={() => void apply.retry()} busy={apply.busy} />
          </div>
        )}
      </Card>
    </>
  );
}
