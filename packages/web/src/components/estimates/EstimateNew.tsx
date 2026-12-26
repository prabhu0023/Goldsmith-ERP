import { TEAM_MESSAGES } from '@goldsmith/shared';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useQueryClient } from '../../query/QueryProvider';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { memoStrip } from '../approvals/approval-queries';
import { NumberedSection, TotalsStrip } from '../approvals/MemoParts';
import { setQuery, setsQuery } from '../sets/set-queries';
import { cannotJoinLine, checkTag, customerSearchQuery, normalizeTag, splitRows, usePieceReads } from '../stock/stock-out-queries';
import { pieceQuery } from '../stock/stock-queries';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, Select, Textarea } from '../ui';
import { createEstimateAction, missingForEstimate } from './estimate-queries';
/**
 * Make an estimate: 1 Customer (an existing one), 2 Pieces (tags typed or scanned, or a whole set),
 * then the totals strip. The figures are worked out by the server when the estimate is saved. A
 * refusal from the server, including the sentence about a missing stone rate, shows beside the
 * button and keeps what was typed. Only the sales team and the owner see the form.
 */
export function EstimateNew() {
  const { inTeam } = useSession();
  if (!inTeam('sales')) {
    return (
      <div>
        <PageHeader title="Make an estimate" />
        <Card>
          <p className="text-[15px] text-ink-2">{TEAM_MESSAGES.estimateSales}</p>
        </Card>
      </div>
    );
  }
  return <EstimateForm />;
}
function EstimateForm() {
  const { go } = useNavigation();
  const client = useQueryClient();
  const [search, setSearch] = useState('');
  const [customer, setCustomer] = useState<{ id: string; name: string } | null>(null);
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [scan, setScan] = useState('');
  const [scanLine, setScanLine] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [setPick, setSetPick] = useState('');
  const [setLine, setSetLine] = useState<string | null>(null);
  const action = useAction(createEstimateAction);
  const found = useQuery(customerSearchQuery(search));
  const sets = useQuery(setsQuery('open'));
  const reads = usePieceReads(tags);
  const { listed, loading, gone, problems } = splitRows(tags, reads);
  const strip = memoStrip(listed);
  const missing = missingForEstimate(customer !== null, listed.length);
  const addTag = (tagNo: string) => setTags((now) => (now.includes(tagNo) ? now : [...now, tagNo]));
  const drop = (tagNo: string) => setTags((now) => now.filter((t) => t !== tagNo));
  const add = async () => {
    const typed = normalizeTag(scan);
    if (!typed || checking) return;
    setScanLine(null);
    if (listed.some((p) => p.tagNo === typed)) return setScan('');
    setChecking(true);
    const def = pieceQuery(typed);
    await client.refetch(def);
    const verdict = checkTag(client.getSnapshot(def));
    setChecking(false);
    if (!verdict.ok) return setScanLine(verdict.line);
    setScan('');
    addTag(verdict.tagNo);
  };
  /** Adds the set's pieces that are in stock; says how many were left out. */
  const addSet = async () => {
    if (setPick === '' || checking) return;
    setSetLine(null);
    setChecking(true);
    const def = setQuery(setPick);
    await client.refetch(def);
    const read = client.getSnapshot(def);
    setChecking(false);
    if (!read.data) return setSetLine(read.error?.message ?? `Could not read ${setPick}. Try again.`);
    const members = read.data.set.members;
    for (const m of members) if (m.status === 'in_stock') addTag(m.tagNo);
    const left = members.filter((m) => m.status !== 'in_stock').length;
    setSetLine(left > 0 ? `${left} ${left === 1 ? 'piece of' : 'pieces of'} ${setPick} ${left === 1 ? 'is' : 'are'} not in stock and ${left === 1 ? 'was' : 'were'} left out.` : null);
    setSetPick('');
  };
  const save = async () => {
    if (!customer) return;
    const result = await action.run({
      customerId: customer.id,
      tagNos: listed.map((p) => p.tagNo),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    if (result.ok) go('estimate-view', { estimateId: result.data.id });
  };
  return (
    <div>
      <PageHeader title="Make an estimate" subtitle="Pick the customer and the pieces. The touch, fine gold and stone amounts are worked out when you save." />
      <div className="space-y-5">
        <NumberedSection n={1} title="Customer" hint="Pick a customer who is already in the book.">
          <Field label="Find the customer" hint="Type a name or phone number.">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" />
          </Field>
          {customer && (
            <p className="mt-3 text-sm text-ink-2">
              For <span className="font-semibold text-ink">{customer.name}</span> · <span className="font-mono">{customer.id}</span>
            </p>
          )}
          {search.trim() !== '' && (found.data?.items.length ?? 0) > 0 && (
            <ul className="mt-2 space-y-1">
              {found.data?.items.map((c) => (
                <li key={c.id}>
                  <Button
                    variant="quiet"
                    size="sm"
                    className="-ml-3"
                    onClick={() => {
                      setCustomer({ id: c.id, name: c.name });
                      setSearch('');
                    }}
                  >
                    {c.name} · {c.phone}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {search.trim() !== '' && found.data && found.data.items.length === 0 && <p className="mt-2 text-sm text-ink-3">No customer by that name or phone.</p>}
          <Field label="Note (optional)" hint="Anything staff should remember about this estimate." className="mt-4">
            <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
          </Field>
        </NumberedSection>
        <NumberedSection n={2} title="Pieces" hint="Scan or type a tag, or add every piece of a set that is in stock.">
          {(gone.length > 0 || problems.length > 0) && (
            <ul className="mb-3 space-y-2">
              {[...gone.map((p) => ({ tagNo: p.tagNo, line: cannotJoinLine(p, false) })), ...problems].map((n) => (
                <li key={n.tagNo} className="flex items-start justify-between gap-3">
                  <Notice tone="wait">{n.line}</Notice>
                  <Button variant="ghost" size="sm" icon={<X size={16} />} aria-label={`Dismiss ${n.tagNo}`} onClick={() => drop(n.tagNo)} />
                </li>
              ))}
            </ul>
          )}
          {listed.length > 0 ? (
            <ul className="divide-y divide-line">
              {listed.map((p) => (
                <li key={p.tagNo} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 py-3">
                  <div>
                    <p className="text-[15px] font-semibold text-ink">{p.name}</p>
                    <p className="text-sm text-ink-3">
                      <span className="font-mono">{p.tagNo}</span> · {p.purity ?? 'purity not recorded'}
                    </p>
                  </div>
                  <p className="font-mono text-sm tabular text-ink">{p.grossG} g</p>
                  <Button variant="ghost" size="sm" icon={<X size={16} />} aria-label={`Remove ${p.tagNo}`} onClick={() => drop(p.tagNo)} />
                </li>
              ))}
            </ul>
          ) : loading.length > 0 ? (
            <p className="text-[15px] text-ink-2">Reading {loading.join(', ')}…</p>
          ) : (
            tags.length === 0 && <p className="text-[15px] text-ink-2">Nothing yet. Scan a tag or add a set below.</p>
          )}
          <div className="mt-4 flex flex-wrap items-end gap-3">
            <Field label="Scan or type a tag" className="min-w-[14rem] flex-1">
              <Input
                value={scan}
                onChange={(e) => setScan(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void add();
                  }
                }}
                placeholder="TAG-8841"
                className="font-mono"
              />
            </Field>
            <Button icon={<Plus size={16} />} disabled={checking} onClick={() => void add()}>
              Add it
            </Button>
          </div>
          {scanLine && (
            <div className="mt-3">
              <Notice tone="stop">{scanLine}</Notice>
            </div>
          )}
          <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-4">
            <Field label="Add a set" hint="Every piece of the set that is in stock joins the list." className="min-w-[14rem] flex-1">
              <Select value={setPick} onChange={(e) => setSetPick(e.target.value)}>
                <option value="">Pick a set</option>
                {(sets.data?.items ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.id}
                  </option>
                ))}
              </Select>
            </Field>
            <Button icon={<Plus size={16} />} disabled={setPick === '' || checking} onClick={() => void addSet()}>
              Add the set
            </Button>
          </div>
          {setLine && (
            <div className="mt-3">
              <Notice tone="wait">{setLine}</Notice>
            </div>
          )}
        </NumberedSection>
        <TotalsStrip
          items={[
            { label: 'Pieces', value: String(listed.length) },
            { label: 'Gross', value: `${strip?.grossG ?? '0.0000'} g` },
            { label: 'Stone', value: `${strip?.stoneG ?? '0.0000'} g` },
            { label: 'Net', value: `${strip?.netG ?? '0.0000'} g` },
          ]}
        />
        <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} />
        {missing && <p className="text-sm text-ink-3">{missing}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <ActionButton variant="primary" size="lg" busy={action.busy} disabled={missing !== null} onClick={() => void save()}>
            Save estimate
          </ActionButton>
        </div>
      </div>
    </div>
  );
}
