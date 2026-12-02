import { LEAD_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it, vi } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { isPrototypeRoute, screenFor } from '../registry';
import { confirmLead, LeadReview, LeadReviewScreen, LeadReviewView, markLeadNotAnOrder, runThenLeads } from './LeadReview';
import type { LeadReviewViewProps } from './LeadReview';
import { keepInput, opensReview, reviewForm } from './lead-rows';
import type { LeadDetail } from './lead-rows';
/** The session's server time is 2026-10-01T18:40Z, so the shop's today is 2 Oct 2026 (IST). */
const AT_0214_TODAY = '2026-10-01T20:44:00.000Z';
const MESSAGE =
  'Namaste, Ramesh Sharma here. Beti ki shaadi 20 Nov ko hai. Need 2 Temple Haram (Chettinad) around 80 g each and 1 Kundan choker like TAG-8841.';
const sharma = (over: Partial<LeadDetail> = {}): LeadDetail => ({
  leadId: 'LD-2026-208',
  title: 'Sharma wedding · 2 harams, 1 choker · read automatically',
  source: 'whatsapp',
  state: 'needs_glance',
  confidence: 'unsure',
  arrivedAt: AT_0214_TODAY,
  takenByName: null,
  takenAt: null,
  ageLabel: 'arrived 9 h ago',
  sla: { phase: 'late', leftH: 0, dueAt: '2026-10-02T04:44:00.000Z', label: '8 h limit passed · owner told' },
  version: 3,
  customerName: 'Ramesh Sharma',
  phone: '+91 98401 55504',
  customerId: null,
  neededBy: '2026-11-20',
  note: null,
  lostReason: null,
  slaBreachedAt: null,
  items: [
    { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000' },
    { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: '41.5900' },
  ],
  attachmentFileIds: [],
  message: MESSAGE,
  senderLabel: '+91 98401 55504',
  receivedAt: AT_0214_TODAY,
  fields: [
    { key: 'customer', label: 'Customer', value: 'Ramesh Sharma', flagged: false, check: 'sure' },
    { key: 'phone', label: 'Phone', value: '+91 98401 55504', flagged: false, check: 'sure' },
    { key: 'items', label: 'Items', value: '2 × Temple Haram (Chettinad), 1 × Kundan Choker', flagged: false, check: 'sure' },
    { key: 'weight', label: 'Weight of each haram', value: 'around 80 g', flagged: true, check: 'check this' },
    { key: 'neededBy', label: 'Needed by', value: '20 Nov', flagged: true, check: 'check this' },
  ],
  copies: null,
  ...over,
});
const unreadable = (): LeadDetail =>
  sharma({
    leadId: 'LD-2026-207',
    title: 'A photo we could not read · +91 90037 44120',
    confidence: 'unreadable',
    customerName: 'Unknown sender',
    phone: '+91 90037 44120',
    message: null,
    senderLabel: '+91 90037 44120',
    neededBy: null,
    items: [],
    attachmentFileIds: ['FILE-2026-00007'],
    fields: [{ key: 'items', label: 'What they want', value: 'Could not read', flagged: true, check: 'check this' }],
  });
const readLead = (leadId: string) => defineQuery({ op: 'readLead', input: { leadId } });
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
const screen = async (lead: LeadDetail, extra: Array<[QueryDef, ReturnType<typeof ok>]> = []) => {
  const { queries } = await cacheWith([[readLead(lead.leadId), ok({ ok: true, lead })], ...extra]);
  return renderAs('Rajesh Verma', 'staff', <LeadReviewScreen leadId={lead.leadId} />, { queries });
};
const idle = { busy: false, refusal: null, maybeNotSaved: false, onRetry: () => {} };
const view = (lead: LeadDetail, over: Partial<LeadReviewViewProps> = {}): LeadReviewViewProps => ({
  lead,
  today: '2026-10-02',
  form: reviewForm(lead),
  onChange: () => {},
  keep: idle,
  onKeep: () => {},
  notAnOrder: idle,
  onNotAnOrder: () => {},
  onBack: () => {},
  ...over,
});
const count = (html: string, text: string) => html.split(text).length - 1;
describe('lead-review (EP-29-S8)', () => {
  it('AC1: what they sent beside what the system pulled out, received 02:14 today in shop time', async () => {
    const html = await screen(sharma());
    for (const text of [
      'What they sent · from WhatsApp',
      MESSAGE,
      '— Ramesh Sharma',
      'received 02:14, today · +91 98401 55504',
      'What the system pulled out · fix anything wrong',
      'Customer',
      'Phone',
      'Wants',
      'Needed by',
      'value="2026-11-20"',
      'value="80.0000"',
      'Looks right — keep the lead',
      'Not an order',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).toContain('8 h limit passed · owner told');
  });
  it('AC2: the weight and the date carry check this, the header reads "2 fields to confirm", Customer, Phone and Wants are sure', async () => {
    const html = await screen(sharma());
    expect(html).toContain('2 fields to confirm');
    expect(count(html, '>Check this<')).toBe(1);
    expect(count(html, '>Sure<')).toBe(3);
    // The weight column of each line is flagged.
    expect(count(html, 'check this')).toBe(2);
  });
  it('AC3: an unreadable photo: "Please check", the photo from its signed link, Wants to check and the sentence', async () => {
    const links = defineQuery({ op: 'readFileLinks', input: { files: [{ fileId: 'FILE-2026-00007', size: 'thumbnail' }] } });
    const html = await screen(unreadable(), [
      [links, ok({ ok: true, links: [{ fileId: 'FILE-2026-00007', size: 'thumbnail', url: '/api/files/FILE-2026-00007/thumbnail?sig=x', expiresAt: 'x' }] })],
    ]);
    expect(html).toContain('Please check');
    expect(html).toContain('src="/api/files/FILE-2026-00007/thumbnail?sig=x"');
    expect(html).toContain('No message.');
    expect(html).toContain('The system could not read this.');
    expect(count(html, '>Check this<')).toBe(1);
  });
  it('S12 AC4: two copies read "Sent 2 times · last at 02:17"', async () => {
    const html = await screen(sharma({ copies: { count: 2, lastAt: '2026-10-01T20:47:00.000Z' } }));
    expect(html).toContain('Sent 2 times · last at 02:17');
  });
  it('another day reads the date, and the message text is escaped', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <LeadReviewView {...view(sharma({ message: '<b>hi</b>' }), { today: '2026-10-03' })} />);
    expect(html).toContain('received 02:14, 2 Oct 2026 · +91 98401 55504');
    expect(html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    expect(html).not.toContain('<b>hi</b>');
  });
  it('AC4: a lead no longer needing a glance shows the notice and offers neither keep nor Not an order', async () => {
    const html = await screen(sharma({ state: 'opened', confidence: 'clean' }));
    expect(html).toContain('This lead has already been opened. Changes here are not saved.');
    expect(html).not.toContain('Looks right — keep the lead');
    expect(html).not.toContain('Not an order');
  });
  it('AC5: an unknown lead says "That lead was not found." with Back to leads; a karigar sees no lead', async () => {
    const { queries } = await cacheWith([[readLead('LD-2026-999'), fail('not_found', 'Lead LD-2026-999 was not found.')]]);
    const html = renderAs('Rajesh Verma', 'staff', <LeadReviewScreen leadId="LD-2026-999" />, { queries });
    expect(html).toContain('That lead was not found.');
    expect(html).toContain('Back to leads');
    expect(renderAs('Rajesh Verma', 'staff', <LeadReview />)).toContain('That lead was not found.');
    const karigar = renderAs('Vijay Kumar', 'karigar', <LeadReview />);
    expect(karigar).toContain('Your role cannot see the leads.');
    expect(karigar).not.toContain('What they sent');
  });
  it('is a wired screen, no longer a prototype one', () => {
    expect(screenFor('lead-review')).toBe(LeadReview);
    expect(isPrototypeRoute('lead-review')).toBe(false);
  });
});
describe('keep and Not an order (EP-29-S9, S10)', () => {
  it('S9 AC1: keep sends the patch at the version read, the reads are refreshed and the screen goes to leads', async () => {
    const lead = sharma();
    const { queries, fake } = await cacheWith([[readLead(lead.leadId), ok({ ok: true, lead })]]);
    fake.on('confirmLead', () => ok({ ok: true, lead: { leadId: lead.leadId, state: 'opened', confidence: 'clean', version: 4 } }));
    const controller = createActionController({ def: confirmLead, api: fake.api, queries, newKey: () => 'k1' });
    const go = vi.fn();
    await runThenLeads(controller.run, keepInput(lead, { ...reviewForm(lead), neededBy: '2026-11-18' }), go);
    expect(fake.callsOf('confirmLead')[0]?.input).toEqual({
      leadId: 'LD-2026-208',
      version: 3,
      customerName: 'Ramesh Sharma',
      phone: '+91 98401 55504',
      neededBy: '2026-11-18',
      items: [
        { name: 'Temple Haram', style: 'Chettinad', qty: 2, approxWeightG: '80.0000' },
        { name: 'Kundan Choker', style: 'Kundan', qty: 1, approxWeightG: '41.5900' },
      ],
    });
    expect(go).toHaveBeenCalledWith('leads');
    await flush();
    expect(fake.callsOf('readLead')).toHaveLength(2);
    expect(confirmLead.affects?.(keepInput(lead, reviewForm(lead)), undefined).map((r) => r.op)).toEqual(['listLeads', 'readLead', 'readLateLeads']);
  });
  it('S9 AC3: a refusal shows the server sentence beside the buttons and stays on the screen', async () => {
    for (const sentence of [LEAD_MESSAGES.nameRequired, LEAD_MESSAGES.keepItemRequired, LEAD_MESSAGES.keepNeededByDate]) {
      const fake = fakeApi();
      const clock = fakeTimers();
      const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
      fake.on('confirmLead', () => fail('rule_refused', sentence));
      const controller = createActionController({ def: confirmLead, api: fake.api, queries, newKey: () => 'k1' });
      const go = vi.fn();
      const lead = sharma();
      await runThenLeads(controller.run, keepInput(lead, { ...reviewForm(lead), customerName: ' ' }), go);
      expect(go).not.toHaveBeenCalled();
      const refusal = controller.getSnapshot().refusal;
      const html = renderAs('Rajesh Verma', 'staff', <LeadReviewView {...view(lead, { keep: { ...idle, refusal } })} />);
      expect(html).toContain(sentence);
      expect(html).toContain('value="+91 98401 55504"');
    }
  });
  it('S10 AC1: Not an order sends the lead id and goes to leads', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('markLeadNotAnOrder', () => ok({ ok: true }));
    const controller = createActionController({ def: markLeadNotAnOrder, api: fake.api, queries, newKey: () => 'k1' });
    const go = vi.fn();
    await runThenLeads(controller.run, { leadId: 'LD-2026-207' }, go);
    expect(fake.callsOf('markLeadNotAnOrder')[0]?.input).toEqual({ leadId: 'LD-2026-207' });
    expect(go).toHaveBeenCalledWith('leads');
  });
  it('blank lines are dropped and an empty date goes as null', () => {
    const lead = unreadable();
    const input = keepInput(lead, { ...reviewForm(lead), rows: [...reviewForm(lead).rows] });
    expect(input).toMatchObject({ leadId: 'LD-2026-207', items: [], neededBy: null, customerName: 'Unknown sender' });
  });
});
describe('inbox rows (EP-29-S8)', () => {
  it('a needs-a-glance row opens lead-review; any other row opens the drawer', () => {
    expect(opensReview({ state: 'needs_glance' })).toBe(true);
    for (const state of ['opened', 'being_worked', 'converted', 'lost'] as const) expect(opensReview({ state })).toBe(false);
  });
});
