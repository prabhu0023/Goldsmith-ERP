/**
 * Failed-send alerts (EP-37-S5) and failed account emails (FU-048). The edit-token send is driven
 * through the real notify-deliver job and scheduler with a WhatsApp sender that always fails; the
 * edit_token template is inserted by the test, since its producer (EP-25) is not built yet.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { recordingAccountMailer } from '../../../src/notifications/account-email-record.js';
import { StubEmailSender } from '../../../src/notifications/email-sender.js';
import { createNotifications, recordAccountEmail } from '../../../src/notifications/notification-store.js';
import { type DeliveryFailure, notifyDeliverJob } from '../../../src/notifications/notify-deliver.js';
import type { WhatsAppSender } from '../../../src/notifications/whatsapp-sender.js';
import { emailFailedAlert, sendFailedAlert } from '../../../src/observability/alerts/alert-route.js';
import { describeDb, testPool } from '../../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../../jobs/job-test-helpers.js';
import { inTx, type NotifyShop, notificationsOf, notifyShop, setSettings } from '../../notifications/notify-test-helpers.js';
import { ALERT_EMAIL, alertsOf, testRoute } from './alert-test-helpers.js';

const DAY = '2026-11-21T06:00:00.000Z'; // 11:30 in the shop
const TOKEN = 'TKN7Q2X9';
const PHONE_PARTS = /98410|33333/;

/** A WhatsApp sender failing the first `failures` sends (all of them by default) with Meta error 131026. */
function failingWhatsApp(failures = Number.POSITIVE_INFINITY): WhatsAppSender & { calls: number } {
  let left = failures;
  const s = {
    calls: 0,
    async send() {
      s.calls += 1;
      if (left > 0) {
        left -= 1;
        throw Object.assign(new Error('Message undeliverable to +91 98410 33333'), { code: 131026 });
      }
      return { providerMessageId: `wamid-${s.calls}` };
    },
  };
  return s;
}

