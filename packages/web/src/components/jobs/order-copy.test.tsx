import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createConnectionStore } from '../../query/connection';
import { createQueryClient, defineQuery, type QueryClient } from '../../query/query-client';
import { answerSettings, fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { leadRoutingQuery } from '../leads/lead-routing-queries';
import { poolBalanceQuery } from '../pool/pool-queries';
import { referenceQuery } from '../reference/ReferencePicker';
import { createOrderCopyAndJob, reorderDraftQuery, suggestedGoldQuery } from './job-queries';
import {
  EMPTY_ORDER_COPY,
  gramsOnBlur,
  LeadOrderCopy,
  leadOrderCopySubtitle,
  leadSourceText,
  OrderCopyForm,
  OrderCopyPage,
  orderCopyErrors,
  orderCopyInput,
  orderCopyRefusal,
  ReorderDraftForm,
  suggestionHint,
  suggestionInput,
  valuesAfterSend,
  valuesFromDraft,
  valuesFromLeadLine,
} from './OrderCopyPage';
import type { OrderCopyValues } from './OrderCopyPage';
const pickerRows = [
  { id: 'KG-01', name: 'Lakshmi Devi', specialties: ['Chettinad'], wastageBp: 70 },
  { id: 'KG-04', name: 'Vijay Kumar', specialties: ['Antique'], wastageBp: 80 },
];
const entry = (id: string, name: string, extra: Record<string, unknown> = {}) => ({ id, name, status: 'active', sortOrder: 1, version: 1, ...extra });
/** Rajesh's send from EP-19-S3 AC2. */
const filled: OrderCopyValues = {
  ...EMPTY_ORDER_COPY,
  title: 'Chettinad long haram',
  brief: 'Chettinad long haram, Goddess Lakshmi centre',
  qty: '2',
  purityId: 'PUR-002',
  styleId: 'STY-001',
  targetGrossG: '80.0000',
  targetNetG: '70.0000',
  toleranceG: '0.5000',
  karigarId: 'KG-01',
  dueDate: '2026-11-17',
  goldIssuedG: '162.4000',
};
const suggestion = { ok: true, suggestedG: '161.1200', targetG: '160.0000', allowanceBp: 70 };
/** A cache whose reads have been answered before the screen renders. */
async function cache(extra: (fake: ReturnType<typeof fakeApi>, queries: QueryClient) => void = () => {}) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readPoolBalance', () => ok({ ok: true, balanceUnits: 8125800, balanceG: '812.5800', version: 3 }));
  fake.on('listKarigarPicker', () => ok({ ok: true, items: pickerRows, nextCursor: null, pageSize: 50 }));
  fake.on('listReference', (input) => {
    const list = (input as { list: string }).list;
    if (list === 'purities') return ok({ ok: true, entries: [entry('PUR-002', '22K', { label: '22K', fineness: 916 })] });
    if (list === 'styles') return ok({ ok: true, entries: [entry('STY-001', 'Chettinad'), entry('STY-004', 'Antique')] });
    return ok({ ok: true, entries: [entry('CAT-003', 'Pendant')] });
  });
  fake.on('readSuggestedGold', () => ok(suggestion));
  queries.subscribe(poolBalanceQuery, () => {});
  queries.subscribe(defineQuery({ op: 'listKarigarPicker', input: {} }), () => {});
  for (const list of ['purities', 'styles', 'categories'] as const) queries.subscribe(referenceQuery(list), () => {});
  extra(fake, queries);
  await flush();
  // The shop uses the metal pool (the setting is off by default).
  await answerSettings(fake, queries);
  return { queries, fake };
}
const offline = () =>
  createConnectionStore({ windowLike: { navigator: { onLine: false }, addEventListener: () => {}, removeEventListener: () => {} } });
