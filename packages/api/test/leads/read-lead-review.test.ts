/**
 * Read Lead for lead-review (EP-29-S8 server half, S12 AC4, S4 AC5): what the customer sent, the
 * sender and received time of the first copy, the fields with "sure" / "check this" decided on the
 * server, the photo through its signed link, and the number of copies. Seed criteria run on the
 * seeded app; intake-made leads on the leads harness.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { intakeLead, KARIGAR_REFUSED, type LeadsHarness, type SeededApp, startLeadsHarness, startSeededApp } from './lead-test-helpers.js';
type Lead = Record<string, unknown> & { fields: Array<Record<string, unknown>> };
const MIN = 60_000;
describeDb('lead-review read on the seed (EP-29-S8 AC1 to AC3)', () => {
  let app: SeededApp;
  beforeAll(async () => {
    app = await startSeededApp();
  }, 60_000);
  afterAll(async () => {
    await app?.close();
  });
  const read = async (leadId: string) => {
    const res = await app.call('readLead', { leadId }, app.sessions.rajesh);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.lead as Lead;
  };
  it('AC1, AC2: LD-2026-208 carries the full text, the sender, the received time and two fields to check', async () => {
    const lead = await read('LD-2026-208');
    expect(lead.message).toBe(
      'Namaste, Ramesh Sharma here. Beti ki shaadi 20 Nov ko hai. Need 2 Temple Haram (Chettinad) around 80 g each and 1 Kundan choker like TAG-8841. Please confirm what is possible.',
    );
    expect(lead.senderLabel).toBe('+91 98401 55504');
    expect(lead.receivedAt).toBe(lead.arrivedAt);
    expect(lead.copies).toBeNull();
    expect(lead.fields.map((f) => [f.key, f.label, f.value, f.check])).toEqual([
      ['customer', 'Customer', 'Ramesh Sharma', 'sure'],
      ['phone', 'Phone', '+91 98401 55504', 'sure'],
      ['items', 'Items', '2 × Temple Haram (Chettinad), 1 × Kundan Choker', 'sure'],
      ['weight', 'Weight of each haram', 'around 80 g', 'check this'],
      ['neededBy', 'Needed by', '20 Nov', 'check this'],
    ]);
    expect(lead.fields.filter((f) => f.flagged)).toHaveLength(2);
  });
  it('AC3: LD-2026-207 is unreadable with the one field "What they want" "Could not read", check this', async () => {
    const lead = await read('LD-2026-207');
    expect(lead.confidence).toBe('unreadable');
    expect(lead.fields).toEqual([{ key: 'items', label: 'What they want', value: 'Could not read', flagged: true, check: 'check this' }]);
  });
});
describeDb('lead-review read of intake leads (EP-29-S8, S12 AC4, S4 AC5)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = async (leadId: string, session = h.session) => (await h.call('readLead', { leadId }, { session })).body.lead as Lead;
  it('S8 AC1, AC2: a WhatsApp text from an unknown number: the text, the sender, the received time, both fields to check', async () => {
    const receivedAt = new Date(SERVER_NOW.getTime() - 90 * MIN);
    const code = await intakeLead(h, { providerMessageId: 'wamid.R1', receivedAt });
    const lead = await read(code);
    expect(lead).toMatchObject({
      state: 'needs_glance',
      confidence: 'unsure',
      message: 'Need 2 temple haram, around 80g each',
      senderLabel: '+91 98401 55504',
      receivedAt: receivedAt.toISOString(),
      copies: null,
    });
    expect(lead.fields).toEqual([
      { key: 'customer', label: 'Customer', value: 'Unknown sender', flagged: true, check: 'check this' },
      { key: 'items', label: 'What they want', value: 'Need 2 temple haram, around 80g each', flagged: true, check: 'check this' },
    ]);
  });
  it('S8 AC2: a sender matched by phone makes Customer "sure"', async () => {
    await addCustomer(h, { name: 'Priya Raman', phone: '+919840155511' });
    const code = await intakeLead(h, { providerMessageId: 'wamid.R2', senderPhone: '919840155511', text: 'One kundan choker please' });
    const lead = await read(code);
    expect(lead.fields[0]).toEqual({ key: 'customer', label: 'Customer', value: 'Priya Raman', flagged: false, check: 'sure' });
    expect(lead.customerId).not.toBeNull();
  });
  it('S12 AC4: a copy 3 minutes later shows two copies with the last time; the first copy stays the received time', async () => {
    const first = new Date(SERVER_NOW.getTime() - 60 * MIN);
    const second = new Date(first.getTime() + 3 * MIN);
    const code = await intakeLead(h, { providerMessageId: 'wamid.R3.1', senderPhone: '919840155512', text: 'Two rope chains', receivedAt: first });
    expect(await intakeLead(h, { providerMessageId: 'wamid.R3.2', senderPhone: '919840155512', text: 'Two rope chains', receivedAt: second })).toBe(code);
    const lead = await read(code);
    expect(lead.copies).toEqual({ count: 2, lastAt: second.toISOString() });
    expect(lead.receivedAt).toBe(first.toISOString());
  });
  it('S8 AC3, S4 AC5: a photo-only message: "Could not read", the photo through a signed link, not_found for a karigar', async () => {
    await addStoredFile(h.pool, h.shop, 'FILE-2026-07001');
    const code = await intakeLead(h, { providerMessageId: 'wamid.R4', senderPhone: '919003744120', text: null, fileCodes: ['FILE-2026-07001'] });
    const lead = await read(code);
    expect(lead).toMatchObject({
      title: 'A photo we could not read · +91 90037 44120',
      confidence: 'unreadable',
      message: null,
      attachmentFileIds: ['FILE-2026-07001'],
    });
    expect(lead.fields[1]).toEqual({ key: 'items', label: 'What they want', value: 'Could not read', flagged: true, check: 'check this' });
    const links = await h.call('readFileLinks', { files: [{ fileId: 'FILE-2026-07001', size: 'thumbnail' }] }, { session: h.session });
    expect(links.status, JSON.stringify(links.body)).toBe(200);
    expect(links.body.links).toEqual([expect.objectContaining({ fileId: 'FILE-2026-07001', url: expect.stringContaining('sig=') })]);
    const karigar = await h.call('readFileLinks', { files: [{ fileId: 'FILE-2026-07001', size: 'thumbnail' }] }, { session: h.karigar });
    expect(karigar.status).toBe(404);
    expect(karigar.body.code).toBe('not_found');
  });
  describe('S8 AC5', () => {
    it('a karigar is refused with forbidden', async () => {
      const code = await intakeLead(h, { providerMessageId: 'wamid.R5', senderPhone: '919840155513' });
      expect(await h.call('readLead', { leadId: code }, { session: h.karigar })).toEqual(KARIGAR_REFUSED);
    });
    it('an unknown lead id is not_found', async () => {
      const res = await h.call('readLead', { leadId: 'LD-2026-999' }, { session: h.session });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('not_found');
    });
  });
});
