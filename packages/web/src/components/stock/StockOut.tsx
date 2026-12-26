import { fmtAuditTime, journeyDateLabel, LEAD_ROUTE_MESSAGES, TEAM_MESSAGES } from '@goldsmith/shared';
import { Lock, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { useQueryClient } from '../../query/QueryProvider';
import { useAction } from '../../query/use-action';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, Field, Input, Notice, PageHeader, QueryBoundary, SectionLabel, Select } from '../ui';
import { ValueSlot } from '../ui/ValueSlot';
import { approvalQuery } from '../approvals/approval-queries';
import { approvedEstimatesQuery, estimateQuery } from '../estimates/estimate-queries';
import {
  cannotJoinLine,
  checkTag,
  customerSearchQuery,
  doneLine,
  footerLine,
  normalizeTag,
  pieceWord,
  recentStockOutsQuery,
  saleLeadQuery,
  type SellerOption,
  saleInput,
  sellerLabel,
  sellersQuery,
  soldElsewhereLine,
  splitRows,
  stockOutAction,
  stockOutQuery,
  sumPureGold,
  tagsParam,
  usePieceReads,
  type StockOutCard,
  type StockOutRecord,
} from './stock-out-queries';
import { pieceQuery, type PieceFacts } from './stock-queries';
/**
 * Screen 06 (EP-26-S4 to S7, S11, S13): which pieces left the showcase, who sold them, and the
 * reference from the billing book. No prices. The list is a draft held here: nothing is stored or
 * reserved until "Take them out of stock", and the server checks every piece again then. Each tag
 * on the list is read from the server, so a "Piece billed" event for it refetches the row and a
 * piece sold at another counter leaves the list with a line saying who sold it. Opened from a lead
 * (`leadId` and `tags` route params, EP-30) it lists the lead's linked pieces, names the lead and
 * its customer, and sends both with the sale; a sale for a lead needs a customer. Opened from a
 * memo (`approvalId` and `tags`) it lists the memo's pieces that are out, takes the customer from
 * the memo (no picker) and sends only the memo code. "From an approved estimate" lists the approved
 * estimates; choosing one fills the list with its pieces and locks it, shows the estimate and approval
 * IDs, takes the customer from the estimate and sends only the estimate code.
 */
