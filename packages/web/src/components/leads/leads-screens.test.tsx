import { LEAD_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { line, record, row as memoRow } from '../approvals/approval-test-support';
import { approvalQuery } from '../approvals/approval-queries';
import { blankRow } from './ItemsEditor';
import { leadApprovalsQuery } from './LeadApprovals';
import { createLead, KnownCustomer, LeadCreate, LeadCreateView } from './LeadCreate';
import type { LeadCreateViewProps } from './LeadCreate';
import { LeadBody, LeadDrawer, MarkLostForm, markLeadLost, startWorkingLead } from './LeadDrawer';
import { Inbox, LeadInbox } from './LeadInbox';
import { leadFormInput, leadRefusal } from './lead-rows';
import type { LeadDetail, LeadRow } from './lead-rows';
const glanceTab = defineQuery({ op: 'listLeads', input: { tab: 'all', order: 'newest' } });
const counts = { glance: 3, worked: 4, all: 11 };
const row = (over: Partial<LeadRow>): LeadRow => ({
  leadId: 'LD-2026-207',
  title: 'Mrs Iyer · 1 × Temple Haram',
  source: 'whatsapp',
  state: 'needs_glance',
  confidence: 'clean',
  arrivedAt: '2026-11-21T00:00:00.000Z',
  takenByName: null,
  takenAt: null,
  ageLabel: 'arrived 11 h ago',
  sla: { phase: 'late', leftH: 0, dueAt: '2026-11-21T08:00:00.000Z', label: '8 h limit passed · owner told' },
  version: 1,
  ...over,
});
const seedGlance: LeadRow[] = [
  row({}),
  row({ leadId: 'LD-2026-208', ageLabel: 'arrived 9 h ago', sla: { phase: 'late', leftH: 0, dueAt: '2026-11-21T10:00:00.000Z', label: '8 h limit passed · staff told' } }),
  row({ leadId: 'LD-2026-209', source: 'email', ageLabel: 'arrived 2 h ago', sla: { phase: 'running', leftH: 6, dueAt: '2026-11-21T17:00:00.000Z', label: 'within time · 6 h left' } }),
];
const page = (items: LeadRow[], over: { nextCursor?: string | null; counts?: typeof counts } = {}) =>
  ok({ ok: true, items, nextCursor: over.nextCursor ?? null, pageSize: 50, counts: over.counts ?? counts });
/** A cache whose first read of each `def` has been answered before the screen renders. */
async function cacheWith(answers: Array<[QueryDef, ReturnType<typeof ok>]>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [def, answer] of answers) {
    fake.on(def.op, (input) => (JSON.stringify(input) === JSON.stringify(def.input) ? answer : fail('not_found', 'not seeded')));
    queries.subscribe(def, () => {});
  }
  await flush();
  return { queries, fake };
}
const detail = (over: Partial<LeadDetail> = {}): LeadDetail => ({
  ...row({ leadId: 'LD-2026-214', title: 'Mrs Nair · 2 × Temple Haram, 1 × Kundan Choker', source: 'counter', state: 'opened' }),
  ageLabel: 'taken just now by Rajesh',
  sla: { phase: 'running', leftH: 8, dueAt: '2026-11-21T19:00:00.000Z', label: 'within time · 8 h left' },
  customerName: 'Mrs Nair',
  phone: '+919840155505',
  customerId: 'CU-005',
  neededBy: '2026-12-10',
  note: null,
  lostReason: null,
  slaBreachedAt: null,
  items: [
    { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '45.5000' },
    { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: null },
  ],
  attachmentFileIds: [],
  message: null,
  senderLabel: null,
  receivedAt: null,
  fields: [],
  copies: null,
  ...over,
});
const readLead = (leadId = 'LD-2026-214') => defineQuery({ op: 'readLead', input: { leadId } });
describe('leads inbox (EP-28-S6, S7)', () => {
  it('while the read is pending staff see loading and no empty sentence', () => {
    const html = renderAs('Rajesh Verma', 'staff', <LeadInbox />);
    expect(html).toContain('Loading the leads…');
    expect(html).toContain('Add a lead by hand');
    expect(html).not.toContain('Nothing here.');
  });
  it('S7 AC1: one Show list carries the server counts and starts on All leads', async () => {
    const { queries } = await cacheWith([[glanceTab, page(seedGlance)]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries });
    for (const text of ['Needs me now (3)', 'Being worked (4)', 'Done (4)', 'From WhatsApp', 'From email', 'At the counter']) expect(html).toContain(text);
    expect(html).toMatch(/<option value="all" selected="">All leads \(11\)</);
    expect(html).not.toContain('role="tab"');
  });
  it('S6 AC1, AC3: rows in server order with the source and one label each', async () => {
    const { queries } = await cacheWith([[glanceTab, page(seedGlance)]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries });
    for (const text of ['WhatsApp', 'Email', '>Late<', 'title="8 h limit passed · owner told"']) expect(html).toContain(text);
    expect(html.indexOf('LD-2026-207')).toBeLessThan(html.indexOf('LD-2026-208'));
    expect(html.indexOf('LD-2026-208')).toBeLessThan(html.indexOf('LD-2026-209'));
  });
  it('S6 AC2: a counter lead being worked shows Counter, who took it and "Being worked"', async () => {
    const worked = row({
      leadId: 'LD-2026-210',
      source: 'counter',
      state: 'being_worked',
      takenByName: 'Rajesh Verma',
      ageLabel: 'taken 40 min ago by Rajesh',
      sla: { phase: 'met', leftH: 0, dueAt: '2026-11-21T08:00:00.000Z', label: 'met' },
    });
    const { queries } = await cacheWith([[glanceTab, page([worked])]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries });
    for (const text of ['Counter · Rajesh', '>Being worked<']) expect(html).toContain(text);
    expect(html).not.toContain('>met<');
  });
  it('EP-34-S9 AC5: opened with a broadcast, the inbox asks the server for that broadcast\'s leads and shows a removable chip', async () => {
    const forBroadcast = defineQuery({ op: 'listLeads', input: { tab: 'all', order: 'newest', broadcastId: 'BC-2026-0001' } });
    const { queries, fake } = await cacheWith([[forBroadcast, page([seedGlance[0]], { counts: { glance: 1, worked: 0, all: 1 } })]]);
    const html = renderAs('Rajesh Verma', 'staff', <Inbox broadcastId="BC-2026-0001" />, { queries });
    expect(html).toContain('Replies to BC-2026-0001');
    expect(html).toContain('aria-label="Show all leads"');
    expect(html).toContain('LD-2026-207');
    expect(html).not.toContain('LD-2026-208');
    expect(fake.callsOf('listLeads').every((c) => (c.input as { broadcastId?: string }).broadcastId === 'BC-2026-0001')).toBe(true);
    const plain = await cacheWith([[glanceTab, page(seedGlance)]]);
    expect(renderAs('Rajesh Verma', 'staff', <Inbox />, { queries: plain.queries })).not.toContain('Replies to');
  });
  it('S6 AC4: a first page with more behind it offers Load more', async () => {
    const { queries } = await cacheWith([[glanceTab, page(seedGlance, { nextCursor: 'next' })]]);
    expect(renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries })).toContain('Load more');
  });
  it('an unreachable server says the leads could not be loaded and offers Try again', async () => {
    const { queries } = await cacheWith([[glanceTab, networkFail()]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries });
    expect(html).toContain('Try again');
    expect(html).not.toContain('Nothing here.');
  });
  it('S6 AC5: a karigar session sees no list and no add button', () => {
    const html = renderAs('Vijay Kumar', 'karigar', <LeadInbox />);
    expect(html).toContain('Your role cannot see the leads.');
    expect(html).not.toContain('Add a lead by hand');
    expect(html).not.toContain('Loading the leads');
  });
  describe('the simple newest-first page (UX revamp)', () => {
    // The session clock reads 2026-10-01T18:40Z.
    const clock = () => Date.parse('2026-10-01T18:40:00.000Z');
    const at = (iso: string) => ({ arrivedAt: iso });
    const render = async (items: LeadRow[], over: { counts?: typeof counts; nextCursor?: string | null } = {}) => {
      const { queries, fake } = await cacheWith([[glanceTab, page(items, over)]]);
      return { html: renderAs('Rajesh Verma', 'staff', <LeadInbox />, { queries, nowFn: clock }), fake };
    };
    const fresh = row({ leadId: 'LD-2026-301', title: 'Mrs Rao · 1 × Mango Mala', ...at('2026-10-01T18:35:00.000Z'), sla: { phase: 'running', leftH: 8, dueAt: '2026-10-02T02:35:00.000Z', label: 'within time · 8 h left' } });
    const late = row({ leadId: 'LD-2026-302', title: 'Mr Shah · ring', ...at('2026-10-01T10:00:00.000Z'), sla: { phase: 'late', leftH: 0, dueAt: '2026-10-01T18:00:00.000Z', label: '8 h limit passed · owner told' } });
    it('asks the server for every lead, newest first, for the page and the counts', async () => {
      const { fake } = await render([fresh]);
      const calls = fake.callsOf('listLeads');
      expect(calls.length).toBeGreaterThan(0);
      expect(calls.every((c) => JSON.stringify(c.input).includes('"order":"newest"') && (c.input as { tab: string }).tab === 'all')).toBe(true);
    });
    it('a row shows its title, one label, a short age with the source, and one button', async () => {
      const { html } = await render([fresh, late]);
      expect(html).toContain('Mrs Rao · 1 × Mango Mala');
      expect(html).toContain('>New<');
      expect(html).toContain('5 min ago · WhatsApp');
      expect(html).toContain('>Late<');
      expect(html).toContain('8 h ago · WhatsApp');
      expect(html).not.toContain('Next:');
      expect(html).not.toContain('within time · 8 h left');
      expect(html).not.toContain('>Details<');
      expect(html.indexOf('LD-2026-301')).toBeLessThan(html.indexOf('LD-2026-302'));
    });
    it('each state shows its label and button word', async () => {
      const cases: Array<[Partial<LeadRow>, string, string]> = [
        [{ confidence: 'unreadable' }, '>Please check<', '>Read<'],
        [{ confidence: 'unsure' }, '>Check fields<', '>Check<'],
        [{ confidence: 'clean' }, '>New<', '>Open<'],
        [{ state: 'opened' }, '>Opened<', '>Open<'],
        [{ state: 'being_worked' }, '>Being worked<', '>Open<'],
        [{ state: 'converted' }, '>Done<', '>View<'],
        [{ state: 'lost' }, '>Lost<', '>View<'],
      ];
      for (const [over, chip, label] of cases) {
        const { html } = await render([row({ sla: null, ...over, ...at('2026-10-01T18:35:00.000Z') })]);
        expect(html, chip).toContain(chip);
        expect(html, label).toContain(label);
      }
    });
    it('the gold button is for leads that need a look or are late; the rest are quiet', async () => {
      const quiet = row({ leadId: 'LD-2026-304', state: 'being_worked', sla: null, ...at('2026-10-01T18:35:00.000Z') });
      const card = (h: string) => h.slice(h.indexOf('<article'), h.indexOf('</article>'));
      expect(card((await render([quiet])).html)).not.toContain('bg-gold text-ink');
      expect(card((await render([fresh])).html)).toContain('bg-gold text-ink');
    });
    it('a shop with no leads says so and offers the add button', async () => {
      const { html } = await render([], { counts: { glance: 0, worked: 0, all: 0 } });
      expect(html).toContain('No leads yet. Messages that arrive by WhatsApp or email appear here.');
      expect(html.match(/Add a lead by hand/g)).toHaveLength(2);
    });
    it('has one search box and one Show drop-down, no tabs and no other filters', async () => {
      const { html } = await render([fresh]);
      expect(html).toContain('Search name or item');
      expect(html.match(/<select/g)).toHaveLength(1);
      expect(html).toContain('aria-label="Show"');
      expect(html).not.toContain('Newest first</option>');
    });
    it('with more pages behind, Load more is offered', async () => {
      expect((await render([fresh], { nextCursor: 'next' })).html).toContain('Load more');
    });
    it('"How leads arrive" is closed and keeps the explanation text', async () => {
      const { html } = await render([fresh]);
      const title = html.indexOf('How leads arrive');
      expect(title).toBeGreaterThan(0);
      expect(html.slice(html.lastIndexOf('<details', title), title)).not.toContain(' open');
      expect(html).toContain('A message we cannot read still becomes a lead');
    });
  });
});
describe('lead drawer (EP-28-S3 AC5, S4 AC4, S10, S11)', () => {
  it('while the read is pending the drawer says it is loading', () => {
    expect(renderAs('Rajesh Verma', 'staff', <LeadDrawer leadId="LD-2026-214" onClose={() => {}} />)).toContain('Loading the lead…');
  });
  it('S3 AC5: each line shows name, style, quantity and the weight to 4 decimals; the title lists them', async () => {
    const { queries } = await cacheWith([[readLead(), ok({ ok: true, lead: detail() })]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadDrawer leadId="LD-2026-214" onClose={() => {}} />, { queries });
    for (const text of ['Mrs Nair · 2 × Temple Haram, 1 × Kundan Choker', '2 × Temple Haram', 'Chettinad', '45.5000 g', '1 × Kundan Choker', 'within time · 8 h left', 'Known customer CU-005', '+91 98401 55505']) {
      expect(html).toContain(text);
    }
    expect(html.match(/ g each/g)).toHaveLength(1);
  });
  it('S10: an opened lead offers Start working and Mark lost', async () => {
    const { queries } = await cacheWith([[readLead(), ok({ ok: true, lead: detail() })]]);
    const html = renderAs('Deepak Rao', 'staff', <LeadDrawer leadId="LD-2026-214" onClose={() => {}} />, { queries });
    expect(html).toContain('Start working');
    expect(html).toContain('Mark lost');
  });
  it('S10 AC2: a lead that needs a glance shows the sentence and no Start working', () => {
    const html = renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ leadId: 'LD-2026-208', state: 'needs_glance' })} />);
    expect(html).toContain(LEAD_MESSAGES.notGlanced);
    expect(html).toContain('Check and keep this lead first.');
    expect(html).not.toContain('Start working');
  });
  it('S10 AC1, AC5: a lead being worked shows who took it, "being worked" and no late label', () => {
    const lead = detail({ state: 'being_worked', ageLabel: 'taken just now by Deepak', sla: { phase: 'met', leftH: 0, dueAt: '2026-11-21T08:00:00.000Z', label: 'met' }, slaBreachedAt: '2026-11-21T08:00:00.000Z' });
    const body = renderAs('Deepak Rao', 'staff', <LeadBody lead={lead} />);
    expect(body).toContain('being worked');
    expect(body).not.toContain('Start working');
    expect(body).not.toContain('limit passed');
  });
  it('EP-30: a lead that is opened, being worked or converted offers its routing screen in the words for its state; one that needs a glance or is lost does not', () => {
    const wording = { opened: 'Convert this lead', being_worked: 'Continue converting', converted: 'View routing' } as const;
    for (const state of ['opened', 'being_worked', 'converted'] as const) {
      const html = renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state })} />);
      expect(html, state).toContain(wording[state]);
    }
    // A converted lead is never asked to be converted again.
    expect(renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state: 'converted' })} />)).not.toContain('Convert this lead');
    for (const state of ['needs_glance', 'lost'] as const) {
      const html = renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state })} />);
      for (const words of Object.values(wording)) expect(html, state).not.toContain(words);
    }
  });
  it('a converted or lost lead offers neither action and a lost one shows its reason', () => {
    expect(renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state: 'converted' })} />)).not.toContain('Mark lost');
    const lost = renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state: 'lost', lostReason: 'bought elsewhere' })} />);
    expect(lost).not.toContain('Mark lost');
    expect(lost).toContain('bought elsewhere');
  });
  it('S4 AC4: a photo loads through the signed link from readFileLinks', async () => {
    const links = defineQuery({ op: 'readFileLinks', input: { files: [{ fileId: 'FILE-2026-00001', size: 'thumbnail' }] } });
    const { queries } = await cacheWith([
      [readLead(), ok({ ok: true, lead: detail({ attachmentFileIds: ['FILE-2026-00001'] }) })],
      [links, ok({ ok: true, links: [{ fileId: 'FILE-2026-00001', size: 'thumbnail', url: '/api/files/FILE-2026-00001/thumbnail?exp=1&amp;sig=x', expiresAt: '2026-11-21T12:00:00.000Z' }] })],
    ]);
    const html = renderAs('Deepak Rao', 'staff', <LeadDrawer leadId="LD-2026-214" onClose={() => {}} />, { queries });
    expect(html).toContain('src="/api/files/FILE-2026-00001/thumbnail?exp=1');
    expect(html).toContain('What the customer showed, attached to the lead');
  });
  it('S11 AC3: an empty reason is refused with the server sentence, shown under Mark lost with the reason kept', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('markLeadLost', () => fail('rule_refused', LEAD_MESSAGES.reasonRequired));
    const controller = createActionController({ def: markLeadLost, api: fake.api, queries, newKey: () => 'k1' });
    expect(await controller.run({ leadId: 'LD-2026-213', reason: '  ' })).toMatchObject({ ok: false, code: 'rule_refused' });
    const refusal = controller.getSnapshot().refusal;
    const html = renderAs(
      'Rajesh Verma',
      'staff',
      <MarkLostForm reason="  " onReason={() => {}} onSubmit={() => {}} busy={false} refusal={refusal} maybeNotSaved={false} onRetry={() => {}} />,
    );
    expect(html).toContain('Say why the lead was lost.');
    expect(html).toContain('value="  "');
  });
  it('after start working, the inbox, the drawer, the badges and the late list are read again', async () => {
    const { queries, fake } = await cacheWith([
      [glanceTab, page(seedGlance)],
      [readLead('LD-2026-213'), ok({ ok: true, lead: detail({ leadId: 'LD-2026-213' }) })],
    ]);
    fake.on('startWorkingLead', () => ok({ ok: true, lead: { leadId: 'LD-2026-213', state: 'being_worked', takenByName: 'Deepak Rao', takenAt: '2026-11-21T11:00:00.000Z', version: 2 } }));
    const controller = createActionController({ def: startWorkingLead, api: fake.api, queries, newKey: () => 'k1' });
    expect(await controller.run({ leadId: 'LD-2026-213' })).toMatchObject({ ok: true });
    await flush();
    expect(fake.callsOf('listLeads')).toHaveLength(2);
    expect(fake.callsOf('readLead')).toHaveLength(2);
    expect(startWorkingLead.affects?.({ leadId: 'x' }, undefined).map((r) => r.op)).toEqual(['listLeads', 'readLead', 'readRailBadges', 'readLateLeads', 'readLeadRouting']);
  });
});
const view = (over: Partial<LeadCreateViewProps> = {}): LeadCreateViewProps => ({
  form: { customerName: '', phone: '', rows: [blankRow()], note: '', neededBy: '' },
  onChange: () => {},
  matchPhone: '',
  onPhoneBlur: () => {},
  onMatch: () => {},
  hours: 8,
  photo: { status: 'none' },
  onPick: () => {},
  onRemovePhoto: () => {},
  place: { rows: {} },
  busy: false,
  maybeNotSaved: false,
  onRetry: () => {},
  onSubmit: () => {},
  onCancel: () => {},
  ...over,
});
describe('add a lead by hand (EP-28-S2 to S5)', () => {
  it('shows the fields, the photo picker and the shop lead timer; no name list', () => {
    const html = renderAs('Rajesh Verma', 'staff', <LeadCreate />);
    for (const text of ['Who is it?', 'Phone', 'What do they want?', 'Item', 'Style', 'How many', 'About, each (g)', 'Attach a photo (optional)', 'Add a picture', 'Anything else they said', 'Needed by (if they said)', 'This becomes a lead straight away', 'Create the lead', 'Cancel']) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('datalist');
    expect(html).not.toContain('known customer');
    expect(renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view()} />)).toContain('starts the same 8-hour clock');
  });
  it('a karigar session sees the sentence and no form', () => {
    const html = renderAs('Vijay Kumar', 'karigar', <LeadCreate />);
    expect(html).toContain('Your role cannot add leads.');
    expect(html).not.toContain('Create the lead');
  });
  it('S3: weights go as the typed decimal string, blank rows are dropped, an empty date is null', () => {
    const rows = [
      { ...blankRow(), name: 'Temple Haram', style: 'Chettinad', qty: '2', weight: '45.5' },
      blankRow(),
      { ...blankRow(), name: 'Kundan Choker', qty: '1' },
    ];
    const { input, rowKeys } = leadFormInput({ customerName: 'Mrs Nair', phone: '98401 55505', rows, note: '', neededBy: '' }, []);
    expect(input.items).toEqual([
      { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '45.5' },
      { name: 'Kundan Choker', qty: 1, approxWeightG: null },
    ]);
    expect(input.neededBy).toBeNull();
    expect(input).not.toHaveProperty('attachmentFileIds');
    expect(rowKeys).toEqual([rows[0]?.key, rows[2]?.key]);
  });
  it('S2 AC2, AC3: the server sentences for no name and no item show beside the button with the values kept', async () => {
    for (const sentence of [LEAD_MESSAGES.nameRequired, LEAD_MESSAGES.itemRequired]) {
      const fake = fakeApi();
      const clock = fakeTimers();
      const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
      fake.on('createLead', () => fail('rule_refused', sentence));
      const controller = createActionController({ def: createLead, api: fake.api, queries, newKey: () => 'k1' });
      await controller.run({ customerName: ' ', items: [] });
      const place = leadRefusal(controller.getSnapshot().refusal, []);
      expect(place).toEqual({ rows: {}, notice: sentence });
      const html = renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ place, form: { ...view().form, phone: '98401 55505', note: 'Likes green meena' } })} />);
      expect(html).toContain(sentence);
      expect(html).toContain('value="98401 55505"');
      expect(html).toContain('Likes green meena');
    }
    expect(LEAD_MESSAGES.nameRequired).toBe('Add the customer name.');
    expect(LEAD_MESSAGES.itemRequired).toBe('Add at least one item.');
  });
  it('S3 AC3, AC4 and S2 AC4: a field refusal lands on that row or field', () => {
    const rows = [{ ...blankRow(), name: 'Temple Haram', qty: '1.5' }];
    const place = leadRefusal({ code: 'validation', message: 'Enter a whole number.', field: 'items.0.qty' }, [rows[0]?.key ?? '']);
    expect(place.rows).toEqual({ [`${rows[0]?.key}.qty`]: 'Enter a whole number.' });
    const html = renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ form: { ...view().form, rows }, place })} />);
    expect(html).toContain('Enter a whole number.');
    expect(html).toContain('value="1.5"');
    expect(leadRefusal({ code: 'validation', message: 'w', field: 'items.0.approxWeightG' }, ['a']).rows).toEqual({ 'a.weight': 'w' });
    const date = leadRefusal({ code: 'validation', message: LEAD_MESSAGES.neededByDate, field: 'neededBy' }, []);
    expect(renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ place: date })} />)).toContain(LEAD_MESSAGES.neededByDate);
  });
  it('S4 AC3: an EP-09 upload refusal is shown under the picker and the other values stay', () => {
    const sentence = 'This file is too large. Pick a photo under 10 MB.';
    const form = { customerName: 'Mrs Nair', phone: '98401 55505', rows: [{ ...blankRow(), name: 'Polki Choker' }], note: 'Window piece', neededBy: '2026-12-10' };
    const html = renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ form, photo: { status: 'refused', message: sentence } })} />);
    for (const text of [sentence, 'value="Mrs Nair"', 'value="98401 55505"', 'value="Polki Choker"', 'Window piece', 'value="2026-12-10"', 'Add a picture']) expect(html).toContain(text);
  });
  it('S4 AC1: an uploaded photo shows its thumbnail on the form and is sent with the lead', async () => {
    const links = defineQuery({ op: 'readFileLinks', input: { files: [{ fileId: 'FILE-2026-00009', size: 'thumbnail' }] } });
    const { queries } = await cacheWith([[links, ok({ ok: true, links: [{ fileId: 'FILE-2026-00009', size: 'thumbnail', url: '/api/files/FILE-2026-00009/thumbnail', expiresAt: 'x' }] })]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ photo: { status: 'uploaded', fileId: 'FILE-2026-00009' } })} />, { queries });
    expect(html).toContain('src="/api/files/FILE-2026-00009/thumbnail"');
    expect(html).toContain('Remove the picture');
    expect(leadFormInput(view().form, ['FILE-2026-00009']).input.attachmentFileIds).toEqual(['FILE-2026-00009']);
    expect(leadRefusal({ code: 'validation', message: LEAD_MESSAGES.attachmentNotFree, field: 'attachmentFileIds' }, [])).toEqual({ rows: {}, photo: LEAD_MESSAGES.attachmentNotFree });
  });
  it('S5 AC1: a phone held by a customer shows "known customer" with their name', async () => {
    const find = defineQuery({ op: 'findCustomerByPhone', input: { phone: '98401 55505' } });
    const { queries } = await cacheWith([[find, ok({ ok: true, customer: { id: 'CU-005', name: 'Mrs Nair', city: 'Chennai', group: 'Regular' } })]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadCreateView {...view({ matchPhone: '98401 55505', form: { ...view().form, customerName: 'Mrs Nair', phone: '98401 55505' } })} />, { queries });
    expect(html).toContain('known customer · Mrs Nair');
  });
  it('S5 AC2: a phone nobody holds shows no label', async () => {
    const find = defineQuery({ op: 'findCustomerByPhone', input: { phone: '+91 98451 20034' } });
    const { queries } = await cacheWith([[find, ok({ ok: true, customer: null })]]);
    expect(renderAs('Rajesh Verma', 'staff', <KnownCustomer phone="+91 98451 20034" onMatch={() => {}} />, { queries })).toBe('');
  });
  it('S5 AC3: fewer than 10 digits asks nothing and shows no label', async () => {
    const { queries, fake } = await cacheWith([]);
    expect(renderAs('Rajesh Verma', 'staff', <KnownCustomer phone="" onMatch={() => {}} />, { queries })).toBe('');
    await flush();
    expect(fake.callsOf('findCustomerByPhone')).toHaveLength(0);
  });
  it('S2 AC1: after the lead is stored the inbox and the badges are read again', async () => {
    const { queries, fake } = await cacheWith([[glanceTab, page(seedGlance)]]);
    fake.on('createLead', () => ok({ ok: true, id: 'LD-2026-214' }));
    const controller = createActionController({ def: createLead, api: fake.api, queries, newKey: () => 'k1' });
    const answer = await controller.run({ customerName: 'Mrs Nair', phone: '+91 98401 55505', items: [{ name: 'Polki Choker', qty: 1 }] });
    expect(answer).toMatchObject({ ok: true, data: { id: 'LD-2026-214' } });
    await flush();
    expect(fake.callsOf('listLeads')).toHaveLength(2);
    expect(fake.callsOf('createLead')[0]?.opts).toMatchObject({ idempotencyKey: 'k1' });
  });
});

