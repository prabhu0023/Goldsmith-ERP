import { LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { approvalQuery } from '../approvals/approval-queries';
import { line as memoLine, record, row as memoRow } from '../approvals/approval-test-support';
import { leadApprovalsQuery } from './LeadApprovals';
import { LeadConvertView } from './LeadConvert';
import { LeadWorkOrders } from './WorkOrderInfo';
import { leadLineMatchesQuery, leadRoutingQuery, linkLeadLineToStock, unlinkLeadLine } from './convert-queries';
import { convertSubtitle, countedName, linesSentence, makeItParams, sellParams } from './convert-rows';
import type { LineMatch, RoutingLead, RoutingLine } from './convert-rows';
const ID = 'LD-2026-208';
const piece = (over: Partial<NonNullable<Extract<RoutingLine['route'], { kind: 'stock' }>['piece']>> = {}) => ({
  tagNo: 'TAG-8841',
  name: 'Antique Kundan Choker',
  kind: 'Kundan Choker',
  grossG: '48.0000',
  pureGoldG: '41.5900',
  status: 'in_stock' as const,
  gone: null,
  soldOn: null,
  soldElsewhere: false,
  notice: null,
  ...over,
});
const stockRoute = (over: Parameters<typeof piece>[0] = {}): RoutingLine['route'] => ({
  kind: 'stock',
  routedAt: '2026-11-21T10:00:00.000Z',
  routedByName: 'Rajesh Verma',
  piece: piece(over),
  pieces: [piece(over)],
  steps: [
    { key: 'linked', label: 'Linked from stock', state: 'done', at: '2026-11-21T10:00:00.000Z', note: 'TAG-8841' },
    { key: 'in_stock', label: 'In stock', state: 'done', at: null, note: null },
    { key: 'sold', label: 'Sold', state: 'now', at: null, note: null },
  ],
});
const makeRoute = (): RoutingLine['route'] => ({
  kind: 'make',
  routedAt: '2026-11-21T10:00:00.000Z',
  routedByName: 'Rajesh Verma',
  steps: [
    { key: 'sent', label: 'Sent to karigar', state: 'done', at: '2026-11-21T10:00:00.000Z', note: null },
    { key: 'accepted', label: 'Accepted', state: 'now', at: null, note: null },
    { key: 'on_bench', label: 'On the bench', state: 'todo', at: null, note: null },
  ],
  job: { jobId: 'MO-2026-119', status: 'sent', karigarName: 'Lakshmi Devi', title: 'Temple Haram', agreedDate: '2026-11-28', goldIssuedG: '162.4000' },
});
const haram = (over: Partial<RoutingLine> = {}): RoutingLine => ({ lineNo: 0, name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000', route: null, ...over });
const choker = (over: Partial<RoutingLine> = {}): RoutingLine => ({ lineNo: 1, name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: null, route: null, ...over });
const lead = (over: Partial<RoutingLead> = {}): RoutingLead => ({
  leadId: ID,
  title: 'Sharma wedding · 2 × Temple Haram, 1 × Kundan Choker',
  customerName: 'Ramesh Sharma',
  neededBy: '2026-11-20',
  state: 'opened',
  version: 3,
  lineCount: 2,
  routedCount: 0,
  fulfilment: null,
  soldLineCount: 0,
  lines: [haram(), choker()],
  ...over,
});
const match = (over: Partial<LineMatch> = {}): LineMatch => ({ tagNo: 'TAG-8841', name: 'Antique Kundan Choker', kind: 'Kundan Choker', purity: '22K', grossG: '48.0000', pureGoldG: '41.5900', ...over });
const page = (items: LineMatch[], nextCursor: string | null = null) => ok({ ok: true, items, nextCursor, pageSize: 50 });
/** A cache with the routing read and each line's matches answered before the screen renders. */
async function seeded(l: RoutingLead, matches: Record<number, LineMatch[]> = {}, nextCursors: Record<number, string> = {}) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  const answers: Array<[QueryDef, ReturnType<typeof ok>]> = [[leadRoutingQuery(ID), ok({ ok: true, lead: l })]];
  for (const line of l.lines) answers.push([leadLineMatchesQuery(ID, line.lineNo), page(matches[line.lineNo] ?? [], nextCursors[line.lineNo] ?? null)]);
  for (const [def] of answers) {
    fake.on(def.op, (input) => {
      const found = answers.find(([d]) => d.op === def.op && JSON.stringify(d.input) === JSON.stringify(input));
      return found ? found[1] : ok({ ok: true, items: [], nextCursor: null, pageSize: 50 });
    });
    queries.subscribe(def, () => {});
  }
  await flush();
  return { queries, fake };
}
const view = (queries: Awaited<ReturnType<typeof seeded>>['queries'], sent: string | null = null, role: 'staff' | 'owner' = 'staff') =>
  renderAs('Rajesh Verma', role, <LeadConvertView leadId={ID} sent={sent} />, { queries });
/** The opening tag and text of the button whose label contains `text`. */
const buttonWith = (html: string, text: string): string => {
  const chunk = html.split('<button').find((c) => c.split('</button>')[0]?.includes(text));
  if (!chunk) throw new Error(`no button "${text}"`);
  return chunk.split('</button>')[0] ?? '';
};
const disabled = (html: string, text: string): boolean => /^[^>]*\sdisabled=""/.test(buttonWith(html, text));
describe('lead convert: matches (EP-30-S3)', () => {
  it('while the read is pending it says it is loading', () => {
    expect(renderAs('Rajesh Verma', 'staff', <LeadConvertView leadId={ID} sent={null} />)).toContain('Loading the lead…');
  });
  it('AC1: heading, subtitle and the matching choker line', async () => {
    const { queries } = await seeded(lead(), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('Sharma wedding · what happens to this lead?');
    expect(html).toContain('Ramesh Sharma · 2 Temple Harams and 1 Kundan Choker · needed by 20 Nov');
    expect(html).toContain('TAG-8841 matches what they described · 41.5900 g, in the showcase');
    expect(html).toContain('already here — no need to make it');
  });
  it('AC2: no match says nothing like it in stock, "best made fresh", and "Make it" is the primary action', async () => {
    const { queries } = await seeded(lead(), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('around 80.0000 g each · nothing like it in stock right now');
    expect(html).toContain('best made fresh');
    expect(buttonWith(html, 'Make it — order to karigar')).toContain('border-gold');
    expect(disabled(html, 'Make it — order to karigar')).toBe(false);
  });
  it('the plain plural rule, the subtitle without a date and the make-it route params', () => {
    expect(countedName('Temple Haram', 2)).toBe('2 Temple Harams');
    expect(countedName('Bangles', 2)).toBe('2 Bangles');
    expect(countedName('Kundan Choker', 1)).toBe('1 Kundan Choker');
    expect(countedName(null, null)).toBe('1 Item');
    expect(linesSentence([haram(), choker(), { name: 'Ring', qty: 3 }])).toBe('2 Temple Harams, 1 Kundan Choker and 3 Rings');
    expect(convertSubtitle(lead({ neededBy: null, customerName: null }))).toBe('2 Temple Harams and 1 Kundan Choker');
    expect(makeItParams(ID, 1)).toEqual({ leadId: ID, lineNo: '1' });
  });
  it('a read that fails shows the sentence, not an empty screen', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readLeadRouting', () => ({ ok: false, code: 'not_found', message: 'Lead LD-9 was not found.' }));
    queries.subscribe(leadRoutingQuery(ID), () => {});
    await flush();
    expect(view(queries)).toContain('Lead LD-9 was not found.');
  });
});
describe('lead convert: link and make (EP-30-S4, S5)', () => {
  it('AC2, AC5: "Link TAG-8841 to this line" is offered and enabled for an opened lead and a quantity 1 line', async () => {
    const { queries } = await seeded(lead(), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('Link TAG-8841 to this line');
    expect(disabled(html, 'Link TAG-8841 to this line')).toBe(false);
    expect(html).not.toContain('Hold');
    expect(html).not.toContain('Release the hold');
  });
  it('a quantity 2 line can be linked one piece at a time', async () => {
    const { queries } = await seeded(lead(), { 0: [match({ tagNo: 'TAG-9001', name: 'Temple Haram' })] });
    const html = view(queries);
    expect(html).toContain('This line takes up to 2 pieces. Link them one at a time.');
    expect(disabled(html, 'Link TAG-9001 to this line')).toBe(false);
  });
  it('every unrouted line offers a stock search, even when the matcher finds nothing', async () => {
    const { queries } = await seeded(lead());
    const html = view(queries);
    expect(html).toContain('Find a piece in stock');
    expect(html).toContain('aria-label="Find a piece in stock for line 1"');
    expect(html).toContain('aria-label="Find a piece in stock for line 2"');
  });
  it('a lead that needs a glance sends staff to check it first and disables link and make', async () => {
    const { queries } = await seeded(lead({ state: 'needs_glance' }), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('This lead has not been checked yet.');
    expect(html).toContain('Check and keep it first');
    expect(disabled(html, 'Link TAG-8841 to this line')).toBe(true);
    expect(disabled(html, 'Make it — order to karigar')).toBe(true);
  });
  it('several matches are offered in a picker, nearest first', async () => {
    const { queries } = await seeded(lead(), { 1: [match(), match({ tagNo: 'TAG-8850', pureGoldG: '44.0000' })] });
    const html = view(queries);
    expect(html).toContain('Which piece to link');
    expect(html.indexOf('TAG-8841 · 41.5900 g gold')).toBeLessThan(html.indexOf('TAG-8850 · 44.0000 g gold'));
    expect(html).toContain('Link TAG-8841 to this line');
  });
  it('a first page with more behind it offers Load more', async () => {
    const { queries } = await seeded(lead(), { 1: [match()] }, { 1: 'next' });
    expect(view(queries)).toContain('Load more');
  });
  it('AC4 of S4: a link action refreshes the routing, the matches, the lead list, the lead and the badges', async () => {
    const { queries, fake } = await seeded(lead(), { 1: [match()] });
    fake.on('listLeads', () => ok({ ok: true, items: [], nextCursor: null, pageSize: 50 }));
    fake.on('readLead', () => ok({ ok: true, lead: {} }));
    fake.on('readRailBadges', () => ok({ ok: true, badges: {} }));
    for (const def of [defineQuery({ op: 'listLeads', input: { tab: 'all' } }), defineQuery({ op: 'readLead', input: { leadId: ID } }), defineQuery({ op: 'readRailBadges', input: {} })]) {
      queries.subscribe(def, () => {});
    }
    await flush();
    fake.on('linkLeadLineToStock', () => ok({ ok: true, lead: { leadId: ID, state: 'being_worked', version: 4, routedCount: 1, lineCount: 2 } }));
    fake.on('unlinkLeadLine', () => ok({ ok: true, lead: { leadId: ID, state: 'opened', version: 5, routedCount: 0, lineCount: 2 } }));
    for (const def of [linkLeadLineToStock, unlinkLeadLine]) {
      const before = fake.callsOf('readLeadRouting').length;
      await createActionController({ def, api: fake.api, queries, newKey: () => 'k' }).run({ leadId: ID, lineNo: 1, tagNo: 'TAG-8841' } as never);
      await flush();
      expect(fake.callsOf('readLeadRouting').length, def.op).toBe(before + 1);
    }
    for (const op of ['listLeadLineMatches', 'listLeads', 'readLead', 'readRailBadges']) expect(fake.callsOf(op).length, op).toBeGreaterThan(1);
    expect(fake.callsOf('linkLeadLineToStock')[0]?.input).toEqual({ leadId: ID, lineNo: 1, tagNo: 'TAG-8841' });
  });
  it('S5 AC3: after a send the notice names the job and the karigar, and the line shows the job', async () => {
    const { queries } = await seeded(lead({ routedCount: 1, state: 'being_worked', lines: [haram({ route: makeRoute() }), choker()] }), { 1: [match()] });
    const html = view(queries, 'MO-2026-119');
    expect(html).toContain('Order copy sent. MO-2026-119 is on Lakshmi Devi’s phone, waiting to be accepted.');
    expect(html).toContain('Order copy sent as MO-2026-119 to Lakshmi Devi.');
    expect(html).toContain('Sent to karigar');
  });
  it('the work order shows its code, karigar, agreed date and gold issued, with an Open job button', async () => {
    const { queries } = await seeded(lead({ routedCount: 1, state: 'being_worked', lines: [haram({ route: makeRoute() }), choker()] }), { 1: [match()] });
    const html = view(queries, null);
    expect(html).toContain('MO-2026-119');
    expect(html).toContain('with Lakshmi Devi');
    expect(html).toContain('Temple Haram');
    expect(html).toContain('162.4000 g');
    expect(html).toMatch(/Agreed [^<]*28/);
    expect(html).toMatch(/<button[^>]*aria-label="Open job MO-2026-119 on the Karigar jobs board"[^>]*>Show on jobs board<\/button>/);
  });
  it('the work order shows its steps: sent is done with its day, accepted is the step the work is at', async () => {
    const { queries } = await seeded(lead({ routedCount: 1, state: 'being_worked', lines: [haram({ route: makeRoute() }), choker()] }), { 1: [match()] });
    const html = view(queries, null);
    expect(html).toContain('aria-label="Progress of MO-2026-119"');
    expect(html).toMatch(/Sent to karigar<span class="sr-only"> \(done\)<\/span><span[^>]*>21 Nov/);
    expect(html).toMatch(/<li[^>]*aria-current="step"[^>]*>.*?Accepted<span class="sr-only"> \(now\)/s);
    expect(html).toContain('On the bench<span class="sr-only"> (to do)</span>');
  });
  it('the lead drawer\'s Progress section shows every routed line, work order and stock piece, each with its steps', async () => {
    const { queries } = await seeded(lead({ state: 'converted', routedCount: 2, lines: [haram({ route: makeRoute() }), choker({ route: stockRoute() })] }));
    const html = renderAs('Rajesh Verma', 'staff', <LeadWorkOrders leadId={ID} />, { queries });
    expect(html).toContain('Progress');
    expect(html).toContain('Line 1 · Temple Haram');
    expect(html).toContain('aria-label="Progress of MO-2026-119"');
    expect(html).toContain('Line 2 · Kundan Choker');
    expect(html).toContain('aria-label="Progress of TAG-8841"');
    expect(html).toContain('Linked from stock');
  });
  it('the lead drawer shows no Progress section for a lead with no routed line', async () => {
    const { queries } = await seeded(lead({ lines: [haram(), choker()] }));
    expect(renderAs('Rajesh Verma', 'staff', <LeadWorkOrders leadId={ID} />, { queries })).toBe('');
  });
  it('a job handed over has no "Show on jobs board" button, since the board lists open jobs only', async () => {
    const handed = { ...makeRoute(), job: { ...(makeRoute() as { job: object }).job, status: 'handed_over' } } as RoutingLine['route'];
    const { queries } = await seeded(lead({ routedCount: 1, state: 'being_worked', lines: [haram({ route: handed }), choker()] }), { 1: [match()] });
    const html = view(queries, null);
    expect(html).toContain('MO-2026-119');
    expect(html).not.toContain('Show on jobs board');
  });
  it('a session that cannot read the job tracker sees the work order but no Open job button', async () => {
    const { queries } = await seeded(lead({ routedCount: 1, state: 'being_worked', lines: [haram({ route: makeRoute() }), choker()] }), { 1: [match()] });
    const html = renderAs('Rajesh Verma', 'staff', <LeadConvertView leadId={ID} sent={null} />, { queries, permissions: ['readLeadRouting', 'listLeads', 'readLead', 'listLeadLineMatches'] });
    expect(html).toContain('MO-2026-119');
    expect(html).not.toContain('Show on jobs board');
  });
});
describe('lead convert: the foot (EP-30-S6)', () => {
  it('AC1: one of two routed reads the foot sentence and the "being worked" chip', async () => {
    const { queries } = await seeded(lead({ state: 'being_worked', routedCount: 1, lines: [haram(), choker({ route: stockRoute() })] }));
    const html = view(queries);
    expect(html).toContain('1 of 2 lines routed');
    expect(html).toContain('The lead is only converted once every item on it has been routed one way or the other.');
    expect(html).toContain('Being worked');
    expect(html).not.toContain('I am working on this');
  });
  it('AC2, AC4: converted reads "2 of 2 lines routed", the converted sentence and chip, and no Mark lost', async () => {
    const { queries } = await seeded(lead({ state: 'converted', routedCount: 2, lines: [haram({ route: makeRoute() }), choker({ route: stockRoute() })] }));
    const html = view(queries);
    expect(html).toContain('2 of 2 lines routed');
    expect(html).toContain('Every item has been routed one way or the other, so this lead is converted.');
    expect(html).toContain('Converted');
    expect(html).not.toContain('Mark lost');
    expect(html).not.toContain('I am working on this');
  });
  it('AC5: an opened lead with nothing routed reads "0 of 2 lines routed" and offers "I am working on this" and Mark lost', async () => {
    const { queries } = await seeded(lead());
    const html = view(queries);
    expect(html).toContain('0 of 2 lines routed');
    expect(html).toContain('I am working on this');
    expect(html).toContain('Mark lost');
  });
  it('a lost lead hides Mark lost and the working button', async () => {
    const { queries } = await seeded(lead({ state: 'lost' }));
    const html = view(queries);
    expect(html).not.toContain('Mark lost');
    expect(html).not.toContain('I am working on this');
  });
});
describe('lead convert: unlink and a sold piece (EP-30-S7, S8)', () => {
  const converted = (route: RoutingLine['route']) => lead({ state: 'converted', routedCount: 2, lines: [haram({ route: makeRoute() }), choker({ route })] });
  it('S7: a stock line shows the piece, "Not reserved" and an enabled Unlink', async () => {
    const { queries } = await seeded(converted(stockRoute()));
    const html = view(queries);
    expect(html).toContain('TAG-8841 · 41.5900 g gold. Not reserved. Anyone can still sell TAG-8841.');
    expect(html).toContain('Unlink');
    expect(disabled(html, 'Unlink')).toBe(false);
    expect(html).not.toContain('Link TAG-8841 to this line');
  });
  it('AC1, AC2: a sold piece reads the sentence, offers Unlink and the other matches, and Make it waits for the unlink', async () => {
    const { queries } = await seeded(converted(stockRoute({ status: 'billed', gone: 'sold' })), { 1: [match({ tagNo: 'TAG-8850', pureGoldG: '44.0000' })] });
    const html = view(queries);
    expect(html).toContain('TAG-8841 has been sold. Pick another piece or make it.');
    expect(html).toContain('TAG-8850 · 44.0000 g gold');
    expect(disabled(html, 'Unlink')).toBe(false);
    expect(disabled(html, 'Make it — order to karigar')).toBe(true);
  });
  it('AC3: a scrapped piece reads the scrapped sentence', async () => {
    const { queries } = await seeded(converted(stockRoute({ status: 'scrapped', gone: 'scrapped' })));
    expect(view(queries)).toContain('TAG-8841 has been scrapped. Pick another piece or make it.');
  });
  it('AC5: a stopped piece reads the stopped sentence, is not gone and shows no other matches', async () => {
    const { queries } = await seeded(converted(stockRoute({ status: 'stopped' })), { 1: [match({ tagNo: 'TAG-8850' })] });
    const html = view(queries);
    expect(html).toContain('TAG-8841 is stopped and cannot be sold right now.');
    expect(html).not.toContain('has been sold');
    expect(html).not.toContain('TAG-8850');
    expect(html).not.toContain('Not reserved');
  });
  it('AC4: a gone line from the server read keeps its route and still counts toward the foot', async () => {
    const { queries } = await seeded(converted(stockRoute({ status: 'billed', gone: 'sold' })));
    const html = view(queries);
    expect(html).toContain('2 of 2 lines routed');
    expect(html).toContain('Converted');
  });
});
describe('lead convert: sell a lead from stock (EP-30)', () => {
  const two = (over: Parameters<typeof piece>[0] = {}): RoutingLine['route'] => {
    const route = stockRoute({ tagNo: 'TAG-9001', name: 'Temple Haram', ...over }) as Extract<RoutingLine['route'], { kind: 'stock' }>;
    return { ...route, pieces: [route.piece, piece({ tagNo: 'TAG-9002', name: 'Temple Haram', pureGoldG: '78.0000' })] };
  };
  const stockLead = (over: Partial<RoutingLead> = {}) =>
    lead({ state: 'being_worked', fulfilment: 'stock', routedCount: 1, lines: [haram({ route: two() }), choker()], ...over });
  it('a line shows each linked piece with its own Unlink, and "Make it" gives way to the server sentence', async () => {
    const { queries } = await seeded(stockLead(), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('2 of 2 pieces linked');
    expect(html).toContain('aria-label="Unlink TAG-9001"');
    expect(html).toContain('aria-label="Unlink TAG-9002"');
    expect(html).toContain('This lead is already being sold from stock. Start a new lead to make it.');
    expect(html).not.toContain('Make it — order to karigar');
    expect(html).toContain('Link TAG-8841 to this line');
  });
  it('the foot counts sold lines and offers "Sell these pieces" with the linked tags', async () => {
    const l = stockLead();
    const { queries } = await seeded(l);
    const html = view(queries);
    expect(html).toContain('0 of 2 lines sold');
    expect(html).toContain('A lead sold from stock is converted once every item on it is sold.');
    expect(disabled(html, 'Sell these pieces')).toBe(false);
    expect(sellParams(l)).toEqual({ leadId: ID, tags: 'TAG-9001,TAG-9002' });
  });
  it('a piece sold for the lead names its stock-out, has no Unlink, and the lead can no longer be marked lost', async () => {
    const l = stockLead({ lines: [haram({ route: two({ status: 'billed', gone: 'sold', soldOn: 'SO-120' }) }), choker()] });
    const { queries } = await seeded(l);
    const html = view(queries);
    expect(html).toContain('TAG-9001 sold for this lead · SO-120.');
    expect(html).not.toContain('aria-label="Unlink TAG-9001"');
    expect(html).toContain('aria-label="Unlink TAG-9002"');
    expect(html).not.toContain('Other pieces that match');
    expect(html).toContain('A lead with a sale cannot be marked lost.');
    expect(html).not.toContain('Mark lost');
    expect(sellParams(l).tags).toBe('TAG-9002');
  });
  it('a piece sold on another lead shows the server notice', async () => {
    const notice = LEAD_ROUTE_MESSAGES.soldElsewhere('TAG-9001');
    const { queries } = await seeded(stockLead({ lines: [haram({ route: two({ status: 'billed', gone: 'sold', soldElsewhere: true, notice }) }), choker()] }));
    expect(view(queries)).toContain('TAG-9001 was sold on another lead. Unlink it and link a new tag.');
  });
  it('a converted stock lead reads the sold sentence and has nothing left to sell', async () => {
    const sold = { status: 'billed' as const, gone: 'sold' as const, soldOn: 'SO-120' };
    const route = two(sold) as Extract<RoutingLine['route'], { kind: 'stock' }>;
    const both = { ...route, pieces: route.pieces.map((p) => ({ ...p, ...sold })) };
    const chokerSold = stockRoute(sold);
    const { queries } = await seeded(stockLead({ state: 'converted', soldLineCount: 2, routedCount: 2, lines: [haram({ route: both }), choker({ route: chokerSold })] }));
    const html = view(queries);
    expect(html).toContain('2 of 2 lines sold');
    expect(html).toContain('Every item has been sold from stock, so this lead is converted.');
    expect(disabled(html, 'Sell these pieces')).toBe(true);
  });
  it('a line with room for more pieces offers another link and the stock search', async () => {
    const one = stockRoute({ tagNo: 'TAG-9001' });
    const { queries } = await seeded(stockLead({ lines: [haram({ route: one }), choker()] }), { 0: [match({ tagNo: 'TAG-9003' })] });
    const html = view(queries);
    expect(html).toContain('1 of 2 pieces linked');
    expect(html).toContain('Add another piece');
    expect(html).toContain('Link TAG-9003 to this line');
  });
  it('a make lead hides the link controls and the stock search with the server sentence', async () => {
    const { queries } = await seeded(lead({ state: 'being_worked', fulfilment: 'make', routedCount: 1, lines: [haram({ route: makeRoute() }), choker()] }), { 1: [match()] });
    const html = view(queries);
    expect(html).toContain('This lead is already being made. Start a new lead to sell it from stock.');
    expect(html).not.toContain('Link TAG-8841 to this line');
    expect(html).not.toContain('Find a piece in stock');
    expect(html).toContain('Make it — order to karigar');
    expect(html).not.toContain('Sell these pieces');
  });
});

describe('lead convert: On approval (FEAT-005)', () => {
  it('Send on approval sits beside Sell these pieces and goes to approval-new with the lead', async () => {
    const { queries } = await seeded(lead({ state: 'being_worked', fulfilment: 'stock', routedCount: 1, lines: [haram({ route: stockRoute() }), choker()] }));
    const html = view(queries);
    expect(html).toContain('Send on approval');
    expect(html).toContain('Sell these pieces');
    expect(disabled(html, 'Send on approval')).toBe(false);
  });
  it('a lost lead has no Send on approval and one that needs a glance has it closed', async () => {
    expect(view((await seeded(lead({ state: 'lost' }))).queries)).not.toContain('Send on approval');
    expect(disabled(view((await seeded(lead({ state: 'needs_glance' }))).queries), 'Send on approval')).toBe(true);
  });
  it('with no memo there is no On approval card; with one it shows the memo, its steps and the outcome', async () => {
    const none = await seeded(lead());
    expect(view(none.queries)).not.toContain('Steps of memo');
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    const memo = memoRow('APR-2026-004', { leadId: ID, pieceCount: 3, settledCount: 3, status: 'closed', state: 'closed', label: 'Closed' });
    const rec = record({
      id: 'APR-2026-004',
      leadId: ID,
      status: 'closed',
      state: 'closed',
      lines: [memoLine(1, { status: 'returned', returnedAt: '2026-10-05T05:00:00.000Z' }), memoLine(2, { status: 'returned', returnedAt: '2026-10-06T05:00:00.000Z' }), memoLine(3, { status: 'sold', soldOn: 'SO-2026-020' })],
    });
    const answers: Array<[QueryDef, ReturnType<typeof ok>]> = [
      [leadRoutingQuery(ID), ok({ ok: true, lead: lead() })],
      [leadApprovalsQuery(ID), ok({ ok: true, items: [memo], nextCursor: null, pageSize: 25 })],
      [approvalQuery('APR-2026-004'), ok({ ok: true, approval: rec })],
    ];
    for (const [def, answer] of answers) {
      fake.on(def.op, (input) => (JSON.stringify(input) === JSON.stringify(def.input) ? answer : ok({ ok: true, items: [], nextCursor: null, pageSize: 50 })));
      queries.subscribe(def, () => {});
    }
    await flush();
    const html = view(queries);
    expect(html).toContain('On approval');
    expect(html).toContain('APR-2026-004');
    expect(html).toContain('Sent on approval');
    expect(html).toContain('Pieces coming back (3 of 3 settled)');
    expect(html).toContain('Returned 2 · Sold 1');
  });
});