export function StockOut(props: { initialTags?: readonly string[]; initialLeadId?: string; initialApprovalId?: string; initialEstimateId?: string }) {
  const { inTeam } = useSession();
  // The server refuses a sale from anyone outside the finance team; the screen says so before they fill it in.
  if (!inTeam('finance')) {
    return (
      <div>
        <PageHeader title="A piece is leaving · stock-out" />
        <Card>
          <p className="text-[15px] text-ink-2">{TEAM_MESSAGES.stockOutFinance}</p>
        </Card>
      </div>
    );
  }
  return <StockOutForm {...props} />;
}
function StockOutForm({
  initialTags,
  initialLeadId,
  initialApprovalId,
  initialEstimateId,
}: {
  initialTags?: readonly string[];
  initialLeadId?: string;
  initialApprovalId?: string;
  initialEstimateId?: string;
}) {
  const { route, go } = useNavigation();
  const { user, serverNow } = useSession();
  const client = useQueryClient();
  const leadId = initialLeadId ?? route.params?.leadId ?? '';
  const approvalId = initialApprovalId ?? route.params?.approvalId ?? '';
  const [tags, setTags] = useState<string[]>(() => [
    ...(initialTags ?? (leadId || approvalId ? tagsParam(route.params?.tags) : route.params?.pieceId ? [normalizeTag(route.params.pieceId)] : [])),
  ]);
  const [customerPick, setCustomerPick] = useState<{ id: string; name: string } | null>(null);
  const [scan, setScan] = useState('');
  const [scanLine, setScanLine] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [sellerPick, setSellerPick] = useState<string | null>(null);
  const [reference, setReference] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [doneId, setDoneId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [estimateId, setEstimateId] = useState(initialEstimateId ?? '');
  const sellers = useQuery(sellersQuery);
  const recent = useQuery(recentStockOutsQuery);
  const done = useQuery(stockOutQuery(doneId));
  const action = useAction(stockOutAction);
  const saleLead = useQuery(saleLeadQuery(leadId));
  const leadCustomer = saleLead.data?.lead.customerId ? { id: saleLead.data.lead.customerId, name: saleLead.data.lead.customerName ?? saleLead.data.lead.customerId } : null;
  const memo = useQuery(approvalQuery(approvalId));
  const memoCustomer = memo.data?.approval.customer ? { id: memo.data.approval.customer.id, name: memo.data.approval.customer.name } : null;
  const approved = useQuery(approvedEstimatesQuery);
  const estimateRead = useQuery(estimateQuery(estimateId));
  const estimate = estimateRead.data?.estimate ?? null;
  // An estimate sale is the estimate's pieces and its customer: the list is locked to them.
  const estimateTags = estimate ? estimate.lines.map((l) => l.tagNo) : null;
  const locked = estimateId !== '';
  const shownTags = locked ? (estimateTags ?? []) : tags;
  const estimateCustomer = estimate ? { id: estimate.customer.id, name: estimate.customer.name } : null;
  const customer = locked ? estimateCustomer : approvalId ? memoCustomer : (customerPick ?? leadCustomer);
  const needsCustomer = (leadId !== '' || approvalId !== '') && customer === null;
  const reads = usePieceReads(shownTags);
  const { listed, loading, gone, problems } = splitRows(shownTags, reads, approvalId !== '');
  // The sale must list exactly the estimate's pieces, so it waits for the estimate and for every piece to be in stock.
  const estimateBlocked = locked && (estimateTags === null || listed.length !== estimateTags.length);
  const options: Pick<SellerOption, 'userId' | 'name'>[] = sellers.data?.items.length ? sellers.data.items : [{ userId: user.userId, name: user.name }];
  const sellerId = sellerPick ?? user.userId;
  const sellerName = options.find((o) => o.userId === sellerId)?.name ?? null;
  const total = sumPureGold(listed.map((p) => p.pureGoldG));
  const add = async () => {
    const typed = normalizeTag(scan);
    if (!typed || checking) return;
    setScanLine(null);
    // A repeat of a piece already listed clears the field with no error; a tag that has since been sold is checked again.
    if (listed.some((p) => p.tagNo === typed)) return setScan('');
    setChecking(true);
    const def = pieceQuery(typed);
    await client.refetch(def);
    const verdict = checkTag(client.getSnapshot(def), approvalId !== '');
    setChecking(false);
    if (!verdict.ok) return setScanLine(verdict.line);
    setScan('');
    setTags((now) => (now.includes(verdict.tagNo) ? now : [...now, verdict.tagNo]));
  };
  const drop = (tagNo: string) => setTags((now) => now.filter((t) => t !== tagNo));
  const submit = async () => {
    const result = await action.run(
      saleInput({ tagNos: listed.map((p) => p.tagNo), sellerId, reference, invoiceNo, leadId, approvalId, customerId: customer?.id ?? null, estimateId }),
    );
    if (result.ok) {
      setDoneId(result.data.id);
      setTags([]);
      setEstimateId('');
      setReference('');
      setInvoiceNo('');
      setScanLine(null);
      return;
    }
    // A refusal keeps what was typed; every row is read again so a piece someone else took drops out (EP-26-S3 AC3).
    if (result.code === 'rule_refused' || result.code === 'not_found' || result.code === 'conflict') {
      await Promise.all(shownTags.map((t) => client.refetch(pieceQuery(t))));
      if (locked) await Promise.all([client.refetch(estimateQuery(estimateId)), client.refetch(approvedEstimatesQuery)]);
    }
  };
  return (
    <div>
      <PageHeader
        title="A piece is leaving · stock-out"
        subtitle="Record which pieces went out, who sold them, and the reference from your billing book. No prices here. That is kept elsewhere."
      />
      {done.data && (
        <div className="mb-5">
          <Notice tone="live">
            {doneLine(done.data.stockOut)}
          </Notice>
          {leadId && (
            <Button variant="quiet" className="-ml-3 mt-2" onClick={() => go('lead-convert', { leadId })}>
              Back to lead {leadId}
            </Button>
          )}
          {approvalId && (
            <Button variant="quiet" className="-ml-3 mt-2" onClick={() => go('approval-memo', { approvalId })}>
              Back to memo {approvalId}
            </Button>
          )}
          {done.data?.stockOut.estimateId && (
            <>
              <p className="mt-2 text-sm text-ink-2">
                Estimate <span className="font-mono">{done.data.stockOut.estimateId}</span> is sold on <span className="font-mono">{done.data.stockOut.id}</span>.
              </p>
              <Button variant="quiet" className="-ml-3 mt-1" onClick={() => go('estimate-view', { estimateId: done.data?.stockOut.estimateId ?? '' })}>
                Open estimate {done.data.stockOut.estimateId}
              </Button>
            </>
          )}
        </div>
      )}
      {!leadId && !approvalId && (
        <div className="mb-5">
          <Card>
            <SectionLabel className="mb-2">From an approved estimate</SectionLabel>
            <Field label="Approved estimate" hint="Pick one to sell its pieces to its customer. Leave it empty to sell pieces by tag.">
              <Select value={estimateId} onChange={(e) => setEstimateId(e.target.value)}>
                <option value="">No estimate · pick pieces by tag</option>
                {(approved.data?.items ?? []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.id} · {e.customer.name} · {pieceWord(e.pieceCount)}
                  </option>
                ))}
              </Select>
            </Field>
            {locked && (
              <QueryBoundary label="estimate" query={estimateRead}>
                {estimate && (
                  <p className="mt-3 text-[15px] text-ink-2">
                    Estimate ID <span className="font-mono font-semibold text-ink">{estimate.id}</span> · Approval ID{' '}
                    <span className="font-mono font-semibold text-ink">{estimate.approval?.code ?? '–'}</span> · {estimate.customer.name}
                  </p>
                )}
              </QueryBoundary>
            )}
          </Card>
        </div>
      )}
      {approvalId && (
        <div className="mb-5">
          <Card>
            <SectionLabel className="mb-2">From memo {approvalId}</SectionLabel>
            <QueryBoundary label="memo" query={memo}>
              {memo.data && (
                <p className="text-[15px] text-ink-2">
                  <span className="font-mono">{approvalId}</span> · {memo.data.approval.customer.name} · due {journeyDateLabel(memo.data.approval.dueDate)}
                </p>
              )}
            </QueryBoundary>
          </Card>
        </div>
      )}
      {leadId && (
        <div className="mb-5">
          <Card>
            <SectionLabel className="mb-2">For a lead</SectionLabel>
            <QueryBoundary label="lead" query={saleLead}>
              {saleLead.data && (
                <p className="text-[15px] text-ink-2">
                  <span className="font-mono">{leadId}</span> · {saleLead.data.lead.title}
                  {saleLead.data.lead.customerName ? ` · ${saleLead.data.lead.customerName}` : ''}
                </p>
              )}
            </QueryBoundary>
          </Card>
        </div>
      )}
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <Card>
            <SectionLabel className="mb-3">What is leaving the showcase</SectionLabel>
            {(gone.length > 0 || problems.length > 0) && (
              <ul className="mb-3 space-y-2">
                {[
                  ...gone.map((p) => ({ tagNo: p.tagNo, line: p.status === 'billed' ? soldElsewhereLine(p, serverNow()) : cannotJoinLine(p, approvalId !== '') })),
                  ...problems,
                ].map((n) => (
                  <li key={n.tagNo} className="flex items-start justify-between gap-3">
                    <Notice tone="wait">{n.line}</Notice>
                    {!locked && <Button variant="ghost" size="sm" icon={<X size={16} />} aria-label={`Dismiss ${n.tagNo}`} onClick={() => drop(n.tagNo)} />}
                  </li>
                ))}
              </ul>
            )}
            {listed.length > 0 ? (
              <ul className="divide-y divide-line">
                {listed.map((p) => (
                  <PieceRow key={p.tagNo} piece={p} onRemove={locked ? undefined : () => drop(p.tagNo)} />
                ))}
              </ul>
            ) : loading.length > 0 ? (
              <p className="text-[15px] text-ink-2">Reading {loading.join(', ')}…</p>
            ) : (
              shownTags.length === 0 && !locked && <p className="text-[15px] text-ink-2">Nothing yet. Scan a tag or type it below.</p>
            )}
            {locked && <p className="mt-4 text-sm text-ink-3">The pieces are the ones on the estimate. They cannot be changed here.</p>}
            {!locked && (
              <div className="mt-4 flex flex-wrap items-end gap-3">
                <Field label="Scan another tag" className="min-w-[14rem] flex-1">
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
            )}
            {scanLine && !locked && (
              <div className="mt-3">
                <Notice tone="stop">{scanLine}</Notice>
              </div>
            )}
            <div className="mt-5 flex flex-wrap items-baseline justify-between gap-3 border-t border-line pt-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-4">Leaving the floor</p>
                <p className="font-mono text-2xl font-semibold tabular text-ink">{total ?? '–'} g</p>
                <p className="text-sm text-ink-3">pure gold · {pieceWord(listed.length)}</p>
              </div>
              <ValueSlot value={null} label="Total value" />
            </div>
          </Card>
          <Card>
            <SectionLabel className="mb-3">The record</SectionLabel>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who sold it" hint="Goes to their count, for later gamification.">
                <Select value={sellerId} onChange={(e) => setSellerPick(e.target.value)}>
                  {options.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {sellerLabel(m.name)}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Reference number">
                <Input value={reference} onChange={(e) => setReference(e.target.value)} placeholder="REF-2026-1182" className="font-mono" />
              </Field>
              <Field label="Tax invoice number · from your billing book" hint="A reference only. This app does not hold the amount." className="sm:col-span-2">
                <Input value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} placeholder="INV-2026-0855" className="font-mono" />
              </Field>
            </div>
            {locked ? (
              estimateCustomer && (
                <p className="mt-4 text-sm text-ink-2">
                  Sold to <span className="font-semibold text-ink">{estimateCustomer.name}</span> · <span className="font-mono">{estimateCustomer.id}</span>, the customer on the estimate.
                </p>
              )
            ) : approvalId ? (
              memoCustomer && (
                <p className="mt-4 text-sm text-ink-2">
                  Sold to <span className="font-semibold text-ink">{memoCustomer.name}</span> · <span className="font-mono">{memoCustomer.id}</span>, the customer on the memo.
                </p>
              )
            ) : (
              <CustomerPicker customer={customer} required={leadId !== ''} ready={!leadId || saleLead.data !== undefined} onPick={setCustomerPick} />
            )}
            <div className="mt-5 flex gap-3 rounded-lg border border-line bg-paper p-3 text-sm text-ink-2">
              <Lock size={18} className="mt-0.5 shrink-0 text-ink-3" aria-hidden />
              <div>
                <p className="font-semibold text-ink">This locks the pieces for good</p>
                <p>Once out, their weights freeze. No edit, not even by the owner.</p>
              </div>
            </div>
            <div className="mt-4">
              <ActionError refusal={action.refusal} maybeNotSaved={action.maybeNotSaved} onRetry={() => void action.retry()} busy={action.busy} />
            </div>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-ink-2">{footerLine({ count: listed.length, pureGoldG: total ?? '0.0000', sellerName, invoiceNo })}</p>
              <ActionButton variant="primary" size="lg" busy={action.busy} disabled={listed.length === 0 || needsCustomer || estimateBlocked} onClick={() => void submit()}>
                Take them out of stock
              </ActionButton>
            </div>
          </Card>
        </div>
        <div className="space-y-5">
          <Card>
            <SectionLabel className="mb-3">Two ways a piece leaves stock</SectionLabel>
            <div className="space-y-4 text-sm text-ink-2">
              <div>
                <p className="text-[15px] font-semibold text-ink">Product out · here</p>
                <p>The piece is sold and physically leaves. Seller, reference and invoice number are recorded. Staff do this themselves. No owner needed.</p>
              </div>
              <div>
                <p className="text-[15px] font-semibold text-ink">Scrap · owner only</p>
                <p>The piece is melted, its gold back to the pool. Staff can request it from the piece; only the owner marks it scrap. Then the metal is free to issue to a karigar again.</p>
                <Button variant="quiet" size="sm" className="-ml-3 mt-1" onClick={() => go('stock')}>
                  Open showroom stock
                </Button>
              </div>
            </div>
          </Card>
          <RecentStockOuts items={recent.data?.items ?? []} openId={openId} onOpen={(id) => setOpenId(openId === id ? null : id)} />
        </div>
      </div>
    </div>
  );
}
/**
 * Who bought it: the lead's customer, or one found by name or phone (EP-30, G13). A sale for a lead
 * needs one; with none found the shop adds the customer first.
 */
