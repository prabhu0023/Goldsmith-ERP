import { LEAD_ROUTE_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { LeadConvertView } from './LeadConvert';
import { leadLineMatchesQuery, leadRoutingQuery, linkLeadLineToStock, unlinkLeadLine } from './convert-queries';
import { convertSubtitle, countedName, linesSentence, makeItParams } from './convert-rows';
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
  ...over,
});
const stockRoute = (over: Parameters<typeof piece>[0] = {}): RoutingLine['route'] => ({
  kind: 'stock',
  routedAt: '2026-11-21T10:00:00.000Z',
  routedByName: 'Rajesh Verma',
  piece: piece(over),
});
const makeRoute = (): RoutingLine['route'] => ({
  kind: 'make',
  routedAt: '2026-11-21T10:00:00.000Z',
  routedByName: 'Rajesh Verma',
  job: { jobId: 'MO-2026-119', status: 'sent', karigarName: 'Lakshmi Devi' },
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
  it('AC5: a quantity 2 line shows the sentence and the link button is disabled', async () => {
    const { queries } = await seeded(lead(), { 0: [match({ tagNo: 'TAG-9001', name: 'Temple Haram' })] });
    const html = view(queries);
    expect(html).toContain(LEAD_ROUTE_MESSAGES.oneLink(2));
    expect(html).toContain('A link covers one piece. This line asks for 2, so make it.');
    expect(disabled(html, 'Link TAG-9001 to this line')).toBe(true);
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
