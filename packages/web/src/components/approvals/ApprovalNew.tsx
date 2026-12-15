import { APPROVAL_MESSAGES } from '@goldsmith/shared';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { defineQuery } from '../../query/query-client';
import { useQueryClient } from '../../query/QueryProvider';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { ActionButton, ActionError, Button, Field, Input, Notice, PageHeader, Textarea } from '../ui';
import { cannotJoinLine, checkTag, customerSearchQuery, normalizeTag, saleLeadQuery, splitRows, usePieceReads } from '../stock/stock-out-queries';
import { pieceQuery, stockListInput } from '../stock/stock-queries';
import { createApprovalAction, memoStrip } from './approval-queries';
import { NumberedSection, TotalsStrip } from './MemoParts';
/**
 * Send jewellery on approval: 1 Customer (an existing one), 2 Due back, 3 Pieces, then the totals
 * strip. Opened from a lead (`leadId` route param) it starts with that lead's customer. A refusal
 * from the server shows beside the buttons and keeps what was typed. No gold limit, no amounts.
 */
export function ApprovalNew({ initialLeadId }: { initialLeadId?: string }) {
  const { route, go } = useNavigation();
  const client = useQueryClient();
  const leadId = initialLeadId ?? route.params?.leadId ?? '';
  const [search, setSearch] = useState('');
  const [customerPick, setCustomerPick] = useState<{ id: string; name: string } | null>(null);
  const [dueDate, setDueDate] = useState('');
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<string[]>([]);
  const [scan, setScan] = useState('');
  const [scanLine, setScanLine] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [pickSearch, setPickSearch] = useState('');
  const action = useAction(createApprovalAction);
  const lead = useQuery(saleLeadQuery(leadId));
  const found = useQuery(customerSearchQuery(search));
  const stock = useQuery(defineQuery({ op: 'listPieces', input: stockListInput('can_sell', pickSearch) }));
  const leadCustomer = lead.data?.lead.customerId ? { id: lead.data.lead.customerId, name: lead.data.lead.customerName ?? lead.data.lead.customerId } : null;
  const customer = customerPick ?? leadCustomer;
  const reads = usePieceReads(tags);
  const { listed, loading, gone, problems } = splitRows(tags, reads);
  const strip = memoStrip(listed);
  const missing = customer === null ? APPROVAL_MESSAGES.pickCustomer : dueDate === '' ? APPROVAL_MESSAGES.dueDate : listed.length === 0 ? APPROVAL_MESSAGES.noPieces : null;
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
  const save = async (then: 'approval-memo' | 'approval-print') => {
    if (!customer) return;
    const result = await action.run({
      customerId: customer.id,
      dueDate,
      tagNos: listed.map((p) => p.tagNo),
      ...(leadId ? { leadId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    if (result.ok) go(then, { approvalId: result.data.id });
  };
  const candidates = (stock.data?.items ?? []).filter((p) => !tags.includes(p.tagNo));
  return (
    <div>
      <PageHeader
        title="Send jewellery on approval"
        subtitle="The customer takes the pieces to look at. Each one comes back or is sold. A memo keeps track of both."
      />
      <div className="space-y-5">
        {leadId && (
          <p className="text-sm text-ink-3">
            For lead <span className="font-mono">{leadId}</span>
            {lead.data ? ` · ${lead.data.lead.title}` : ''}
          </p>
        )}
        <NumberedSection n={1} title="Customer" hint="Pick a customer who is already in the book.">
          <Field label="Find the customer" hint="Type a name or phone number.">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" />
          </Field>
          {customer && (
            <p className="mt-3 text-sm text-ink-2">
              Going to <span className="font-semibold text-ink">{customer.name}</span> · <span className="font-mono">{customer.id}</span>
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
                      setCustomerPick({ id: c.id, name: c.name });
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
        </NumberedSection>
        <NumberedSection n={2} title="Due back">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Due date" hint="Any date you agree with the customer">
              <Input type="date" required value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
            <Field label="Note (optional)" hint="Anything staff should remember about this memo.">
              <Textarea value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
        </NumberedSection>
        <NumberedSection n={3} title="Pieces" hint="Scan or type a tag, or pick from stock. There is no gold limit.">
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
            tags.length === 0 && <p className="text-[15px] text-ink-2">Nothing yet. Scan a tag or pick from stock below.</p>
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
          <div className="mt-5 border-t border-line pt-4">
            <Field label="Pick from stock" hint="Only pieces you can sell are listed.">
              <Input value={pickSearch} onChange={(e) => setPickSearch(e.target.value)} placeholder="Tag, HUID or name" />
            </Field>
            {candidates.length > 0 && (
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {candidates.map((p) => (
                  <li key={p.tagNo} className="flex items-center justify-between gap-3 rounded-lg border border-line px-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-[15px] font-semibold text-ink">{p.name}</p>
                      <p className="text-sm text-ink-3">
                        <span className="font-mono">{p.tagNo}</span> · {p.purity ?? 'purity not recorded'} · <span className="font-mono">{p.grossG} g</span>
                      </p>
                    </div>
                    <Button size="sm" aria-label={`Add ${p.tagNo}`} onClick={() => addTag(p.tagNo)}>
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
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
          <ActionButton variant="primary" size="lg" busy={action.busy} disabled={missing !== null} onClick={() => void save('approval-memo')}>
            Save memo
          </ActionButton>
          <ActionButton variant="secondary" size="lg" busy={action.busy} disabled={missing !== null} onClick={() => void save('approval-print')}>
            Save and print
          </ActionButton>
        </div>
      </div>
    </div>
  );
}
