/**
 * Delivery (EP-11-S12 email, S13 WhatsApp, S14 retries): the notify-deliver job with a fake Gmail
 * transport and the WhatsApp stub, the account emails of EP-04, and the Gmail configuration.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAccountMailer, disabledMailer, senderAccountMailer, StubMailer } from '../../src/auth/account-mail.js';
import { ConfigError, loadConfig } from '../../src/config.js';
import type { JobDefinition } from '../../src/jobs/job-definition.js';
import { type CreateTransport, gmailEmailSender, type MailTransport } from '../../src/notifications/email-sender.js';
import { createNotifications, recordDeliveryReceipt } from '../../src/notifications/notification-store.js';
import { type DeliveryFailure, notifyDeliverJob } from '../../src/notifications/notify-deliver.js';
import { StubWhatsAppSender, type WhatsAppSender } from '../../src/notifications/whatsapp-sender.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock, type ManualClock } from '../jobs/job-test-helpers.js';
import { startUsersHarness } from '../users/user-test-helpers.js';
import { inTx, type NotificationRow, type NotifyShop, notificationsOf, notifyShop, setSettings } from './notify-test-helpers.js';

const DAY = '2026-11-21T06:00:00.000Z'; // 11:30 in the shop
const CREDS = { user: 'jgd.shop@example.com', appPassword: 'abcd efgh ijkl mnop' };
const MISMATCH = { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: 1380, actualG: 4471620, expectedG: 4473000 };

interface SentMail {
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** A Gmail transport double: fails the first `failures` sends, optionally waits on a gate. */
function fakeTransport(opts: { failures?: number; error?: string; gate?: Promise<void> } = {}) {
  const sent: SentMail[] = [];
  let calls = 0;
  let failures = opts.failures ?? 0;
  const created: Array<Parameters<CreateTransport>[0]> = [];
  const transport: MailTransport = {
    async sendMail(mail) {
      calls += 1;
      if (opts.gate && calls === 1) await opts.gate;
      if (failures > 0) {
        failures -= 1;
        throw new Error(opts.error ?? `550 Mailbox unavailable for ${mail.to}`);
      }
      sent.push(mail);
      return { messageId: `<gmail-${sent.length}@mail.gmail.com>` };
    },
  };
  return {
    sent,
    created,
    calls: () => calls,
    create: ((o) => {
      created.push(o);
      return transport;
    }) as CreateTransport,
  };
}

const failingWhatsApp = (): WhatsAppSender & { calls: number } => {
  const s = {
    calls: 0,
    async send() {
      s.calls += 1;
      throw new Error('Provider down for +91 98410 33333');
    },
  };
  return s;
};

