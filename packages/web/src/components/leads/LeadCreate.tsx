import { ArrowLeft, Check, ImagePlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { createUploader } from '../../api/file-upload';
import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, SectionLabel, Textarea } from '../ui';
import { ItemsEditor, blankRow } from './ItemsEditor';
import { LeadPhotos } from './LeadDrawer';
import { leadFormInput, leadRefusal, nameAfterMatch, phoneReadyForMatch } from './lead-rows';
import type { LeadForm, LeadRefusalPlace } from './lead-rows';
/** The new lead shows in the inbox and on the rail badge, which are read again once it is stored (EP-28-S2). */
export const createLead = defineAction({ op: 'createLead', affects: () => [{ op: 'listLeads' }, { op: 'readRailBadges' }] });
/** Screen 17, right side. Staff and the owner add a walk-in or phone-call lead (EP-28-S2 to S5). */
export function LeadCreate() {
  const { can } = useSession();
  if (!can('createLead')) {
    return (
      <div>
        <PageHeader title="Add a lead by hand" />
        <Card>
          <p className="text-[15px] text-ink-2">Your role cannot add leads.</p>
        </Card>
      </div>
    );
  }
  return <CreateLeadForm />;
}
const emptyForm = (): LeadForm => ({ customerName: '', phone: '', rows: [blankRow()], note: '', neededBy: '' });
/** The picked photo: uploading, uploaded (with its file id) or refused by EP-09 with the server's sentence. */
export type PhotoState = { status: 'none' } | { status: 'uploading' } | { status: 'uploaded'; fileId: string } | { status: 'refused'; message: string };
function CreateLeadForm() {
  const { go } = useNavigation();
  const [form, setForm] = useState<LeadForm>(emptyForm);
  // The phone the known-customer read is for: set on leaving the phone box with 10 or more digits.
  const [matchPhone, setMatchPhone] = useState('');
  const [photo, setPhoto] = useState<PhotoState>({ status: 'none' });
  const [rowKeys, setRowKeys] = useState<string[]>([]);
  // One key across "Try again" after a lost answer, so the lead is stored once (EP-28-S2 AC5).
  const create = useAction(createLead);
  const uploader = useRef(createUploader()).current;
  const settings = useQuery(defineQuery({ op: 'readSettings', input: {} }));
  const change = (patch: Partial<LeadForm>) => setForm((f) => ({ ...f, ...patch }));
  const done = (answer: { ok: boolean }) => {
    if (answer.ok) go('leads');
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { input, rowKeys: keys } = leadFormInput(form, photo.status === 'uploaded' ? [photo.fileId] : []);
    setRowKeys(keys);
    done(await create.run(input));
  };
  const pick = async (file: File) => {
    setPhoto({ status: 'uploading' });
    const answer = await uploader.upload(file, { name: file.name || 'photo', purpose: 'image' });
    setPhoto(answer.ok ? { status: 'uploaded', fileId: answer.data.id } : { status: 'refused', message: answer.message });
  };
  return (
    <LeadCreateView
      form={form}
      onChange={change}
      matchPhone={phoneReadyForMatch(form.phone) && matchPhone === form.phone.trim() ? matchPhone : ''}
      onPhoneBlur={() => setMatchPhone(phoneReadyForMatch(form.phone) ? form.phone.trim() : '')}
      onMatch={(customer) => setForm((f) => ({ ...f, customerName: nameAfterMatch(f.customerName, customer) }))}
      hours={settings.data?.settings.leadSlaHours ?? null}
      photo={photo}
      onPick={(file) => void pick(file)}
      onRemovePhoto={() => setPhoto({ status: 'none' })}
      place={leadRefusal(create.refusal, rowKeys)}
      busy={create.busy}
      maybeNotSaved={create.maybeNotSaved}
      onRetry={() => void create.retry().then(done)}
      onSubmit={(e) => void submit(e)}
      onCancel={() => go('leads')}
    />
  );
}
/** "known customer" beside the name when the phone matches an active customer (EP-28-S5). Read only; the server links on save. */
export function KnownCustomer({ phone, onMatch }: { phone: string; onMatch: (customer: { id: string; name: string }) => void }) {
  const found = useQuery(defineQuery({ op: 'findCustomerByPhone', input: { phone }, enabled: phone !== '' }));
  const customer = phone !== '' ? (found.data?.customer ?? null) : null;
  // biome-ignore lint/correctness/useExhaustiveDependencies: fill the name once per matched customer
  useEffect(() => {
    if (customer) onMatch(customer);
  }, [customer?.id]);
  if (!customer) return null;
  return (
    <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-live">
      <Check size={14} aria-hidden /> known customer · {customer.name}
    </p>
  );
}
export interface LeadCreateViewProps {
  form: LeadForm;
  onChange: (patch: Partial<LeadForm>) => void;
  matchPhone: string;
  onPhoneBlur: () => void;
  onMatch: (customer: { id: string; name: string }) => void;
  /** The shop's lead timer from readSettings; null while it is read. */
  hours: number | null;
  photo: PhotoState;
  onPick: (file: File) => void;
  onRemovePhoto: () => void;
  place: LeadRefusalPlace;
  busy: boolean;
  maybeNotSaved: boolean;
  onRetry: () => void;
  onSubmit: (e: FormEvent) => void;
  onCancel: () => void;
}
/** The form as drawn: what was typed is always kept, a refusal shows on its field or beside the button. */
export function LeadCreateView(p: LeadCreateViewProps) {
  const { form, onChange, place } = p;
  return (
    <form onSubmit={p.onSubmit}>
      <Button variant="quiet" icon={<ArrowLeft size={16} />} onClick={p.onCancel} className="mb-2 -ml-3">
        All leads
      </Button>
      <PageHeader title="Add a lead by hand" subtitle="A walk-in or a phone call. Nothing to read, so nothing to check." />
      <Card className="max-w-3xl space-y-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Field label="Who is it?">
              <Input value={form.customerName} onChange={(e) => onChange({ customerName: e.target.value })} placeholder="Mrs Nair" autoComplete="off" />
            </Field>
            <KnownCustomer phone={p.matchPhone} onMatch={p.onMatch} />
          </div>
          <Field label="Phone">
            <Input
              value={form.phone}
              onChange={(e) => onChange({ phone: e.target.value })}
              onBlur={p.onPhoneBlur}
              inputMode="tel"
              placeholder="+91 94440 22189"
              autoComplete="off"
            />
          </Field>
        </div>
        <div>
          <SectionLabel className="mb-2">What do they want?</SectionLabel>
          <ItemsEditor rows={form.rows} onChange={(rows) => onChange({ rows })} errors={place.rows} />
        </div>
        <PhotoPicker photo={p.photo} refused={place.photo} onPick={p.onPick} onRemove={p.onRemovePhoto} />
        <Field label="Anything else they said">
          <Textarea value={form.note} onChange={(e) => onChange({ note: e.target.value })} placeholder="A little lighter. Likes green meena." />
        </Field>
        <Field label="Needed by (if they said)" className="max-w-xs" hint="Leave empty when no date was given." error={place.neededBy}>
          <Input type="date" value={form.neededBy} onChange={(e) => onChange({ neededBy: e.target.value })} />
        </Field>
        <div className="rounded-lg border border-gold/40 bg-gold-soft p-4">
          <p className="text-[15px] font-semibold text-ink">This becomes a lead straight away</p>
          <p className="mt-0.5 text-sm text-ink-2">
            {p.hours === null ? 'It joins the same list and starts the same clock.' : `It joins the same list and starts the same ${p.hours}-hour clock.`}
          </p>
        </div>
        <ActionError refusal={place.notice ? { message: place.notice } : null} maybeNotSaved={p.maybeNotSaved} onRetry={p.onRetry} busy={p.busy} />
        <div className="flex flex-wrap gap-2">
          <ActionButton type="submit" variant="primary" busy={p.busy} disabled={p.photo.status === 'uploading'}>
            Create the lead
          </ActionButton>
          <Button variant="secondary" onClick={p.onCancel}>
            Cancel
          </Button>
        </div>
      </Card>
      <p className="mt-4 max-w-3xl text-sm text-ink-3">
        After either screen, the lead is worked the same way, and converting it is the next step: sell from stock, or send an order copy to a karigar.
      </p>
    </form>
  );
}
/** "Attach a photo (optional)": one image through EP-09, its thumbnail, or EP-09's refusal sentence (EP-28-S4). */
function PhotoPicker({ photo, refused, onPick, onRemove }: { photo: PhotoState; refused?: string; onPick: (file: File) => void; onRemove: () => void }) {
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) onPick(file);
  };
  const sentence = photo.status === 'refused' ? photo.message : refused;
  return (
    <div>
      <SectionLabel className="mb-2">Attach a photo (optional)</SectionLabel>
      {photo.status === 'uploaded' ? (
        <div className="flex flex-wrap items-end gap-3">
          <LeadPhotos fileIds={[photo.fileId]} />
          <Button variant="ghost" icon={<X size={16} />} onClick={onRemove}>
            Remove the picture
          </Button>
        </div>
      ) : (
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line-2 bg-surface px-4 text-sm font-semibold text-ink hover:bg-paper">
          <ImagePlus size={16} aria-hidden />
          {photo.status === 'uploading' ? 'Uploading the picture…' : 'Add a picture'}
          <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={picked} disabled={photo.status === 'uploading'} />
        </label>
      )}
      {sentence && (
        <div className="mt-2">
          <Notice tone="stop">{sentence}</Notice>
        </div>
      )}
    </div>
  );
}