describeDb('EP-37-S5 failed-send alerts', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });

  async function editTokenShop(): Promise<NotifyShop> {
    const shop = await notifyShop(pool, 'Send alerts shop');
    await setSettings(pool, shop, 'notify_whatsapp = true, notify_app = true, notify_email = false');
    await pool.query(
      `insert into notification_templates (shop_id, kind, notice_group, text, whatsapp_template_ref)
       values ($1, 'edit_token', 'signature', 'Edit code for {tagNo}: {token}', 'jgd_edit_token')`,
      [shop.shopId],
    );
    return shop;
  }

  /** Queue an edit-token WhatsApp to Sanjay Seth and run notify-deliver until it ends. */
  async function sendEditToken(whatsapp: WhatsAppSender) {
    const shop = await editTokenShop();
    const clock = manualClock(DAY);
    const t = testRoute(pool, clock);
    const failures: DeliveryFailure[] = [];
    const job = notifyDeliverJob({
      pool,
      email: new StubEmailSender(() => {}),
      whatsapp,
      log: () => {},
      logger: t.capture.logger,
      reportDeliveryFailure: async (f) => {
        failures.push(f);
        await t.route.raise(sendFailedAlert(f));
      },
    });
    const scheduler = makeScheduler(pool, clock, shop, [job], { logger: t.capture.logger });
    const created = await inTx(pool, (tx) =>
      createNotifications(tx, shop.ctx, {
        sourceKey: `evt-${Math.random()}`,
        sourceEventName: 'Edit proposed',
        kind: 'edit_token',
        entityType: 'piece',
        entityId: 'TAG-2026-0042',
        variables: { tagNo: 'TAG-2026-0042', token: TOKEN },
        recipients: [shop.sanjay.id],
        at: clock.now(),
      }),
    );
    const runKey = created.find((c) => c.channel === 'whatsapp')?.id;
    for (let attempt = 1; attempt <= 5; attempt++) {
      await scheduler.tick();
      const { rows } = await pool.query<{ next_attempt_at: Date | null; status: string }>(
        'select next_attempt_at, status from pending_jobs where shop_id = $1 and run_key = $2',
        [shop.shopId, runKey],
      );
      if (rows[0].status !== 'pending' || !rows[0].next_attempt_at) break;
      clock.set(rows[0].next_attempt_at);
    }
    return { shop, clock, ...t, failures };
  }

  it('AC1, AC2: an edit-token send failing its last retry gives one high alert naming edit token, the template and the error code; no phone or token anywhere', async () => {
    const whatsapp = failingWhatsApp();
    const { shop, mails, capture, failures } = await sendEditToken(whatsapp);
    expect(whatsapp.calls).toBe(5);
    expect(failures).toHaveLength(1);
    const alerts = await alertsOf(pool, shop);
    expect(alerts).toHaveLength(1);
    const [alert] = alerts;
    expect(alert).toMatchObject({
      kind: 'send_failed',
      subject: 'edit token send failed',
      severity: 'high',
      error_code: '131026',
      ref: failures[0].notificationId,
      count: 1,
      status: 'open',
      send_count: 1,
    });
    expect(alert.code).toMatch(/^AL-2026-\d{5}$/);
    expect(alert.message).toContain('edit token');
    expect(alert.message).toContain('template jgd_edit_token');
    expect(mails.sent).toHaveLength(1);
    expect(mails.sent[0].to).toBe(ALERT_EMAIL);
    expect(mails.sent[0].subject).toBe('[JGD alert] high send_failed edit token send failed');
    expect(mails.sent[0].text).toContain('Error code: 131026');
    expect(mails.sent[0].text).toContain('2026-11-21');
    expect(mails.sent[0].text).toContain('Asia/Kolkata');
    // The owner is told in the app as well.
    const notices = await notificationsOf(pool, shop, 'ops_alert');
    expect(notices.map((n) => [n.recipient_user_id, n.channel])).toEqual([[shop.sanjay.id, 'app']]);
    const everything = JSON.stringify([alerts, mails.sent, notices.map((n) => n.variables), capture.raw]);
    expect(everything).not.toMatch(PHONE_PARTS);
    expect(everything).not.toContain(TOKEN);
    expect(capture.lines().some((l) => l.service === 'alerts' && l.operation === 'raise')).toBe(true);
  });

  it('AC3: 30 wish failures reported in the same run give one grouped alert with count 30 and one email', async () => {
    const shop = await notifyShop(pool, 'Wish alerts shop');
    const clock = manualClock('2026-11-21T03:31:00.000Z');
    const { route, mails } = testRoute(pool, clock);
    for (let i = 1; i <= 30; i++) {
      clock.advance(1000);
      await route.raise(
        sendFailedAlert({
          shopId: shop.shopId,
          notificationId: `NT-2026-${String(i).padStart(5, '0')}`,
          kind: 'wish_birthday',
          templateRef: 'jgd_wish_birthday',
          channel: 'whatsapp',
          error: 'Provider down',
          errorCode: '131026',
        }),
      );
    }
    const alerts = await alertsOf(pool, shop);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ subject: 'wish send failed', severity: 'normal', count: 30 });
    expect(mails.sent).toHaveLength(1);
    // Not an edit token: no owner notice.
    expect(await notificationsOf(pool, shop, 'ops_alert')).toEqual([]);
  });

  it('AC4: a send failing once and then succeeding on retry raises no alert', async () => {
    const whatsapp = failingWhatsApp(1);
    const { shop, mails, failures } = await sendEditToken(whatsapp);
    expect(whatsapp.calls).toBe(2);
    expect(failures).toEqual([]);
    expect(await alertsOf(pool, shop)).toEqual([]);
    expect(mails.sent).toEqual([]);
  });

  it('AC5: a broadcast failure names broadcast', () => {
    const alert = sendFailedAlert({
      shopId: 'shop',
      notificationId: 'NT-2026-00077',
      kind: 'broadcast_offer',
      templateRef: 'jgd_broadcast_offer',
      channel: 'whatsapp',
      error: 'Message failed to send',
      errorCode: '131000',
    });
    expect(alert).toMatchObject({ kind: 'send_failed', subject: 'broadcast send failed', severity: 'normal', notifyOwner: false });
    expect(sendFailedAlert({ ...alertBase(), kind: 'parcel_mismatch' }).subject).toBe('alert send failed');
  });

  it('FU-048: a failed activation email raises email_failed naming activation, without the address', async () => {
    const shop = await notifyShop(pool, 'Account email alerts shop');
    const clock = manualClock(DAY);
    const { route, mails } = testRoute(pool, clock);
    const client = await pool.connect();
    let notificationId: string | null;
    try {
      notificationId = await recordAccountEmail(client, shop, { userId: shop.rajesh.id, linkId: `link-${Math.random()}`, purpose: 'activation', at: clock.now() });
    } finally {
      client.release();
    }
    const mailer = recordingAccountMailer(
      pool,
      {
        async send() {
          throw Object.assign(new Error('Invalid login for rajesh.verma@example.com'), { code: 'EAUTH' });
        },
      },
      clock,
      async (f) => {
        await route.raise(emailFailedAlert(f));
      },
    );
    await expect(
      mailer.send({
        to: 'rajesh.verma@example.com',
        toMasked: 'r•••@example.com',
        subject: 'Set your JGD password',
        text: 'Open https://jgd.example/activate#token=abc',
        link: 'https://jgd.example/activate#token=abc',
        at: clock.now(),
        shopId: shop.shopId,
        notificationId,
      }),
    ).rejects.toThrow();
    const alerts = await alertsOf(pool, shop);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({ kind: 'email_failed', subject: 'activation email failed', error_code: 'EAUTH' });
    expect(alerts[0].message).toContain('activation');
    const text = JSON.stringify([alerts, mails.sent]);
    expect(text).not.toMatch(/rajesh\.verma|r•••|activate|token=abc/);
  });
});

function alertBase(): DeliveryFailure {
  return { shopId: 'shop', notificationId: 'NT-2026-00001', kind: 'x', templateRef: null, channel: 'whatsapp', error: 'e', errorCode: 'send_error' };
}