describeDb('EP-11-S12, S13, S14 delivery', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });

  async function setup(opts: { transport?: ReturnType<typeof fakeTransport>; whatsapp?: WhatsAppSender; channels?: string; at?: string } = {}) {
    const shop = await notifyShop(pool);
    await setSettings(pool, shop, opts.channels ?? 'notify_whatsapp = true, notify_app = true, notify_email = true');
    const clock = manualClock(opts.at ?? DAY);
    const transport = opts.transport ?? fakeTransport();
    const whatsapp = opts.whatsapp ?? new StubWhatsAppSender(() => {});
    const failures: DeliveryFailure[] = [];
    const logged: string[] = [];
    const job = notifyDeliverJob({
      pool,
      email: gmailEmailSender(CREDS, transport.create),
      whatsapp,
      reportDeliveryFailure: (f) => {
        failures.push(f);
      },
      log: (m, d) => logged.push(`${m} ${JSON.stringify(d)}`),
    });
    const scheduler = (workerId?: string) =>
      makeScheduler(pool, clock, shop, [job], { workerId, leaseMs: 60_000, log: (m, e) => logged.push(`${m} ${String(e)}`) });
    const notify = (kind = 'parcel_mismatch', variables: Record<string, string | number> = MISMATCH, source = `evt-${Math.random()}`) =>
      inTx(pool, (tx) =>
        createNotifications(tx, shop.ctx, {
          sourceKey: source,
          sourceEventName: 'Parcel stopped (mismatch or raised problem)',
          kind,
          entityType: 'parcel',
          entityId: 'BATCH-2026-044',
          variables,
          recipients: [shop.sanjay.id],
          at: clock.now(),
        }),
      );
    const row = async (channel: string): Promise<NotificationRow> =>
      (await notificationsOf(pool, shop)).filter((r) => r.channel === channel).at(-1) as NotificationRow;
    return { shop, clock, transport, whatsapp, failures, logged, job, scheduler, notify, row };
  }

  const runsText = async (shop: NotifyShop) =>
    (await pool.query<{ t: string }>("select coalesce(error_text, '') as t from job_runs where shop_id = $1", [shop.shopId])).rows
      .map((r) => r.t)
      .join('\n');

  describe('S12 email', () => {
    it('AC1: a queued email for BATCH-2026-044 is sent once with the rendered subject and body; the row is sent with the time', async () => {
      const { transport, scheduler, notify, row, clock } = await setup();
      await notify();
      await scheduler().tick();
      expect(transport.sent).toEqual([
        {
          from: `JGD <${CREDS.user}>`,
          to: 'sanjay.seth@example.com',
          subject: 'BATCH-2026-044 will not weigh up · 138 mg short',
          text: 'BATCH-2026-044 will not weigh up · 138 mg short\nMahesh Soni · 447.1620 g vs 447.3000 g expected',
          html: '<p>BATCH-2026-044 will not weigh up · 138 mg short</p><p>Mahesh Soni · 447.1620 g vs 447.3000 g expected</p>',
        },
      ]);
      expect(await row('email')).toMatchObject({ status: 'sent', attempts: 1, sent_at: clock.now(), provider_message_id: '<gmail-1@mail.gmail.com>' });
    });

    it('S2 rule: variables are HTML-escaped in the email', async () => {
      const { transport, scheduler, notify } = await setup({ channels: 'notify_whatsapp = false, notify_email = true' });
      await notify('parcel_problem', { batchId: 'BATCH-2026-044', raisedByName: 'Rajesh Verma', note: '<b>138 mg</b> & under' });
      await scheduler().tick();
      expect(transport.sent[0].html).toBe('<p>Rajesh Verma stopped BATCH-2026-044: &lt;b&gt;138 mg&lt;/b&gt; &amp; under</p>');
      expect(transport.sent[0].text).toBe('Rajesh Verma stopped BATCH-2026-044: <b>138 mg</b> & under');
    });

    it('AC2: a rejected message leaves attempts 1 and the row queued for retry, with no address in the error or logs', async () => {
      const { shop, scheduler, notify, row, logged } = await setup({ transport: fakeTransport({ failures: 1 }) });
      await notify();
      await scheduler().tick();
      const email = await row('email');
      expect(email).toMatchObject({ status: 'queued', attempts: 1 });
      expect(email.last_error).toContain('550 Mailbox unavailable');
      const everything = [email.last_error, await runsText(shop), ...logged].join('\n');
      expect(everything).not.toContain('sanjay.seth@example.com');
    });

    it('AC3: a recipient with no email address gets no email row; the app row still exists', async () => {
      const { shop, notify } = await setup();
      await pool.query(`update users set email = '' where id = $1`, [shop.sanjay.id]);
      const created = await notify();
      expect(created.map((c) => c.channel).sort()).toEqual(['app', 'whatsapp']);
    });

    it('AC4: the Gmail credentials come only from the environment and no problem or log line holds them', () => {
      const base = { APP_ENV: 'production', APP_URL: 'https://jgd.example.com', SESSION_SECRET: 'x'.repeat(40) };
      const config = loadConfig({ ...base, ACCOUNT_EMAIL_MODE: 'gmail', GMAIL_USER: CREDS.user, GMAIL_APP_PASSWORD: CREDS.appPassword });
      expect(config.gmail).toEqual(CREDS);
      try {
        loadConfig({ ...base, ACCOUNT_EMAIL_MODE: 'gmail', GMAIL_USER: CREDS.user });
        expect.unreachable();
      } catch (err) {
        expect(err).toBeInstanceOf(ConfigError);
        expect((err as ConfigError).problems).toEqual(['GMAIL_APP_PASSWORD is required when ACCOUNT_EMAIL_MODE=gmail']);
      }
      const transport = fakeTransport();
      gmailEmailSender(CREDS, transport.create);
      expect(transport.created).toEqual([{ service: 'gmail', auth: { user: CREDS.user, pass: CREDS.appPassword } }]);
    });

    it('AC4: a sent email logs nothing with the app password', async () => {
      const { scheduler, notify, logged } = await setup();
      await notify();
      await scheduler().tick();
      expect(logged.join('\n')).not.toContain(CREDS.appPassword);
    });

    it('AC5: the same email row picked up by two workers is sent once', async () => {
      const { transport, scheduler, notify } = await setup({ channels: 'notify_whatsapp = false, notify_email = true' });
      await notify();
      await Promise.all([scheduler('w1').tick(), scheduler('w2').tick()]);
      expect(transport.sent).toHaveLength(1);
    });

    it('AC7: in production with gmail the account mailer is the Gmail sender, never the stub; the stub is refused there', async () => {
      const base = { APP_ENV: 'production', APP_URL: 'https://jgd.example.com', SESSION_SECRET: 'x'.repeat(40) };
      const config = loadConfig({ ...base, ACCOUNT_EMAIL_MODE: 'gmail', GMAIL_USER: CREDS.user, GMAIL_APP_PASSWORD: CREDS.appPassword });
      const mailer = createAccountMailer(config);
      expect(mailer).not.toBeInstanceOf(StubMailer);
      expect(mailer).not.toBe(disabledMailer);
      expect(() => loadConfig({ ...base, ACCOUNT_EMAIL_MODE: 'stub' })).toThrow('ACCOUNT_EMAIL_MODE=stub is not allowed in production');
      const transport = fakeTransport();
      await senderAccountMailer(gmailEmailSender(CREDS, transport.create)).send({
        to: 'deepak.rao@example.com',
        toMasked: 'd•••@example.com',
        subject: 'Set your JGD password',
        text: 'Open this link…',
        link: 'https://jgd.example.com/activate#token=abc',
        at: new Date(DAY),
      });
      expect(transport.sent.map((m) => [m.to, m.subject])).toEqual([['deepak.rao@example.com', 'Set your JGD password']]);
    });
  });

  describe('S12 AC6 account email', () => {
    it("with email off, Deepak Rao's activation is still mailed as \"Set your JGD password\" and its row holds no link", async () => {
      const h = await startUsersHarness();
      try {
        await h.pool.query('update settings set notify_email = false where shop_id = $1', [h.shop.shopId]);
        const res = await h.asOwner('createUser', { name: 'Deepak Rao', phone: '+91 98410 55555', email: 'deepak.rao@example.com', role: 'staff' });
        expect(res.status).toBe(200);
        const mail = h.mailer.messages().find((m) => m.to === 'deepak.rao@example.com');
        expect(mail?.subject).toBe('Set your JGD password');
        const token = (mail?.link ?? '').split('#token=')[1] ?? '';
        expect(token).not.toBe('');
        let rows: Array<{ t: string; status: string; kind: string; channel: string }> = [];
        for (let i = 0; i < 50; i++) {
          rows = (
            await h.pool.query(
              'select row_to_json(n)::text as t, status, kind, channel from notifications n where shop_id = $1',
              [h.shop.shopId],
            )
          ).rows;
          if (rows.some((r) => r.status === 'sent')) break;
          await new Promise((r) => setTimeout(r, 20));
        }
        expect(rows.map((r) => [r.kind, r.channel, r.status])).toEqual([['account_activation', 'email', 'sent']]);
        for (const r of rows) {
          expect(r.t).not.toContain(token);
          expect(r.t).not.toContain('/activate');
        }
      } finally {
        await h.close();
      }
    });
  });

  describe('S13 WhatsApp', () => {
    it("AC1 and S2 AC3: the row is passed once with Sanjay's phone, the template reference and the variables; text equals the app's", async () => {
      const whatsapp = new StubWhatsAppSender(() => {});
      const { scheduler, notify, row, clock } = await setup({ whatsapp, channels: 'notify_whatsapp = true, notify_email = false' });
      await notify();
      await scheduler().tick();
      await scheduler().tick();
      expect(whatsapp.sent).toEqual([
        {
          to: '+919841033333',
          templateRef: 'jgd_parcel_mismatch',
          variables: { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: '138', actualG: '447.1620', expectedG: '447.3000' },
          text: 'BATCH-2026-044 will not weigh up · 138 mg short',
        },
      ]);
      expect(await row('whatsapp')).toMatchObject({ status: 'sent', sent_at: clock.now(), provider_message_id: 'wa-stub-1' });
    });

    it('AC2 and AC3: receipts move the row forward only; read sets read at and is not undone by a late delivered', async () => {
      const { shop, scheduler, notify, row, clock } = await setup({ channels: 'notify_whatsapp = true, notify_email = false' });
      await notify();
      await scheduler().tick();
      const at = clock.now();
      expect(await recordDeliveryReceipt(pool, shop.ctx, { providerMessageId: 'wa-stub-1', status: 'delivered', at })).toBe(true);
      expect((await row('whatsapp')).status).toBe('delivered');
      expect(await recordDeliveryReceipt(pool, shop.ctx, { providerMessageId: 'wa-stub-1', status: 'read', at })).toBe(true);
      expect(await row('whatsapp')).toMatchObject({ status: 'read', read_at: at });
      expect(await recordDeliveryReceipt(pool, shop.ctx, { providerMessageId: 'wa-stub-1', status: 'delivered', at })).toBe(false);
      expect((await row('whatsapp')).status).toBe('read');
    });

    it('AC3: read before delivered ends as read', async () => {
      const { shop, scheduler, notify, row, clock } = await setup({ channels: 'notify_whatsapp = true, notify_email = false' });
      await notify();
      await scheduler().tick();
      await recordDeliveryReceipt(pool, shop.ctx, { providerMessageId: 'wa-stub-1', status: 'read', at: clock.now() });
      await recordDeliveryReceipt(pool, shop.ctx, { providerMessageId: 'wa-stub-1', status: 'delivered', at: clock.now() });
      expect((await row('whatsapp')).status).toBe('read');
    });

    it('AC4: a kind with no approved WhatsApp template gets no whatsapp row; the app row exists', async () => {
      const { shop, notify } = await setup({ channels: 'notify_whatsapp = true, notify_email = false' });
      await pool.query("update notification_templates set whatsapp_template_ref = null where shop_id = $1 and kind = 'parcel_problem'", [
        shop.shopId,
      ]);
      const created = await notify('parcel_problem', { batchId: 'BATCH-2026-044', raisedByName: 'Rajesh Verma', note: 'Short' });
      expect(created.map((c) => c.channel)).toEqual(['app']);
    });

    it('quiet hours: a WhatsApp notice made at 22:00 shop time is due at 09:00; email is not held', async () => {
      const whatsapp = new StubWhatsAppSender(() => {});
      const { shop, notify, scheduler, clock, transport } = await setup({ whatsapp, at: '2026-11-21T16:30:00.000Z' });
      const created = await notify();
      const due = async (channel: string) =>
        (
          await pool.query<{ due_at: Date }>(`select due_at from pending_jobs where shop_id = $1 and job_name = 'notify-deliver' and run_key = $2`, [
            shop.shopId,
            created.find((c) => c.channel === channel)?.id,
          ])
        ).rows[0].due_at.toISOString();
      expect(await due('whatsapp')).toBe('2026-11-22T03:30:00.000Z');
      expect(await due('email')).toBe('2026-11-21T16:30:00.000Z');
      await scheduler().tick();
      expect(transport.sent).toHaveLength(1);
      expect(whatsapp.sent).toHaveLength(0);
      clock.set('2026-11-22T03:30:00.000Z');
      await scheduler().tick();
      expect(whatsapp.sent).toHaveLength(1);
    });
  });

  describe('S14 retries', () => {
    it('AC1: an email that fails on attempt 1 and succeeds on attempt 2 ends sent with attempts 2', async () => {
      const { scheduler, notify, row, clock } = await setup({
        transport: fakeTransport({ failures: 1 }),
        channels: 'notify_whatsapp = false, notify_email = true',
      });
      await notify();
      await scheduler().tick();
      clock.advance(30_000);
      await scheduler().tick();
      expect(await row('email')).toMatchObject({ status: 'sent', attempts: 2 });
    });

    it('AC2, AC3, AC5 and the backoff: every attempt fails, each wait is longer, then failed and reported without phone or text; the app row stays; no more retries', async () => {
      const whatsapp = failingWhatsApp();
      const { shop, scheduler, notify, row, clock, failures } = await setup({ whatsapp, channels: 'notify_whatsapp = true, notify_email = false' });
      const created = await notify();
      const runKey = created.find((c) => c.channel === 'whatsapp')?.id;
      const waits: number[] = [];
      for (let attempt = 1; attempt <= 5; attempt++) {
        await scheduler().tick();
        const { rows } = await pool.query<{ next_attempt_at: Date | null; status: string }>(
          `select next_attempt_at, status from pending_jobs where shop_id = $1 and run_key = $2`,
          [shop.shopId, runKey],
        );
        if (rows[0].next_attempt_at && rows[0].status === 'pending') {
          waits.push(rows[0].next_attempt_at.getTime() - clock.now().getTime());
          clock.set(rows[0].next_attempt_at);
        }
      }
      expect(whatsapp.calls).toBe(5);
      expect(waits).toHaveLength(4);
      for (let i = 1; i < waits.length; i++) expect(waits[i]).toBeGreaterThan(waits[i - 1]);
      const wa = await row('whatsapp');
      expect(wa).toMatchObject({ status: 'failed', attempts: 5 });
      expect(failures).toHaveLength(1);
      expect(failures[0]).toEqual({
        shopId: shop.shopId,
        notificationId: wa.code,
        kind: 'parcel_mismatch',
        templateRef: 'jgd_parcel_mismatch',
        channel: 'whatsapp',
        error: expect.any(String),
        errorCode: 'send_error',
      });
      expect(JSON.stringify(failures)).not.toMatch(/98410|33333|will not weigh up/);
      expect((await row('app')).status).toBe('queued');
      clock.advance(3600_000);
      await scheduler().tick();
      expect(whatsapp.calls).toBe(5);
    });

    it('AC4: a retry that takes the run over while the late original is still sending sends one message', async () => {
      let open: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        open = resolve;
      });
      const transport = fakeTransport({ gate });
      const { scheduler, notify, row, clock } = await setup({ transport, channels: 'notify_whatsapp = false, notify_email = true' });
      await notify();
      const original = scheduler('original').tick();
      for (let i = 0; i < 100 && transport.calls() === 0; i++) await new Promise((r) => setTimeout(r, 10));
      expect(transport.calls()).toBe(1);
      (clock as ManualClock).advance(61_000);
      const retry = scheduler('retry').tick();
      await new Promise((r) => setTimeout(r, 100));
      open();
      await Promise.all([original, retry]);
      expect(transport.sent).toHaveLength(1);
      expect((await row('email')).status).toBe('sent');
    });
  });

  it('is a delay job with 5 attempts', () => {
    const job: JobDefinition = notifyDeliverJob({ pool, email: gmailEmailSender(CREDS, fakeTransport().create), whatsapp: new StubWhatsAppSender(() => {}) });
    expect([job.name, job.schedule.kind, job.maxAttempts]).toEqual(['notify-deliver', 'delay', 5]);
  });
});
