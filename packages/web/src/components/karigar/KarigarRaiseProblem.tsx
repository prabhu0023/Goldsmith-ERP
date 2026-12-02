import { AlertTriangle } from 'lucide-react';
import { useState } from 'react';
import type { ActionSnapshot } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { ActionButton, ActionError, Button, Field } from '../ui';
import { phoneTextareaCls } from './KarigarJobSheet';
import { canRaiseProblem, type MyJob, raiseMyProblem } from './karigar-queries';
/**
 * "Raise a problem" on the karigar's own job (EP-20-S8), in the phone's large layout. Sending it
 * stops the job until the owner starts it again; the karigar has no button to clear it (AC3). Not
 * shown on a handed-over or cancelled job (AC5).
 */
export function KarigarRaiseProblem({ job }: { job: Pick<MyJob, 'code' | 'status' | 'cancelledAt'> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const raise = useAction(raiseMyProblem);
  if (!canRaiseProblem(job)) return null;
  if (!open) {
    return (
      <Button variant="danger" size="lg" block icon={<AlertTriangle size={20} aria-hidden />} onClick={() => setOpen(true)}>
        Raise a problem
      </Button>
    );
  }
  const send = async () => {
    const answer = await raise.run({ targetKind: 'job', targetId: job.code, text });
    if (answer.ok) {
      setText('');
      setOpen(false);
    }
  };
  return (
    <RaiseProblemForm
      text={text}
      onText={setText}
      refusal={raise.refusal}
      maybeNotSaved={raise.maybeNotSaved}
      busy={raise.busy}
      onSend={() => void send()}
      onRetry={() => void raise.retry()}
      onCancel={() => setOpen(false)}
    />
  );
}
/** The open form: "What is wrong", the server's sentence on the field, Send and Cancel. */
export function RaiseProblemForm({
  text,
  onText,
  refusal,
  maybeNotSaved,
  busy,
  onSend,
  onRetry,
  onCancel,
}: {
  text: string;
  onText: (text: string) => void;
  refusal: ActionSnapshot['refusal'];
  maybeNotSaved?: boolean;
  busy?: boolean;
  onSend: () => void;
  onRetry?: () => void;
  onCancel: () => void;
}) {
  const fieldRefusal = refusal?.field === 'text' ? refusal.message : null;
  return (
    <section aria-label="Raise a problem" className="space-y-3 rounded-xl border border-stop/40 bg-surface p-4">
      <h3 className="text-[17px] font-semibold text-ink">Raise a problem</h3>
      <p className="text-[15px] text-ink-2">The job stops. Only the owner can start it again.</p>
      <Field label="What is wrong" error={fieldRefusal ?? undefined} size="karigar">
        <textarea
          value={text}
          onChange={(e) => onText(e.target.value)}
          maxLength={1000}
          placeholder="For example, two kemp stones are loose."
          className={phoneTextareaCls}
        />
      </Field>
      <ActionError refusal={refusal && !fieldRefusal ? refusal : null} maybeNotSaved={maybeNotSaved} onRetry={onRetry} busy={busy} size="karigar" />
      <ActionButton variant="danger" size="lg" block busy={busy} stateSize="karigar" onClick={onSend}>
        Send the problem
      </ActionButton>
      <Button size="lg" block onClick={onCancel}>
        Cancel
      </Button>
    </section>
  );
}
