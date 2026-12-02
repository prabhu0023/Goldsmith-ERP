import { Camera } from 'lucide-react';
import { useRef, useState } from 'react';
import { createUploader } from '../../api/file-upload';
import { useQueryClient } from '../../query/QueryProvider';
import { useAction } from '../../query/use-action';
import { useConnection } from '../../query/use-connection';
import { ActionButton, ActionError, Field, Notice } from '../ui';
import { phoneTextareaCls } from './KarigarJobSheet';
import { ATTACHMENT_READS, type MyJob, saveMyJobNote } from './karigar-queries';
export const UPDATE_SENT = 'Sent. The desk can see it now.';
/**
 * The bench update (EP-20-S10a): "Anything to tell the desk?" and "Add a photo (optional)", sent
 * with "Send the update". The photo goes up first as the job's bench attachment (EP-09, owner
 * `job`, role `bench`), then the note through Update Job note. The same note also goes with the
 * next step (EP-20-S5). Nothing is queued while there is no connection (D6).
 */
export function BenchUpdate({ job, note, onNote }: { job: Pick<MyJob, 'code' | 'version'>; note: string; onNote: (note: string) => void }) {
  const queries = useQueryClient();
  const connection = useConnection();
  const uploader = useRef(createUploader()).current;
  const [photo, setPhoto] = useState<File | null>(null);
  const [inputKey, setInputKey] = useState(0);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [sent, setSent] = useState(false);
  const save = useAction(saveMyJobNote);
  const busy = uploading || save.busy;
  const send = async () => {
    setSent(false);
    setPhotoError(null);
    if (photo) {
      setUploading(true);
      const up = await uploader.upload(photo, {
        name: photo.name || 'bench.jpg',
        purpose: 'image',
        target: { ownerType: 'job', ownerId: job.code, role: 'bench' },
      });
      setUploading(false);
      if (!up.ok) return setPhotoError(up.message);
      setPhoto(null);
      setInputKey((k) => k + 1);
      queries.invalidate(ATTACHMENT_READS);
    }
    const benchNote = note.trim();
    if (benchNote) {
      const answer = await save.run({ jobId: job.code, version: job.version, benchNote });
      if (!answer.ok) return;
      onNote('');
    }
    setSent(true);
  };
  return (
    <section aria-label="Send the update" className="space-y-3 rounded-xl border border-line bg-surface p-4">
      <label className="block">
        <span className="mb-1 block text-[15px] font-semibold text-ink-2">Anything to tell the desk?</span>
        <textarea value={note} onChange={(e) => onNote(e.target.value)} maxLength={500} placeholder="Type here" className={phoneTextareaCls} />
      </label>
      <PhotoField
        key={inputKey}
        error={photoError}
        chosen={photo?.name ?? null}
        disabled={busy || connection.blocksActions()}
        onPick={(file) => {
          setPhoto(file);
          setPhotoError(null);
          setSent(false);
        }}
      />
      <ActionError refusal={save.refusal} maybeNotSaved={save.maybeNotSaved} onRetry={() => void save.retry()} busy={save.busy} size="karigar" />
      <ActionButton variant="primary" size="lg" block busy={busy} disabled={!photo && !note.trim()} stateSize="karigar" onClick={() => void send()}>
        Send the update
      </ActionButton>
      {sent && (
        <Notice tone="live" size="karigar">
          {UPDATE_SENT}
        </Notice>
      )}
    </section>
  );
}
/** "Add a photo (optional)": the phone's back camera, images only; an upload refusal shows under it. */
export function PhotoField({
  error,
  chosen,
  disabled,
  onPick,
}: {
  error: string | null;
  chosen: string | null;
  disabled?: boolean;
  onPick: (file: File | null) => void;
}) {
  return (
    <Field label="Add a photo (optional)" error={error ?? undefined} hint={chosen ?? undefined} size="karigar">
      <span className="flex min-h-14 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-line-2 bg-paper px-3 text-[15px] font-semibold text-ink-2">
        <Camera size={20} aria-hidden /> Take a photo of the bench
        <input
          type="file"
          accept="image/*"
          capture="environment"
          disabled={disabled}
          onChange={(e) => onPick(e.target.files?.[0] ?? null)}
          className="sr-only min-h-14"
        />
      </span>
    </Field>
  );
}