/** The value attribute of the input under `label`. */
const valueUnder = (html: string, label: string): string | undefined => {
  const at = html.indexOf(`>${label}</span>`);
  if (at < 0) return undefined;
  return /<input[^>]*value="([^"]*)"/.exec(html.slice(at))?.[1];
};
describe('order copy without a lead (EP-19-S3)', () => {
  it('AC1: opens with empty fields, the heading and no "From the … lead" line', async () => {
    const { queries } = await cache();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyPage />, { queries });
    expect(html).toContain('Order copy to a karigar');
    expect(html).not.toContain('From the');
    expect(html).not.toContain('lead ·');
    for (const label of ['What it is', 'Finished piece should weigh (g)', 'Gold inside it, after stones (g)', 'Allowed to be off by (g)', 'Due date', 'Pure gold issued (g)']) {
      expect(valueUnder(html, label), label).toBe('');
    }
    for (const text of ['How many', 'Purity', 'Style', 'Category', 'Who makes it', 'Send the order copy', '812.5800 g in the metal pool']) expect(html).toContain(text);
    expect(html).toContain('Pick a karigar');
  });
  it('AC1: the pickers are the server lists, sending codes', async () => {
    const { queries } = await cache();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyPage />, { queries });
    expect(html).toContain('<option value="PUR-002">22K (916)</option>');
    expect(html).toContain('<option value="STY-001">Chettinad</option>');
    expect(html).toContain('<option value="KG-01">Lakshmi Devi · KG-01</option>');
  });
  it('AC2: the send carries the typed values with no lead, and the server answers the job number', async () => {
    const { queries, fake } = await cache();
    fake.on('createOrderCopyAndJob', () => ok({ ok: true, id: 'MO-2026-119' }));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    const answer = await controller.run(orderCopyInput(filled));
    expect(answer.ok && answer.data.id).toBe('MO-2026-119');
    const sent = fake.callsOf('createOrderCopyAndJob')[0].input as Record<string, unknown>;
    expect(sent).toEqual({
      title: 'Chettinad long haram',
      brief: 'Chettinad long haram, Goddess Lakshmi centre',
      qty: 2,
      purityId: 'PUR-002',
      styleId: 'STY-001',
      targetGrossG: '80.0000',
      targetNetG: '70.0000',
      toleranceG: '0.5000',
      karigarId: 'KG-01',
      dueDate: '2026-11-17',
      goldIssuedG: '162.4000',
    });
    expect(sent).not.toHaveProperty('leadId');
    expect(valuesAfterSend(filled, true)).toEqual(EMPTY_ORDER_COPY);
    await flush();
    expect(fake.callsOf('readPoolBalance')).toHaveLength(2);
  });
  it('AC3: "80.000" shows as "80.0000" on blur, and five decimals are refused under the field', () => {
    expect(gramsOnBlur('80.000')).toBe('80.0000');
    expect(gramsOnBlur(' 80 ')).toBe('80.0000');
    expect(gramsOnBlur('80.00005')).toBe('80.00005');
    expect(orderCopyErrors({ ...filled, targetGrossG: '80.00005' })).toEqual({ targetGrossG: 'Enter grams with up to four decimals, e.g. 12.3456' });
    expect(orderCopyErrors(filled)).toEqual({});
  });
  it('AC4: a refusal shows its sentence beside the button or under its field, and the typed values stay', async () => {
    const { queries, fake } = await cache();
    fake.on('createOrderCopyAndJob', () => fail('validation', 'Pick who makes it.', { field: 'karigarId' }));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    const answer = await controller.run(orderCopyInput({ ...filled, karigarId: '' }));
    expect(answer.ok).toBe(false);
    expect(orderCopyRefusal(controller.getSnapshot().refusal)).toEqual({ notice: 'Pick who makes it.' });
    expect(orderCopyRefusal({ field: 'goldIssuedG', message: 'Gold issued cannot be negative.' })).toEqual({ field: 'goldIssuedG', message: 'Gold issued cannot be negative.' });
    expect(orderCopyRefusal({ message: 'The metal pool holds 100.0000 g.' })).toEqual({ notice: 'The metal pool holds 100.0000 g.' });
    expect(valuesAfterSend(filled, false)).toBe(filled);
  });
  it('AC5: offline, "Send the order copy" is disabled and says why', async () => {
    const { queries } = await cache();
    const connection = offline();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyPage />, { queries, connection });
    expect(html).toMatch(/<button(?=[^>]*disabled="")[^>]*>Send the order copy</);
    expect(html).toContain(connection.getSnapshot().reason);
  });
  it('AC5: a send retried after a drop goes with the same key, so the server applies it once', async () => {
    const { queries, fake } = await cache();
    let n = 0;
    fake.on('createOrderCopyAndJob', () => (++n === 1 ? networkFail() : ok({ ok: true, id: 'MO-2026-119' })));
    let keys = 0;
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => `key-${++keys}` });
    expect((await controller.run(orderCopyInput(filled))).ok).toBe(false);
    expect(controller.getSnapshot().maybeNotSaved).toBe(true);
    expect((await controller.retry()).ok).toBe(true);
    const sent = fake.callsOf('createOrderCopyAndJob').map((c) => c.opts?.idempotencyKey);
    expect(sent).toEqual(['key-1', 'key-1']);
  });
});
describe('karigar, due date and suggested gold (EP-19-S4)', () => {
  const withHint = () =>
    cache((_fake, queries) => {
      const input = suggestionInput(filled);
      if (input) queries.subscribe(suggestedGoldQuery(input), () => {});
    });
  it('AC1: the hint reads "161.1200 g suggested · 160.0000 g target + 0.7% wastage", with no "her"', async () => {
    expect(suggestionHint(suggestion)).toBe('161.1200 g suggested · 160.0000 g target + 0.7% wastage');
    expect(suggestionInput(filled)).toEqual({ karigarId: 'KG-01', qty: 2, targetGrossG: '80.0000' });
    expect(suggestionInput({ ...filled, karigarId: '' })).toBeNull();
    expect(suggestionInput({ ...filled, qty: '1.5' })).toBeNull();
    const { queries } = await withHint();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyForm initial={filled} />, { queries });
    expect(html).toContain('161.1200 g suggested · 160.0000 g target + 0.7% wastage');
    expect(html).toContain('Pure gold issued to Lakshmi (g)');
    expect(html).not.toMatch(/\bher\b/);
  });
  it('AC2: the hint is never copied into the gold field; an empty field is sent empty for the server to refuse', async () => {
    const empty = { ...filled, goldIssuedG: '' };
    const { queries, fake } = await withHint();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyForm initial={empty} />, { queries });
    expect(valueUnder(html, 'Pure gold issued to Lakshmi (g)')).toBe('');
    expect(orderCopyInput(empty).goldIssuedG).toBe('');
    fake.on('createOrderCopyAndJob', () => fail('validation', 'goldIssuedG is not valid: Enter grams with up to four decimals', { field: 'goldIssuedG' }));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    await controller.run(orderCopyInput(empty));
    expect(orderCopyRefusal(controller.getSnapshot().refusal)).toMatchObject({ field: 'goldIssuedG' });
  });
  it('AC4: the due date shows the QC guidance; a past date is the server sentence under the field', () => {
    expect(orderCopyRefusal({ field: 'dueDate', message: 'Pick a due date from today on.' })).toEqual({ field: 'dueDate', message: 'Pick a due date from today on.' });
  });
  it('AC4: the guidance line is on the screen', async () => {
    const { queries } = await cache();
    expect(renderAs('Rajesh Verma', 'staff', <OrderCopyPage />, { queries })).toContain('3 days before the customer needs it, for QC');
  });
  it('AC5: the karigar picker lists active karigars with name, code, specialty and allowance', async () => {
    const { queries } = await cache();
    const html = renderAs('Rajesh Verma', 'staff', <OrderCopyForm initial={filled} />, { queries });
    expect(html).toContain('Lakshmi Devi · KG-01');
    expect(html).toContain('Chettinad specialist · 0.7% loss');
  });
  it('the pool warning shows the balance when the gold typed is above it', async () => {
    const { queries } = await cache();
    expect(renderAs('Rajesh Verma', 'staff', <OrderCopyForm initial={{ ...filled, goldIssuedG: '900.0000' }} />, { queries })).toContain('The metal pool holds 812.5800 g.');
    expect(renderAs('Rajesh Verma', 'staff', <OrderCopyForm initial={filled} />, { queries })).not.toContain('The metal pool holds');
  });
});
describe('reorder draft (EP-19-S13)', () => {
  const draft = {
    designId: 'DS-014',
    title: 'Peacock Ruby Pendant',
    category: { id: 'CAT-003', name: 'Pendant' },
    style: { id: 'STY-004', name: 'Antique' },
    karigar: { id: 'KG-04', name: 'Vijay Kumar' },
    karigarNote: null,
  };
  it('AC1, AC2: the draft fills design, title, category, style and karigar, and no weight', async () => {
    const values = valuesFromDraft(draft);
    expect(values).toMatchObject({ designId: 'DS-014', title: 'Peacock Ruby Pendant', categoryId: 'CAT-003', styleId: 'STY-004', karigarId: 'KG-04' });
    for (const w of ['targetGrossG', 'targetNetG', 'toleranceG', 'goldIssuedG'] as const) expect(values[w]).toBe('');
    const { queries } = await cache((fake, q) => {
      fake.on('readReorderDraft', () => ok({ ok: true, draft }));
      q.subscribe(reorderDraftQuery('DS-014'), () => {});
    });
    const html = renderAs('Rajesh Verma', 'staff', <ReorderDraftForm designId="DS-014" />, { queries });
    expect(valueUnder(html, 'What it is')).toBe('Peacock Ruby Pendant');
    for (const label of ['Finished piece should weigh (g)', 'Allowed to be off by (g)', 'Pure gold issued to Vijay (g)']) expect(valueUnder(html, label), label).toBe('');
    expect(orderCopyInput({ ...values, qty: '1' })).toMatchObject({ designId: 'DS-014' });
  });
  it('AC4: a maker no longer active leaves the karigar empty with the note', async () => {
    const note = 'Vijay Kumar is no longer active. Pick another karigar.';
    const gone = { ...draft, karigar: null, karigarNote: note };
    expect(valuesFromDraft(gone).karigarId).toBe('');
    const { queries } = await cache((fake, q) => {
      fake.on('readReorderDraft', () => ok({ ok: true, draft: gone }));
      q.subscribe(reorderDraftQuery('DS-014'), () => {});
    });
    expect(renderAs('Rajesh Verma', 'staff', <ReorderDraftForm designId="DS-014" />, { queries })).toContain(note);
  });
  it('a refused draft shows the read error', async () => {
    const { queries } = await cache((fake, q) => {
      fake.on('readReorderDraft', () => fail('validation', 'Peacock Ruby Pendant still has pieces in stock.', { field: 'designId' }));
      q.subscribe(reorderDraftQuery('DS-014'), () => {});
    });
    expect(renderAs('Rajesh Verma', 'staff', <ReorderDraftForm designId="DS-014" />, { queries })).toContain('Peacock Ruby Pendant still has pieces in stock.');
  });
});
describe('order copy from a lead line (EP-30-S5)', () => {
  const line = (over: Record<string, unknown> = {}) => ({
    lineNo: 0,
    name: 'Kundan Choker',
    style: 'Kundan',
    qty: 2,
    approxWeightG: '45.0000',
    route: null,
    ...over,
  });
  const routing = (lines: unknown[]) => ({
    ok: true,
    lead: {
      leadId: 'LD-2026-208',
      title: 'Sharma · haram',
      customerName: 'Ramesh Sharma',
      neededBy: '2026-12-20',
      state: 'opened',
      version: 1,
      lineCount: lines.length,
      routedCount: 0,
      lines,
    },
  });
  const seeded = (lines: unknown[]) =>
    cache((fake, queries) => {
      fake.on('readLeadRouting', () => ok(routing(lines)));
      fake.on('readLead', () => ok({ ok: true, lead: { leadId: 'LD-2026-208', attachmentFileIds: ['FILE-1'] } }));
      fake.on('readFileLinks', () => ok({ ok: true, links: [{ fileId: 'FILE-1', url: 'https://files.test/FILE-1.jpg' }] }));
      queries.subscribe(leadRoutingQuery('LD-2026-208'), () => {});
      queries.subscribe(defineQuery({ op: 'readLead', input: { leadId: 'LD-2026-208' } }), () => {});
      queries.subscribe(defineQuery({ op: 'readFileLinks', input: { files: [{ fileId: 'FILE-1', size: 'thumbnail' }] } }), () => {});
    });
  const leadHead = { neededBy: '2026-12-20' };
  it('AC1: the form starts from the line: title, brief, quantity, weight, due date three days before it is needed', () => {
    const values = valuesFromLeadLine(leadHead, line());
    expect(values).toMatchObject({
      title: 'Kundan Choker',
      brief: 'Kundan Choker · Kundan. ',
      qty: '2',
      targetGrossG: '45.0000',
      dueDate: '2026-12-17',
    });
    for (const f of ['targetNetG', 'toleranceG', 'goldIssuedG', 'karigarId', 'purityId'] as const) expect(values[f], f).toBe('');
    expect(valuesFromLeadLine({ neededBy: '2026-12-02' }, line()).dueDate).toBe('2026-11-29');
    expect(valuesFromLeadLine({ neededBy: null }, line({ style: '', approxWeightG: null })).dueDate).toBe('');
    expect(valuesFromLeadLine({ neededBy: null }, line({ style: '', approxWeightG: null }))).toMatchObject({ brief: 'Kundan Choker. ', targetGrossG: '' });
  });
  it('AC1: the screen shows the subtitle, the prefilled fields and the lead photos', async () => {
    expect(leadOrderCopySubtitle({ title: 'Sharma · haram' }, line())).toBe(
      'From the Sharma lead · 2 × Kundan Choker, Kundan · this becomes a job on the karigar’s phone',
    );
    const { queries } = await seeded([line()]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadOrderCopy leadId="LD-2026-208" lineNo={0} />, { queries });
    expect(html).toContain('From the Sharma lead · 2 × Kundan Choker, Kundan · this becomes a job on the karigar’s phone');
    expect(valueUnder(html, 'What it is')).toBe('Kundan Choker');
    expect(valueUnder(html, 'Finished piece should weigh (g)')).toBe('45.0000');
    expect(valueUnder(html, 'Due date')).toBe('2026-12-17');
    expect(html).toContain('Kundan Choker · Kundan. ');
    expect(html).toContain('https://files.test/FILE-1.jpg');
    expect(html).toContain('Send the order copy');
  });
  it('names the lead and line the form was filled from, with the lead code and the customer', async () => {
    const lead = { leadId: 'LD-2026-208', title: 'Sharma · haram', customerName: 'Ramesh Sharma', lineCount: 2 };
    expect(leadSourceText(lead, line({ lineNo: 1, name: 'Kundan Choker' }))).toBe('LD-2026-208 · Ramesh Sharma · line 2 of 2, Kundan Choker');
    expect(leadSourceText({ ...lead, customerName: null }, line())).toBe('LD-2026-208 · Sharma · line 1 of 2, Kundan Choker');
    const { queries } = await seeded([line()]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadOrderCopy leadId="LD-2026-208" lineNo={0} />, { queries });
    expect(html).toContain('Filled in from this lead');
    expect(html).toContain('LD-2026-208 · Ramesh Sharma · line 1 of 1, Kundan Choker');
  });
  it('offers the purity, style, category and karigar options on the form', async () => {
    const { queries } = await seeded([line()]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadOrderCopy leadId="LD-2026-208" lineNo={0} />, { queries });
    for (const option of ['22K (916)', 'Chettinad', 'Antique', 'Pendant', 'Lakshmi Devi · KG-01', 'Vijay Kumar · KG-04']) expect(html, option).toContain(`>${option}</option>`);
  });
  it('AC2: the send carries the lead, the line and the lead photos; without a lead it carries none', async () => {
    const lead = { leadId: 'LD-2026-208', lineNo: 1, referenceImageFileIds: ['FILE-1'] };
    expect(orderCopyInput(filled, lead)).toMatchObject({ leadId: 'LD-2026-208', lineNo: 1, referenceImageFileIds: ['FILE-1'] });
    expect(orderCopyInput(filled, { leadId: 'LD-2026-208', lineNo: 0 })).not.toHaveProperty('referenceImageFileIds');
    expect(orderCopyInput(filled)).not.toHaveProperty('lineNo');
  });
  it('AC3: a sent order copy refreshes the lead, its routing, the lead list and the rail badges', async () => {
    const { queries, fake } = await seeded([line()]);
    fake.on('listLeads', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
    fake.on('readRailBadges', () => ok({ ok: true, badges: {} }));
    queries.subscribe(defineQuery({ op: 'listLeads', input: { tab: 'all' } }), () => {});
    queries.subscribe(defineQuery({ op: 'readRailBadges', input: {} }), () => {});
    await flush();
    fake.on('createOrderCopyAndJob', () => ok({ ok: true, id: 'MO-2026-119' }));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    const answer = await controller.run(orderCopyInput(filled, { leadId: 'LD-2026-208', lineNo: 0 }));
    expect(answer.ok && answer.data.id).toBe('MO-2026-119');
    await flush();
    for (const op of ['readLeadRouting', 'readLead', 'listLeads', 'readRailBadges']) expect(fake.callsOf(op), op).toHaveLength(2);
  });
  it('AC4: a line already routed shows "That line has already been routed." with a way back, and no form', async () => {
    const route = { kind: 'make', routedAt: '2026-11-21T10:00:00.000Z', routedByName: 'Rajesh Verma', steps: [], job: { jobId: 'MO-2026-118', status: 'sent', karigarName: 'Lakshmi Devi', title: 'Temple Haram', agreedDate: '2026-11-28', goldIssuedG: '162.4000' } };
    const { queries } = await seeded([line({ route })]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadOrderCopy leadId="LD-2026-208" lineNo={0} />, { queries });
    expect(html).toContain('That line has already been routed.');
    expect(html).toContain('Back to the lead');
    expect(html).not.toContain('Send the order copy');
  });
  it('AC4: a send refused because the line was routed meanwhile shows the sentence beside the button', async () => {
    const { queries, fake } = await seeded([line()]);
    fake.on('createOrderCopyAndJob', () => fail('rule_refused', 'That line has already been routed.'));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    expect((await controller.run(orderCopyInput(filled, { leadId: 'LD-2026-208', lineNo: 0 }))).ok).toBe(false);
    expect(orderCopyRefusal(controller.getSnapshot().refusal)).toEqual({ notice: 'That line has already been routed.' });
  });
  it('AC5: a lead that needs a glance is refused with the sentence beside the button', async () => {
    const { queries, fake } = await seeded([line()]);
    fake.on('createOrderCopyAndJob', () => fail('rule_refused', 'Check and keep this lead before converting it.'));
    const controller = createActionController({ def: createOrderCopyAndJob, api: fake.api, queries, newKey: () => 'key-1' });
    expect((await controller.run(orderCopyInput(filled, { leadId: 'LD-2026-208', lineNo: 0 }))).ok).toBe(false);
    expect(orderCopyRefusal(controller.getSnapshot().refusal)).toEqual({ notice: 'Check and keep this lead before converting it.' });
  });
  it('a missing line asks for one and goes back to the lead', async () => {
    const { queries } = await seeded([line()]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadOrderCopy leadId="LD-2026-208" lineNo={7} />, { queries });
    expect(html).toContain('Choose the line of the lead to make first.');
    expect(html).toContain('Back to the lead');
    expect(html).not.toContain('Send the order copy');
  });
});
describe('no prototype store on the wired job screens', () => {
  it('the new files import no store module or demo data', () => {
    for (const file of ['OrderCopyPage.tsx', 'JobTracker.tsx', 'OverdueJobsCard.tsx', 'job-queries.ts']) {
      const text = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(text, file).not.toMatch(/store\/|data\/seed|@prototype/);
    }
  });
});
