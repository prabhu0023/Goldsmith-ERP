/**
 * processInboundMail (Gmail lead automation, design 2.7 and 2.8; FR4 to FR10) against the real
 * database and the real lead intake: a lead from a mail, the thread rule, the gates and the
 * classifier, with no write for a mail that is ignored.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LeadClassifier } from '../../src/gmail-intake/lead-classifier.js';
import { ruleBasedClassifier } from '../../src/gmail-intake/lead-classifier.js';
import type { InboundMail } from '../../src/gmail-intake/mailbox-source.js';
import { type MailOutcome, processInboundMail } from '../../src/gmail-intake/process-mail.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { auditsOf, fieldsOf, intakeRowsOf, leadAlertsOf, leadsOf, slaTimerCount } from '../leads/intake-test-helpers.js';
import { inTx, notificationsOf, notifyConsumer, notifyShop } from '../notifications/notify-test-helpers.js';
import { manualClock } from '../jobs/job-test-helpers.js';
import { aMail, countsOf, CUSTOMER, MAILBOX } from './gmail-test-helpers.js';
const NOW = new Date('2026-12-01T10:05:00.000Z');
describeDb('processInboundMail', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(6);
  });
  afterAll(async () => {
    await pool.end();
  });
  const stub = (isLead: boolean): LeadClassifier => ({ classify: async () => ({ isLead, reason: 'stub' }) });
  async function run(shop: Awaited<ReturnType<typeof notifyShop>>, mails: InboundMail[], classifier: LeadClassifier = ruleBasedClassifier()) {
    const outcomes: MailOutcome[] = [];
    // One transaction for the whole batch, as the job does.
    await inTx(pool, async (tx) => {
      for (const mail of mails) outcomes.push(await processInboundMail(tx, shop.ctx, NOW, mail, { classifier, mailbox: MAILBOX }));
    });
    return outcomes;
  }
  it('a keyword mail from an unknown sender makes one needs_glance email lead with the fields of design 2.8', async () => {
    const shop = await notifyShop(pool, 'Gmail process lead');
    const mail = aMail({ threadId: 'th-1', messageId: 'mid-1', text: 'I want to order 2 bangles 22k.' });
    const [outcome] = await run(shop, [mail]);
    expect(outcome).toEqual({ outcome: 'lead_created', leadCode: 'LD-2026-001' });
    const [lead, ...more] = await leadsOf(pool, shop);
    expect(more).toEqual([]);
    expect(lead).toMatchObject({
      source: 'email',
      state: 'needs_glance',
      title: 'Bangles order',
      customer_name: 'Ramesh Kumar',
      phone: null,
      message: 'I want to order 2 bangles 22k.',
      arrived_at: mail.receivedAt,
    });
    const [row] = await pool
      .query(`select provider_message_id, email_message_id, thread_id, sender_address, sender_name, subject, sender_phone, received_at from inbound_messages where shop_id = $1`, [shop.shopId])
      .then((r) => r.rows);
    expect(row).toEqual({
      provider_message_id: 'gmail:mid-1',
      email_message_id: mail.rfcMessageId,
      thread_id: 'gmail:th-1',
      sender_address: CUSTOMER,
      sender_name: 'Ramesh Kumar',
      subject: 'Bangles order',
      sender_phone: null,
      received_at: mail.receivedAt,
    });
    expect(await fieldsOf(pool, shop, lead.code)).toEqual([
      { position: 0, field_key: 'customer', label: 'Customer', value: 'Ramesh Kumar', flagged: true },
      { position: 1, field_key: 'items', label: 'What they want', value: 'I want to order 2 bangles 22k.', flagged: true },
    ]);
    expect(await auditsOf(pool, shop, ['lead_created'])).toEqual([expect.objectContaining({ actor_name: 'System (email intake)' })]);
    expect(await slaTimerCount(pool, shop)).toBe(1);
  });
  it('creates one lead_new in-app notification for each staff user', async () => {
    const shop = await notifyShop(pool, 'Gmail process notify');
    await run(shop, [aMail()]);
    await notifyConsumer(pool, manualClock(NOW), shop).drain();
    const rows = await notificationsOf(pool, shop, 'lead_new');
    expect(rows.map((r) => [r.recipient_user_id, r.channel]).sort()).toEqual(
      [
        [shop.rajesh.id, 'app'],
        [shop.deepak.id, 'app'],
      ].sort(),
    );
  });
  it('uses the address as customer name when the From has no name, and the phone from the text on the lead', async () => {
    const shop = await notifyShop(pool, 'Gmail process phone');
    await run(shop, [aMail({ from: { address: CUSTOMER, name: null }, text: 'Quote for 1 chain please. Call +91 98401 55504' })]);
    const [lead] = await leadsOf(pool, shop);
    expect(lead).toMatchObject({ customer_name: CUSTOMER, phone: '+91 98401 55504' });
    const [row] = await intakeRowsOf(pool, shop);
    expect(row.sender_phone).toBeNull();
  });
  it('removes quoted history from the lead message and notes attachments that were not imported', async () => {
    const shop = await notifyShop(pool, 'Gmail process quote');
    await run(shop, [
      aMail({ text: 'Need a price for this design.\n\nOn Mon, 30 Nov 2026 at 09:00, Sri Jewels <shop@example.test> wrote:\n> Our catalogue', attachmentCount: 2 }),
    ]);
    expect((await leadsOf(pool, shop))[0].message).toBe('Need a price for this design.\nThe email had 2 attachments; they were not imported.');
  });
  it('a mail without a subject or text still makes a lead when the other part has a keyword', async () => {
    const shop = await notifyShop(pool, 'Gmail process subject only');
    await run(shop, [aMail({ subject: 'Price list', text: null })]);
    expect((await leadsOf(pool, shop))[0]).toMatchObject({ title: 'Price list', message: null });
  });
  it('the same mail twice is a duplicate: one lead and one notification', async () => {
    const shop = await notifyShop(pool, 'Gmail process repeat');
    const mail = aMail();
    const outcomes = [...(await run(shop, [mail])), ...(await run(shop, [mail]))];
    expect(outcomes.map((o) => o.outcome)).toEqual(['lead_created', 'duplicate']);
    await notifyConsumer(pool, manualClock(NOW), shop).drain();
    expect(await leadsOf(pool, shop)).toHaveLength(1);
    expect(await notificationsOf(pool, shop, 'lead_new')).toHaveLength(2);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(0);
  });
  it('a second message in the lead thread makes no lead and no notification; its text is appended with one audit entry', async () => {
    const shop = await notifyShop(pool, 'Gmail process follow-up');
    await run(shop, [aMail({ threadId: 'th-2', messageId: 'a' })]);
    await notifyConsumer(pool, manualClock(NOW), shop).drain();
    const before = await countsOf(pool, shop.shopId);
    const reply = aMail({
      threadId: 'th-2',
      messageId: 'b',
      subject: 'Re: Bangles order',
      text: 'Yes, please send photos.\n\nOn Tue, 1 Dec 2026 at 10:00, Ramesh Kumar <x@example.test> wrote:\n> I want to order 2 bangles 22k.',
      receivedAt: new Date('2026-12-01T10:02:00.000Z'),
    });
    const [outcome] = await run(shop, [reply]);
    expect(outcome).toEqual({ outcome: 'follow_up_added', leadCode: 'LD-2026-001' });
    await notifyConsumer(pool, manualClock(NOW), shop).drain();
    const after = await countsOf(pool, shop.shopId);
    expect(after).toEqual({ ...before, inbound: before.inbound + 1, audits: before.audits + 1, alerts: before.alerts + 1 });
    const leads = await leadsOf(pool, shop);
    expect(leads).toHaveLength(1);
    expect(leads[0].message).toBe('I want to order 2 bangles 22k.\n\n--- Follow-up 1 Dec 2026, 15:32 ---\nYes, please send photos.');
    expect((await intakeRowsOf(pool, shop)).map((r) => [r.provider_message_id, r.lead_code, r.thread_id])).toEqual([
      ['gmail:a', 'LD-2026-001', 'gmail:th-2'],
      ['gmail:b', 'LD-2026-001', 'gmail:th-2'],
    ]);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(1);
    expect((await leadAlertsOf(pool, shop)).filter((a) => a.payload.phase === 'arrived')).toHaveLength(1);
  });
  it('a reply with no keyword in a lead thread is a follow-up: the classifier is not asked', async () => {
    const shop = await notifyShop(pool, 'Gmail process no keyword');
    await run(shop, [aMail({ threadId: 'th-3', messageId: 'a' })]);
    const asked: string[] = [];
    const spy: LeadClassifier = {
      classify: async (i) => {
        asked.push(i.fromAddress);
        return { isLead: false, reason: 'spy' };
      },
    };
    const [outcome] = await run(shop, [aMail({ threadId: 'th-3', messageId: 'b', subject: 'Re', text: 'yes please' })], spy);
    expect(outcome.outcome).toBe('follow_up_added');
    expect(asked).toEqual([]);
  });
  it('two mails of one new thread in one batch give one lead and one follow-up', async () => {
    const shop = await notifyShop(pool, 'Gmail process batch');
    const outcomes = await run(shop, [aMail({ threadId: 'th-4', messageId: 'a' }), aMail({ threadId: 'th-4', messageId: 'b', text: 'Also a chain please' })]);
    expect(outcomes.map((o) => o.outcome)).toEqual(['lead_created', 'follow_up_added']);
    await notifyConsumer(pool, manualClock(NOW), shop).drain();
    expect(await leadsOf(pool, shop)).toHaveLength(1);
    expect(await notificationsOf(pool, shop, 'lead_new')).toHaveLength(2);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(1);
  });
  it('two batches racing on one new thread give one lead', async () => {
    const shop = await notifyShop(pool, 'Gmail process race');
    await Promise.all([
      run(shop, [aMail({ threadId: 'th-5', messageId: 'a' })]),
      run(shop, [aMail({ threadId: 'th-5', messageId: 'b', text: 'Please quote for a chain' })]),
    ]);
    expect(await leadsOf(pool, shop)).toHaveLength(1);
    expect(await auditsOf(pool, shop, ['lead_follow_up_added'])).toHaveLength(1);
  });
  it('a reply in a thread whose first mail was no lead is classified on its own and starts the lead', async () => {
    const shop = await notifyShop(pool, 'Gmail process late lead');
    const [first] = await run(shop, [aMail({ threadId: 'th-6', messageId: 'a', subject: 'Hello', text: 'Hi there' })]);
    expect(first).toEqual({ outcome: 'ignored', reason: 'not_lead' });
    const [second] = await run(shop, [aMail({ threadId: 'th-6', messageId: 'b', subject: 'Re: Hello', text: 'What is the price of a chain?' })]);
    expect(second.outcome).toBe('lead_created');
    expect((await intakeRowsOf(pool, shop)).map((r) => r.provider_message_id)).toEqual(['gmail:b']);
  });
  it('a copy the 30-minute rule links to an earlier lead is a duplicate, and a later reply in its thread joins that lead', async () => {
    const shop = await notifyShop(pool, 'Gmail process copy');
    const text = 'I want to order 2 bangles 22k.';
    const outcomes = await run(shop, [aMail({ threadId: 'th-7', messageId: 'a', text }), aMail({ threadId: 'th-8', messageId: 'b', text, rfcMessageId: null })]);
    expect(outcomes.map((o) => o.outcome)).toEqual(['lead_created', 'duplicate']);
    const [reply] = await run(shop, [aMail({ threadId: 'th-8', messageId: 'c', text: 'Thanks' })]);
    expect(reply).toEqual({ outcome: 'follow_up_added', leadCode: 'LD-2026-001' });
    expect(await leadsOf(pool, shop)).toHaveLength(1);
  });
  it.each([
    ['from the mailbox owner', { from: { address: MAILBOX.toUpperCase(), name: 'Shop' } }, 'self'],
    ['labelled SPAM', { labels: ['INBOX', 'SPAM'] }, 'label'],
    ['labelled CATEGORY_PROMOTIONS', { labels: ['INBOX', 'CATEGORY_PROMOTIONS'] }, 'label'],
    ['with a List-Unsubscribe header', { headers: { 'list-unsubscribe': '<mailto:u@example.test>' } }, 'automated'],
    ['from a no-reply address', { from: { address: 'noreply@shop.example', name: 'Shop' } }, 'automated'],
    ['with no From address', { from: { address: null, name: null } }, 'no_sender'],
    ['with no keyword', { subject: 'Hello', text: 'Good morning, how are you?' }, 'not_lead'],
  ] as const)('a mail %s is ignored with reason %s and nothing is written', async (_name, over, reason) => {
    const shop = await notifyShop(pool, `Gmail process ignore ${reason}`);
    const before = await countsOf(pool, shop.shopId);
    const [outcome] = await run(shop, [aMail(over as Partial<InboundMail>)]);
    expect(outcome).toEqual({ outcome: 'ignored', reason });
    expect(await countsOf(pool, shop.shopId)).toEqual(before);
  });
  it('a stub classifier decides instead of the keywords, with no other change', async () => {
    const shop = await notifyShop(pool, 'Gmail process stub');
    const mail = () => aMail({ subject: 'Hello', text: 'Good morning' });
    expect((await run(shop, [mail()], stub(false)))[0]).toEqual({ outcome: 'ignored', reason: 'not_lead' });
    expect((await run(shop, [mail()], stub(true)))[0]).toMatchObject({ outcome: 'lead_created' });
    expect(await leadsOf(pool, shop)).toHaveLength(1);
  });
  it('a mail older than an hour gets the run time as the lead arrival; the inbound row keeps its true time', async () => {
    const shop = await notifyShop(pool, 'Gmail process old');
    const mail = aMail({ receivedAt: new Date('2026-12-01T07:00:00.000Z') });
    await run(shop, [mail]);
    expect((await leadsOf(pool, shop))[0].arrived_at).toEqual(NOW);
    expect((await intakeRowsOf(pool, shop))[0].received_at).toEqual(mail.receivedAt);
  });
  it('removes NUL characters and keeps a very long text to 20,000 characters', async () => {
    const shop = await notifyShop(pool, 'Gmail process clean');
    await run(shop, [aMail({ text: `order\0 ${'x'.repeat(30_000)}` })]);
    const message = (await leadsOf(pool, shop))[0].message ?? '';
    expect(message).toHaveLength(20_000);
    expect(message.startsWith('order xxx')).toBe(true);
  });
});
