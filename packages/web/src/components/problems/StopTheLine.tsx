import { OctagonAlert } from 'lucide-react';
import { useState } from 'react';
import { type ProblemTargetKind, STOP_THE_LINE_WORDS as W } from '@goldsmith/shared';
import type { ActionSnapshot } from '../../query/action-controller';
import { useAction } from '../../query/use-action';
import { ActionButton, ActionError, Button, Field, Textarea } from '../ui';
import { raiseProblemAction } from './problem-queries';
interface Target {
  targetKind: ProblemTargetKind;
  /** The parcel code, the job code or the tag number. */
  targetId: string;
  /** A parcel's piece count, shown in the header line. */
  pieces?: number;
}
/** "Stop the line · BATCH-2026-044 · 12 pieces" (mockup 13). */
export function stopHeader({ targetKind, targetId, pieces }: Target): string {
  const count = targetKind === 'parcel' && pieces !== undefined ? ` · ${pieces} piece${pieces === 1 ? '' : 's'}` : '';
  return `${W.title} · ${targetId}${count}`;
}
/**
 * The staff composer (EP-24-S3, S4, BR-24-2): "Stop the line" opens the form; "Tell the owner"
 * raises the problem and the target stops until the owner clears it. A refusal shows the
 * server's sentence and keeps the typed text.
 */
export function StopTheLine(target: Target) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const raise = useAction(raiseProblemAction);
  if (!open) {
    return (
      <Button variant="danger" icon={<OctagonAlert size={16} aria-hidden />} onClick={() => setOpen(true)}>
        {W.title}
      </Button>
    );
  }
  const send = async () => {
    const answer = await raise.run({ targetKind: target.targetKind, targetId: target.targetId, text });
    if (answer.ok) {
      setText('');
      setOpen(false);
    }
  };
  return (
    <StopTheLineForm
      {...target}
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
/** The open composer: the header line, "What is wrong?", the server's sentence, Tell the owner and Cancel. */
export function StopTheLineForm({
  text,
  onText,
  refusal,
  maybeNotSaved,
  busy,
  onSend,
  onRetry,
  onCancel,
  ...target
}: Target & {
  text: string;
  onText: (text: string) => void;
  refusal: ActionSnapshot['refusal'];
  maybeNotSaved?: boolean;
  busy?: boolean;
  onSend: () => void;
  onRetry?: () => void;
  onCancel: () => void;
}) {
  return (
    <section aria-label={W.title} className="space-y-3 rounded-xl border border-stop/40 border-l-4 border-l-stop bg-surface p-4">
      <h3 className="text-[17px] font-semibold text-ink">{stopHeader(target)}</h3>
      <p className="text-[15px] text-ink-2">{W.nothingMoves}</p>
      <Field label={W.question}>
        <Textarea value={text} onChange={(e) => onText(e.target.value)} maxLength={1000} placeholder="For example, two kemp stones are loose." />
      </Field>
      <ActionError refusal={refusal} maybeNotSaved={maybeNotSaved} onRetry={onRetry} busy={busy} />
      <div className="flex flex-wrap gap-3">
        <ActionButton variant="danger" busy={busy} onClick={onSend}>
          {W.send}
        </ActionButton>
        <Button onClick={onCancel}>{W.cancel}</Button>
      </div>
    </section>
  );
}