export function CustomerPicker({
  customer,
  required,
  ready = true,
  onPick,
}: {
  customer: { id: string; name: string } | null;
  required: boolean;
  /** False while the lead is still read, so its customer is not reported missing too early. */
  ready?: boolean;
  onPick: (c: { id: string; name: string } | null) => void;
}) {
  const { go } = useNavigation();
  const [search, setSearch] = useState('');
  const found = useQuery(customerSearchQuery(search));
  const items = found.data?.items ?? [];
  return (
    <div className="mt-4 space-y-2">
      <Field label={required ? 'Customer' : 'Customer · if you know who bought it'}>
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name or phone" />
      </Field>
      {customer && (
        <p className="text-sm text-ink-2">
          Sold to <span className="font-semibold text-ink">{customer.name}</span> · <span className="font-mono">{customer.id}</span>
        </p>
      )}
      {search.trim() !== '' && items.length > 0 && (
        <ul className="space-y-1">
          {items.map((c) => (
            <li key={c.id}>
              <Button
                variant="quiet"
                size="sm"
                className="-ml-3"
                onClick={() => {
                  onPick({ id: c.id, name: c.name });
                  setSearch('');
                }}
              >
                {c.name} · {c.phone}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {search.trim() !== '' && found.data && items.length === 0 && <p className="text-sm text-ink-3">No customer by that name or phone.</p>}
      {required && ready && customer === null && (
        <div className="flex flex-wrap items-center gap-3">
          <Notice tone="wait">{LEAD_ROUTE_MESSAGES.needCustomer}</Notice>
          <Button variant="secondary" size="sm" onClick={() => go('customer-new')}>
            Add a customer
          </Button>
        </div>
      )}
    </div>
  );
}
/** One piece on the draft list: name, tag, purity, HUID and the pure gold (EP-26-S4 AC1). */
export function PieceRow({ piece, onRemove }: { piece: Pick<PieceFacts, 'tagNo' | 'name' | 'purity' | 'huid' | 'pureGoldG'>; onRemove?: () => void }) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <div className="min-w-[10rem] flex-1">
        <p className="text-[15px] font-semibold text-ink">{piece.name}</p>
        <p className="text-sm text-ink-3">
          <span className="font-mono">{piece.tagNo}</span> · {piece.purity ?? 'purity not recorded'} · <span className="font-mono">{piece.huid || 'no HUID'}</span>
        </p>
      </div>
      <div className="text-right">
        <p className="text-xs font-bold uppercase tracking-[0.1em] text-ink-4">Pure gold</p>
        <p className="font-mono text-lg font-medium tabular text-ink">{piece.pureGoldG} g</p>
        <ValueSlot value={null} />
      </div>
      {onRemove && <Button variant="ghost" size="sm" icon={<X size={16} />} aria-label={`Remove ${piece.tagNo}`} onClick={onRemove} />}
    </li>
  );
}
/** "Recently recorded": the newest sales; opening one shows the whole record (EP-26-S13 AC4). */
export function RecentStockOuts({ items, openId, onOpen }: { items: readonly StockOutCard[]; openId: string | null; onOpen: (id: string) => void }) {
  if (items.length === 0) return null;
  return (
    <Card>
      <SectionLabel className="mb-3">Recently recorded</SectionLabel>
      <ul className="space-y-3">
        {items.map((o) => (
          <li key={o.id} className="text-sm text-ink-2">
            <button type="button" className="w-full text-left" aria-expanded={openId === o.id} onClick={() => onOpen(o.id)}>
              <span className="block font-semibold text-ink">
                {pieceWord(o.pieceCount)} · <span className="font-mono">{o.invoiceNo}</span>
              </span>
              <span className="block text-ink-3">
                {o.sellerName} · <span className="font-mono">{o.reference}</span> · {fmtAuditTime(Date.parse(o.at))}
              </span>
            </button>
            {openId === o.id && <StockOutDetail id={o.id} />}
          </li>
        ))}
      </ul>
    </Card>
  );
}
/** One sale: time, seller, who recorded it, reference, invoice and each piece. No amount. */
export function StockOutDetail({ id }: { id: string }) {
  const read = useQuery(stockOutQuery(id));
  return (
    <div className="mt-2 rounded-lg border border-line bg-paper p-3">
      <QueryBoundary label="sale" query={read}>
        {read.data && <StockOutRecordView record={read.data.stockOut} />}
      </QueryBoundary>
    </div>
  );
}
export function StockOutRecordView({ record }: { record: StockOutRecord }) {
  return (
    <div className="space-y-2">
      <p className="text-ink-3">
        {fmtAuditTime(Date.parse(record.at))} · sold by {record.seller.name} · recorded by {record.actor.name}
      </p>
      {(record.leadId || record.customerId) && (
        <p className="text-ink-3">
          {record.leadId ? (
            <>
              For lead <span className="font-mono">{record.leadId}</span>
            </>
          ) : null}
          {record.leadId && record.customerId ? ' · ' : ''}
          {record.customerId ? (
            <>
              customer <span className="font-mono">{record.customerId}</span>
            </>
          ) : null}
        </p>
      )}
      <p className="text-ink-3">
        Reference <span className="font-mono">{record.reference}</span> · tax invoice <span className="font-mono">{record.invoiceNo}</span>
      </p>
      <ul className="divide-y divide-line">
        {record.pieces.map((p) => (
          <li key={p.tagNo} className="flex items-baseline justify-between gap-3 py-1.5">
            <span>
              {p.name} · <span className="font-mono">{p.tagNo}</span>
            </span>
            <span className="font-mono tabular text-ink">{p.pureGoldG} g</span>
          </li>
        ))}
      </ul>
      <p className="font-semibold text-ink">
        {pieceWord(record.pieceCount)} · <span className="font-mono tabular">{record.pureGoldG}</span> g pure gold
      </p>
    </div>
  );
}
