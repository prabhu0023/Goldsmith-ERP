import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { CustomerTermsSection } from './CustomerTermsSection';
import {
  hasTermsErrors,
  readCustomerTermsQuery,
  setCustomerTermsAction,
  termsFormErrors,
  termsFormFrom,
  termsInput,
} from './customer-terms-queries';
import type { CustomerTerms } from './customer-terms-queries';
const terms: CustomerTerms = {
  ok: true,
  addOns: [
    { categoryId: 'CAT-001', name: 'Semi Nakas', addOn: '7.4', retired: false },
    { categoryId: 'CAT-002', name: 'Deep Nakas', addOn: null, retired: false },
    { categoryId: 'CAT-003', name: 'Old Nakas', addOn: '-2.5', retired: true },
  ],
  stoneRates: [
    { inclusionTypeId: 'INC-001', name: 'Pearl', ratePerGram: '500.00', retired: false },
    { inclusionTypeId: 'INC-002', name: 'Ruby', ratePerGram: null, retired: false },
  ],
};
async function cacheWith(answer: ReturnType<typeof ok>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readCustomerTerms', () => answer);
  queries.subscribe(readCustomerTermsQuery('CU-001'), () => {});
  await flush();
  return queries;
}
const section = (name: string, role: 'owner' | 'staff', queries: Awaited<ReturnType<typeof cacheWith>>, teams?: Array<'sales' | 'finance' | 'order_tagging'>) =>
  renderAs(name, role, <CustomerTermsSection customerId="CU-001" />, { queries, teams });
describe('Touch and stone terms section', () => {
  it('while the read is pending it says it is loading', () => {
    expect(renderAs('Rajesh Verma', 'staff', <CustomerTermsSection customerId="CU-001" />)).toContain('Loading the touch and stone terms…');
  });
  it('the owner and a finance staff member get a box per category and per stone type, filled with the figure, and a Save button', async () => {
    const queries = await cacheWith(ok(terms));
    for (const html of [section('Sanjay Seth', 'owner', queries), section('Rajesh Verma', 'staff', queries), section('Fiona', 'staff', queries, ['finance'])]) {
      for (const text of ['Semi Nakas', 'Deep Nakas', 'Old Nakas (retired)', 'Pearl', 'Ruby', 'touch points', 'rupees per gram', 'value="7.4"', 'value="-2.5"', 'value="500.00"', 'Save terms']) {
        expect(html, text).toContain(text);
      }
      expect(html.match(/<input/g)).toHaveLength(5);
    }
  });
  it('a staff member outside the finance team sees the figures read-only: no box, no Save button, "Not set" where there is none', async () => {
    const queries = await cacheWith(ok(terms));
    for (const html of [section('Sam', 'staff', queries, ['sales']), section('Pat', 'staff', queries, [])]) {
      expect(html).toContain('7.4 points');
      expect(html).toContain('500.00 rupees per gram');
      expect(html).toContain('Not set');
      expect(html).toContain('Only the owner and the finance team can change these.');
      expect(html).not.toContain('<input');
      expect(html).not.toContain('Save terms');
    }
  });
  it('shows no currency sign, "Rs" or "INR"', async () => {
    const queries = await cacheWith(ok(terms));
    for (const html of [section('Sanjay Seth', 'owner', queries), section('Sam', 'staff', queries, ['sales'])]) {
      expect(html).not.toMatch(/₹|\bRs\b|INR/);
    }
  });
});
describe('terms form helpers', () => {
  it('fills a blank box where there is no figure', () => {
    expect(termsFormFrom(terms)).toEqual({
      addOns: { 'CAT-001': '7.4', 'CAT-002': '', 'CAT-003': '-2.5' },
      stoneRates: { 'INC-001': '500.00', 'INC-002': '' },
    });
  });
  it('names every box that is typed but not a figure, and leaves blank boxes alone', () => {
    const errors = termsFormErrors({ addOns: { 'CAT-001': '7.123', 'CAT-002': '', 'CAT-003': '2' }, stoneRates: { 'INC-001': '-5', 'INC-002': ' ' } });
    expect(Object.keys(errors.addOns)).toEqual(['CAT-001']);
    expect(Object.keys(errors.stoneRates)).toEqual(['INC-001']);
    expect(hasTermsErrors(errors)).toBe(true);
    expect(hasTermsErrors(termsFormErrors(termsFormFrom(terms)))).toBe(false);
  });
  it('sends only the boxes with something typed, trimmed', () => {
    expect(termsInput('CU-001', { addOns: { 'CAT-001': ' 7.4 ', 'CAT-002': '' }, stoneRates: { 'INC-001': '500', 'INC-002': '  ' } })).toEqual({
      customerId: 'CU-001',
      addOns: [{ categoryId: 'CAT-001', addOn: '7.4' }],
      stoneRates: [{ inclusionTypeId: 'INC-001', ratePerGram: '500' }],
    });
  });
});
describe('saving terms, with the real setCustomerTerms action', () => {
  async function setup() {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readCustomerTerms', () => ok(terms));
    fake.on('readCustomer', () => ok({ ok: true }));
    queries.subscribe(readCustomerTermsQuery('CU-001'), () => {});
    queries.subscribe(defineQuery({ op: 'readCustomer', input: { customerId: 'CU-001' } }), () => {});
    await flush();
    const controller = createActionController({ def: setCustomerTermsAction, api: fake.api, queries, newKey: () => 'key-1' });
    return { fake, controller };
  }
  it('after a save the terms and the customer are read again', async () => {
    const { fake, controller } = await setup();
    fake.on('setCustomerTerms', () => ok({ ok: true }));
    expect(await controller.run(termsInput('CU-001', termsFormFrom(terms)))).toMatchObject({ ok: true });
    await flush();
    expect(fake.callsOf('readCustomerTerms')).toHaveLength(2);
    expect(fake.callsOf('readCustomer')).toHaveLength(2);
  });
  it('a refusal for a staff member outside the finance team is shown as the server\'s sentence and nothing is read again', async () => {
    const { fake, controller } = await setup();
    const sentence = "Only the finance team or the owner can change a customer's touch figures and stone rates.";
    fake.on('setCustomerTerms', () => fail('rule_refused', sentence));
    expect(await controller.run(termsInput('CU-001', termsFormFrom(terms)))).toMatchObject({ ok: false, code: 'rule_refused' });
    expect(controller.getSnapshot().refusal).toMatchObject({ message: sentence });
    expect(fake.callsOf('readCustomerTerms')).toHaveLength(1);
  });
});
