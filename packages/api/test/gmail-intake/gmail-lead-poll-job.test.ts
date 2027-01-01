/**
 * The gmail-lead-poll job (Gmail lead automation, design 2.11; FR1, FR3, FR12) on the real
 * scheduler and database, with a fake MailboxSource. No call reaches Google.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MailboxAuthError, MailboxTransientError } from '../../src/gmail-intake/mailbox-source.js';
import type { LeadClassifier } from '../../src/gmail-intake/lead-classifier.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import { auditsOf, intakeRowsOf, leadsOf } from '../leads/intake-test-helpers.js';
import { notificationsOf } from '../notifications/notify-test-helpers.js';
import { aMail, countsOf, CUSTOMER, cursorOf, fakeMailboxSource, startGmail } from './gmail-test-helpers.js';
const SLOT_1 = '2026-12-01T10:00:00.000Z';
const SLOT_2 = '2026-12-01T10:15:00.000Z';
const SLOT_3 = '2026-12-01T10:30:00.000Z';
describeDb('gmail-lead-poll job', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  const scheduleOf = async (shopId: string) =>
    (await pool.query<{ schedule: string }>(`select schedule from job_definitions where shop_id = $1 and name = 'gmail-lead-poll'`, [shopId])).rows[0]?.schedule;
  it('is scheduled every 15 minutes by default and every 5 minutes when configured', async () => {
    const def = await startGmail(pool, 'Gmail poll schedule default');
    await def.tickAt(SLOT_1);
    expect(await scheduleOf(def.shop.shopId)).toBe('every 15 minutes');
    const five = await startGmail(pool, 'Gmail poll schedule five', { intervalMinutes: 5 });
    await five.tickAt(SLOT_1);
    expect(await scheduleOf(five.shop.shopId)).toBe('every 5 minutes');
  });
  it('the first run stores the start cursor and reads no mail, so an old mail makes no lead', async () => {
    const s = await startGmail(pool, 'Gmail poll first run');
    s.source.deliver(aMail());
    await s.tickAt(SLOT_1);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '1', synced_at: new Date(SLOT_1) });
    expect(s.source.calls.poll).toBe(0);
    expect(await leadsOf(pool, s.shop)).toHaveLength(0);
    expect((await s.runs()).map((r) => r.result)).toEqual(['ok']);
  });
  it('a later run turns a keyword mail into one lead with a thread key, notifies each staff user and moves the cursor on', async () => {
    const s = await startGmail(pool, 'Gmail poll lead');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail({ threadId: 'thr-1', messageId: 'msg-1' }));
    await s.tickAt(SLOT_2);
    const [lead, ...more] = await leadsOf(pool, s.shop);
    expect(more).toEqual([]);
    expect(lead).toMatchObject({ source: 'email', state: 'needs_glance', title: 'Bangles order', customer_name: 'Ramesh Kumar' });
    expect((await intakeRowsOf(pool, s.shop)).map((r) => [r.provider_message_id, r.thread_id, r.lead_code])).toEqual([['gmail:msg-1', 'gmail:thr-1', lead.code]]);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '1', synced_at: new Date(SLOT_2) });
    expect(s.source.polledFrom).toEqual(['0']);
    await s.notify().drain();
    const notices = await notificationsOf(pool, s.shop, 'lead_new');
    expect(notices.map((n) => n.recipient_user_id).sort()).toEqual([s.shop.rajesh.id, s.shop.deepak.id].sort());
  });
  it('a run in the same slot does nothing, and the next run starts from the stored cursor', async () => {
    const s = await startGmail(pool, 'Gmail poll slots');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail());
    await s.tickAt('2026-12-01T10:05:00.000Z');
    expect((await s.runs()).length).toBe(1);
    expect(s.source.calls.poll).toBe(0);
    await s.tickAt(SLOT_2);
    await s.tickAt(SLOT_3);
    expect(s.source.polledFrom).toEqual(['0', '1']);
    expect(await leadsOf(pool, s.shop)).toHaveLength(1);
  });
  it('running the same batch twice (the cursor put back) makes no second lead, follow-up or notification', async () => {
    const s = await startGmail(pool, 'Gmail poll twice');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail({ threadId: 'thr-2', messageId: 'a' }), aMail({ threadId: 'thr-3', messageId: 'b', subject: 'Chain price', text: 'price of 1 chain?' }));
    await s.tickAt(SLOT_2);
    await s.notify().drain();
    const first = await countsOf(pool, s.shop.shopId);
    expect(first.leads).toBe(2);
    await pool.query(`update mailbox_cursors set cursor = '0' where shop_id = $1`, [s.shop.shopId]);
    await s.tickAt(SLOT_3);
    await s.notify().drain();
    expect(await countsOf(pool, s.shop.shopId)).toEqual(first);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '2' });
    expect(s.lines.at(-1)).toContain('duplicates 2');
  });
  it('a retried run (first attempt fails in the source) makes one lead', async () => {
    const s = await startGmail(pool, 'Gmail poll retry');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail());
    s.source.failPoll(new MailboxTransientError('Gmail answered HTTP 503'));
    await s.tickAt(SLOT_2);
    expect((await s.runs()).map((r) => [r.result, r.attempts])).toEqual([['ok', 1], ['retrying', 1]]);
    expect(await leadsOf(pool, s.shop)).toHaveLength(0);
    await s.tickAt('2026-12-01T10:15:31.000Z');
    expect((await s.runs()).map((r) => [r.result, r.attempts])).toEqual([['ok', 1], ['ok', 2]]);
    expect(await leadsOf(pool, s.shop)).toHaveLength(1);
  });
  it('a mail that is not a lead leaves the row counts unchanged and only advances the cursor', async () => {
    const s = await startGmail(pool, 'Gmail poll non-lead');
    await s.tickAt(SLOT_1);
    const before = await countsOf(pool, s.shop.shopId);
    s.source.deliver(
      aMail({ subject: 'Hello', text: 'Good morning' }),
      aMail({ labels: ['INBOX', 'SPAM'] }),
      aMail({ from: { address: 'shop@example.test', name: null } }),
    );
    await s.tickAt(SLOT_2);
    expect(await countsOf(pool, s.shop.shopId)).toEqual(before);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '3' });
    expect(s.lines.at(-1)).toContain('fetched 3, leads 0, follow-ups 0, duplicates 0, skipped 0, ignored not_lead=1 label=1 self=1');
  });
  it('a source error after the first page rolls the whole run back: no lead and the old cursor', async () => {
    const s = await startGmail(pool, 'Gmail poll atomic', { maxMessages: 1 });
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail(), aMail());
    s.source.failPoll(new MailboxTransientError('Gmail answered HTTP 500'), { after: 1, times: 3 });
    await s.tickAt(SLOT_2);
    expect(await leadsOf(pool, s.shop)).toHaveLength(0);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '0', synced_at: new Date(SLOT_1) });
    expect((await s.runs()).map((r) => r.result)).toEqual(['ok', 'retrying']);
  });
  it('reads several pages in one run when more mail is waiting', async () => {
    const s = await startGmail(pool, 'Gmail poll pages', { maxMessages: 2 });
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail({ text: 'order 1 ring' }), aMail({ text: 'order 2 rings' }), aMail({ text: 'order 3 rings' }));
    await s.tickAt(SLOT_2);
    expect(s.source.polledFrom).toEqual(['0', '2']);
    expect(await leadsOf(pool, s.shop)).toHaveLength(3);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '3' });
  });
  it('a poison mail fails the run on attempts 1 and 2 and is skipped on attempt 3, and the cursor advances', async () => {
    const poison: LeadClassifier = {
      classify: async (i) => {
        if (i.subject === 'Poison') throw new Error('classifier exploded');
        return { isLead: true, reason: 'stub' };
      },
    };
    const s = await startGmail(pool, 'Gmail poll poison', { classifier: poison });
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail({ messageId: 'good-1', subject: 'Order one' }), aMail({ messageId: 'bad-1', subject: 'Poison' }));
    await s.tickAt(SLOT_2);
    expect(await leadsOf(pool, s.shop)).toHaveLength(0);
    await s.tickAt('2026-12-01T10:15:31.000Z');
    expect(await leadsOf(pool, s.shop)).toHaveLength(0);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '0' });
    await s.tickAt('2026-12-01T10:16:32.000Z');
    expect((await s.runs()).map((r) => [r.result, r.attempts])).toEqual([['ok', 1], ['ok', 3]]);
    expect((await leadsOf(pool, s.shop)).map((l) => l.title)).toEqual(['Order one']);
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '2' });
    expect(s.lines.filter((l) => l.includes('skipped after 3 attempts'))).toEqual(['[gmail] message bad-1 skipped after 3 attempts: Error']);
  });
  it('a mailbox that is not the configured one fails the run and processes nothing', async () => {
    const s = await startGmail(pool, 'Gmail poll mismatch', { source: fakeMailboxSource('someone.else@example.test') });
    await s.tickAt(SLOT_1);
    expect(await cursorOf(pool, s.shop.shopId)).toBeUndefined();
    expect(s.source.calls.startCursor).toBe(0);
    expect((await s.runs()).map((r) => r.result)).toEqual(['retrying']);
    expect((await s.runs())[0].error_text).not.toContain('someone.else');
  });
  it('a refused credential fails the run with the source message, keeping the old cursor', async () => {
    const s = await startGmail(pool, 'Gmail poll auth');
    await s.tickAt(SLOT_1);
    s.source.failPoll(new MailboxAuthError('Google refused the Gmail credentials (invalid_grant)'), { times: 5 });
    await s.tickAt(SLOT_2);
    const [, failed] = await s.runs();
    expect(failed.error_text).toContain('invalid_grant');
    expect(await cursorOf(pool, s.shop.shopId)).toMatchObject({ cursor: '0' });
  });
  it('two schedulers on one database and one slot make one lead', async () => {
    const s = await startGmail(pool, 'Gmail poll concurrent');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail());
    s.clock.set(SLOT_2);
    const other = makeScheduler(pool, s.clock, s.shop, [s.job]);
    await Promise.all([s.scheduler.tick(), other.tick()]);
    expect(await leadsOf(pool, s.shop)).toHaveLength(1);
    expect((await s.runs()).length).toBe(2);
  });
  it('a follow-up in the thread of an earlier lead adds no lead and no notification', async () => {
    const s = await startGmail(pool, 'Gmail poll follow-up');
    await s.tickAt(SLOT_1);
    s.source.deliver(aMail({ threadId: 'thr-9', messageId: 'a' }));
    await s.tickAt(SLOT_2);
    await s.notify().drain();
    s.source.deliver(aMail({ threadId: 'thr-9', messageId: 'b', subject: 'Re: Bangles order', text: 'Yes, 22k please.' }));
    await s.tickAt(SLOT_3);
    await s.notify().drain();
    expect(await leadsOf(pool, s.shop)).toHaveLength(1);
    expect(await notificationsOf(pool, s.shop, 'lead_new')).toHaveLength(2);
    expect(await auditsOf(pool, s.shop, ['lead_follow_up_added'])).toHaveLength(1);
  });
  it('no log line and no run error holds the address, the subject or the text', async () => {
    const s = await startGmail(pool, 'Gmail poll privacy');
    await s.tickAt(SLOT_1);
    s.source.deliver(
      aMail({ subject: 'Secret subject order', text: 'Secret body order', from: { address: CUSTOMER, name: 'Ramesh Kumar' } }),
      aMail({ subject: 'Secret subject', text: 'Secret body', from: { address: 'other.person@example.test', name: 'Other Person' } }),
    );
    await s.tickAt(SLOT_2);
    s.source.failPoll(new MailboxTransientError('Gmail answered HTTP 503'));
    s.source.deliver(aMail());
    await s.tickAt(SLOT_3);
    const text = [...s.lines, ...(await s.runs()).map((r) => r.error_text ?? '')].join('\n');
    expect(text).not.toBe('');
    for (const secret of [CUSTOMER, 'other.person', 'Ramesh', 'Other Person', 'Secret subject', 'Secret body', 'bangles']) expect(text).not.toContain(secret);
  });
});