describe('lead drawer: On approval (FEAT-005)', () => {
  const LEAD = 'LD-2026-214';
  const drawer = (queries: Awaited<ReturnType<typeof cacheWith>>['queries'], role: 'staff' | 'owner' = 'staff') =>
    renderAs('Rajesh Verma', role, <LeadDrawer leadId={LEAD} onClose={() => {}} />, { queries });
  const closedMemo = memoRow('APR-2026-004', { leadId: LEAD, status: 'closed', state: 'closed', label: 'Closed', daysLeft: 0, pieceCount: 3, settledCount: 3 });
  const closedRecord = record({
    id: 'APR-2026-004',
    leadId: LEAD,
    status: 'closed',
    state: 'closed',
    lines: [
      line(1, { status: 'returned', returnedAt: '2026-10-05T05:00:00.000Z' }),
      line(2, { status: 'returned', returnedAt: '2026-10-06T05:00:00.000Z' }),
      line(3, { status: 'sold', soldOn: 'SO-2026-020' }),
    ],
  });
  it('an opened lead offers Send on approval; one that needs a glance or is lost does not', () => {
    expect(renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state: 'opened' })} />)).toContain('Send on approval');
    expect(renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state: 'being_worked' })} />)).toContain('Send on approval');
    for (const state of ['needs_glance', 'lost'] as const) {
      expect(renderAs('Rajesh Verma', 'staff', <LeadBody lead={detail({ state })} />), state).not.toContain('Send on approval');
    }
  });
  it('a lead with no memo has no On approval section', async () => {
    const { queries } = await cacheWith([
      [readLead(), ok({ ok: true, lead: detail() })],
      [leadApprovalsQuery(LEAD), ok({ ok: true, items: [], nextCursor: null, pageSize: 25 })],
    ]);
    expect(drawer(queries)).not.toContain('On approval');
  });
  it('a memo shows its code, due date, status, steps and the outcome counts', async () => {
    const { queries } = await cacheWith([
      [readLead(), ok({ ok: true, lead: detail() })],
      [leadApprovalsQuery(LEAD), ok({ ok: true, items: [closedMemo, memoRow('APR-2026-005', { leadId: LEAD, pieceCount: 2, settledCount: 1 })], nextCursor: null, pageSize: 25 })],
      [approvalQuery('APR-2026-004'), ok({ ok: true, approval: closedRecord })],
    ]);
    const html = drawer(queries);
    expect(html).toContain('On approval');
    expect(html).toContain('APR-2026-004');
    expect(html).toContain('Due 8 Oct 2026');
    expect(html).toContain('Closed');
    expect(html).toContain('Sent on approval');
    expect(html).toContain('Pieces coming back (3 of 3 settled)');
    expect(html).toContain('Returned 2 · Sold 1');
    expect(html).toContain('APR-2026-005');
    expect(html).toContain('Pieces coming back (1 of 2 settled)');
    expect(html).toContain('Out · 7 days left');
  });
});
