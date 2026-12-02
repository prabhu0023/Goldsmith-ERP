/**
 * EP-29-S12 duplicates: a copy of the same text from the same sender within 30 minutes, or an
 * email with a Message-ID already seen, is linked to the first lead and makes no lead, timer,
 * event or audit entry; two workers with the same copy at once give one lead.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { type InboundMessageInput, intakeContentHash, intakeInboundMessage } from '../../src/leads/intake.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { addStoredFile, describeDb, testPool } from '../db/db-test-helpers.js';
import { jpeg } from '../files/test-images.js';
import { releaseTogether } from '../support/concurrency.js';
import { imageMessage, inboundOf, MESSAGE_AT, messagesChange, metaBody, runWebhookHandler, textMessage } from '../whatsapp/whatsapp-test-helpers.js';
import { attachmentsOf, auditsOf, intakeRowsOf, leadAlertsOf, leadsOf, RAMESH_WA, slaTimerCount, startIntake, UNKNOWN_WA } from './intake-test-helpers.js';
const TEXT = 'Need 2 temple haram, around 80g each';
const MIN = 60_000;
describeDb('EP-29-S12 duplicate messages', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  it('AC2: the same text from the same sender 3 minutes later is linked to the first lead; no lead, timer, event or audit', async () => {
    const s = await startIntake(pool, 'Dup AC2');
    await s.deliver(textMessage('wamid.D2.1', RAMESH_WA, TEXT));
    s.clock.advance(3 * MIN);
    // Case and spacing do not make another message.
    await s.deliver(textMessage('wamid.D2.2', RAMESH_WA, `  need 2 temple   HARAM, around 80g each `));
    expect(await leadsOf(pool, s.shop)).toHaveLength(1);
    const [first, copy] = await intakeRowsOf(pool, s.shop);
    expect([first.lead_code, first.duplicate_of]).toEqual(['LD-2026-001', null]);
    expect([copy.lead_code, copy.duplicate_of]).toEqual(['LD-2026-001', first.id]);
    expect(copy.content_hash).toBe(first.content_hash);
    expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.handed_to_lead_code)).toEqual(['LD-2026-001', 'LD-2026-001']);
    expect(await slaTimerCount(pool, s.shop)).toBe(1);
    expect(await leadAlertsOf(pool, s.shop)).toHaveLength(1);
    expect(await auditsOf(pool, s.shop, ['lead_created'])).toHaveLength(1);
    // The first arrival stays the SLA start.
    expect((await leadsOf(pool, s.shop))[0].arrived_at).toEqual(new Date(MESSAGE_AT));
  });
  it('AC3: the same text from another sender, or from the same sender after 30 minutes, is a new lead', async () => {
    const s = await startIntake(pool, 'Dup AC3');
    await s.deliver(textMessage('wamid.D3.1', RAMESH_WA, TEXT));
    s.clock.advance(MIN);
    await s.deliver(textMessage('wamid.D3.2', UNKNOWN_WA, TEXT));
    s.clock.advance(30 * MIN);
    await s.deliver(textMessage('wamid.D3.3', RAMESH_WA, TEXT));
    expect((await intakeRowsOf(pool, s.shop)).map((r) => [r.provider_message_id, r.lead_code, r.duplicate_of])).toEqual([
      ['wamid.D3.1', 'LD-2026-001', null],
      ['wamid.D3.2', 'LD-2026-002', null],
      ['wamid.D3.3', 'LD-2026-003', null],
    ]);
  });
  it('two different photos with no text from one sender are two leads (a content match needs text)', async () => {
    const s = await startIntake(pool, 'Dup photos');
    s.fake.media.set('m-1', { bytes: await jpeg(64, 48), mimeType: 'image/jpeg' });
    s.fake.media.set('m-2', { bytes: await jpeg(48, 64), mimeType: 'image/jpeg' });
    await s.deliver(imageMessage('wamid.DP.1', UNKNOWN_WA, 'm-1'));
    s.clock.advance(MIN);
    await s.deliver(imageMessage('wamid.DP.2', UNKNOWN_WA, 'm-2'));
    expect(await leadsOf(pool, s.shop)).toHaveLength(2);
  });
  it('the same text with a different attachment from one sender is two leads, each with its file; the same text and file is a copy', async () => {
    const s = await startIntake(pool, 'Dup same text');
    for (const code of ['FILE-2026-00101', 'FILE-2026-00102', 'FILE-2026-00103']) {
      await addStoredFile(pool, s.shop, code, { retentionClass: 'po' });
    }
    const email = (sesId: string, minutes: number, fileCodes: string[]): InboundMessageInput => ({
      channel: 'email',
      providerMessageId: sesId,
      emailMessageId: `<${sesId}@srimurugan.example>`,
      threadId: null,
      senderPhone: null,
      senderAddress: 'orders@srimurugan.example',
      senderName: 'Sri Murugan Jewellers',
      subject: 'Design',
      receivedAt: new Date(new Date(MESSAGE_AT).getTime() + minutes * MIN),
      text: 'Price for this one?',
      fileCodes,
      notKeptNotes: [],
      repliedToOutboundCode: null,
    });
    const run = (input: InboundMessageInput) => runInTransaction(pool, (tx) => intakeInboundMessage(tx, s.shop.ctx, input.receivedAt, input), () => {});
    expect(await run(email('ses-t1', 0, ['FILE-2026-00101']))).toEqual({ leadCode: 'LD-2026-001', duplicate: false });
    expect(await run(email('ses-t2', 2, ['FILE-2026-00102']))).toEqual({ leadCode: 'LD-2026-002', duplicate: false });
    // The order of the files does not matter: the same text and files is still a copy.
    expect(await run(email('ses-t3', 4, ['FILE-2026-00102', 'FILE-2026-00102']))).toEqual({ leadCode: 'LD-2026-002', duplicate: true });
    expect((await attachmentsOf(pool, s.shop, 'LD-2026-001')).map((a) => a.file)).toEqual(['FILE-2026-00101']);
    expect((await attachmentsOf(pool, s.shop, 'LD-2026-002')).map((a) => a.file)).toEqual(['FILE-2026-00102']);
    // Text alone keeps the hash it had before attachments were part of it.
    expect(intakeContentHash('Price for this one?', [])).toBe(intakeContentHash(' price  for this ONE? '));
    expect(intakeContentHash('Price for this one?', ['FILE-2026-00102', 'FILE-2026-00101'])).toBe(
      intakeContentHash('Price for this one?', ['FILE-2026-00101', 'FILE-2026-00102']),
    );
    expect(intakeContentHash(null, ['FILE-2026-00101'])).toBeNull();
  });
  it('AC5: two workers with two copies at the same moment give exactly one lead', async () => {
    const s = await startIntake(pool, 'Dup AC5');
    const now = new Date(MESSAGE_AT);
    await releaseTogether([
      () => runWebhookHandler(pool, s.shop.ctx, s.job, metaBody(messagesChange(textMessage('wamid.D5.1', RAMESH_WA, TEXT))), now),
      () => runWebhookHandler(pool, s.shop.ctx, s.job, metaBody(messagesChange(textMessage('wamid.D5.2', RAMESH_WA, TEXT))), now),
    ]);
    const leads = await leadsOf(pool, s.shop);
    expect(leads).toHaveLength(1);
    const rows = await intakeRowsOf(pool, s.shop);
    expect(rows.map((r) => r.lead_code)).toEqual([leads[0].code, leads[0].code]);
    expect(rows.filter((r) => r.duplicate_of !== null)).toHaveLength(1);
    expect(await slaTimerCount(pool, s.shop)).toBe(1);
  });
  it('AC1 (intake half): a second email with the same Message-ID is its own row linked to the first lead', async () => {
    const s = await startIntake(pool, 'Dup AC1');
    const email = (sesId: string, receivedAt: string): InboundMessageInput => ({
      channel: 'email',
      providerMessageId: sesId,
      emailMessageId: '<po-4471@srimurugan.example>',
      threadId: '<po-4471@srimurugan.example>',
      senderPhone: null,
      senderAddress: 'orders@srimurugan.example',
      senderName: 'Sri Murugan Jewellers',
      subject: 'PO 4471',
      receivedAt: new Date(receivedAt),
      text: sesId === 'ses-1' ? '40 rope chains 22K' : '40 rope chains 22K (resent)',
      fileCodes: [],
      notKeptNotes: [],
      repliedToOutboundCode: null,
    });
    const run = (input: InboundMessageInput) => runInTransaction(pool, (tx) => intakeInboundMessage(tx, s.shop.ctx, input.receivedAt, input), () => {});
    const first = await run(email('ses-1', '2026-12-01T05:30:00Z'));
    // Two days later, so only the Message-ID can match.
    const second = await run(email('ses-2', '2026-12-03T05:30:00Z'));
    expect([first, second]).toEqual([
      { leadCode: 'LD-2026-001', duplicate: false },
      { leadCode: 'LD-2026-001', duplicate: true },
    ]);
    const [a, b] = await intakeRowsOf(pool, s.shop);
    expect([b.lead_code, b.duplicate_of]).toEqual(['LD-2026-001', a.id]);
    expect((await leadsOf(pool, s.shop))[0]).toMatchObject({ source: 'email', title: 'PO 4471', customer_name: 'Sri Murugan Jewellers', phone: null });
    // An exact redelivery (same SES id) answers the first lead without a new row.
    expect(await run(email('ses-1', '2026-12-01T05:30:00Z'))).toEqual({ leadCode: 'LD-2026-001', duplicate: true });
    expect(await intakeRowsOf(pool, s.shop)).toHaveLength(2);
    expect(await auditsOf(pool, s.shop, ['lead_created'])).toEqual([
      expect.objectContaining({ actor_name: 'System (email intake)', after_value: expect.objectContaining({ source: 'email' }) }),
    ]);
  });
});
