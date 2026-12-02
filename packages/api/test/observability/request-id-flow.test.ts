/**
 * One request id across services (EP-37-S1 AC2, AC5). A request records a live event and a
 * lead.sla_passed outbox row; the live publisher stamps the live row, the notification consumer
 * turns the late lead into Sanjay Seth's app and WhatsApp notices, and the scheduler runs the
 * WhatsApp send. The api, notifications, jobs, whatsapp and live lines all carry the request's
 * id. A scheduled run with no request gets an id of its own and service jobs.
 *
 * Propose edit and the real edit-token send wait on EP-25 and EP-12 (FU-EP37-05); the late-lead
 * WhatsApp notice exercises the same EP-11 path.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testJob } from '../jobs/job-test-helpers.js';
import { emitOutboxEvent } from '../../src/jobs/outbox.js';
import { createScheduler } from '../../src/jobs/scheduler.js';
import { emitLiveEvent } from '../../src/live/emit-live-event.js';
import { createLivePublisher } from '../../src/live/publisher.js';
import { disabledEmailSender } from '../../src/notifications/email-sender.js';
import { createNotificationConsumer } from '../../src/notifications/event-consumer.js';
import { notifyDeliverJob } from '../../src/notifications/notify-deliver.js';
import { StubWhatsAppSender } from '../../src/notifications/whatsapp-sender.js';
import type { HandlerMap } from '../../src/pipeline/registry.js';
import { fixedClock } from '../../src/pipeline/server-clock.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, newUser, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { captureLogger, type LogCapture } from './log-capture.js';

const LEAD = 'LD-2026-801';

describeDb('one request id across api, notifications, jobs, WhatsApp and live (EP-37-S1)', () => {
  let h: Harness;
  let capture: LogCapture;
  const clock = fixedClock(SERVER_NOW);
  const whatsapp = new StubWhatsAppSender(() => {});
  beforeAll(async () => {
    capture = captureLogger();
    const handlers = {
      // A counter action that changes something live and passes a lead's timer.
      async stockOutPiece(tx, ctx) {
        await emitLiveEvent(tx, ctx.shop, 'metal_pool.changed', { entityId: 'POOL-22K', entityVersion: 1, at: ctx.at });
        await emitOutboxEvent(tx.client, ctx.shop, 'lead.sla_passed', { leadId: LEAD }, ctx.at);
        return { ok: true };
      },
    } as HandlerMap;
    h = await startHarness({ logger: capture.logger, handlers });
    await newUser(h.pool, h.shop, { name: 'Sanjay Seth', role: 'owner', phone: '+91 98410 33333', email: 'sanjay.seth@example.com' });
    await h.pool.query(
      `update settings set late_lead_audience = 'owner_only', notify_whatsapp = true, notify_app = true, notify_email = false
        where shop_id = $1`,
      [h.shop.shopId],
    );
    await h.pool.query(
      `insert into leads (shop_id, code, title, source, state, arrived_at, customer_name, phone)
       values ($1, $2, 'Sharma wedding enquiry', 'whatsapp', 'needs_glance', now(), 'Priya Sharma', '+91 90000 00001')`,
      [h.shop.shopId, LEAD],
    );
  });
  afterAll(async () => {
    await h?.close();
  });

  it('AC2: the api, notification, job, WhatsApp send and live publish lines share the request id', async () => {
    const res = await fetch(`${h.base}/api/ops/stockOutPiece`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: `gs_session=${h.session}` },
      body: JSON.stringify({ pieceId: 'TAG-ANY' }),
    });
    expect(res.status).toBe(200);
    const requestId = res.headers.get('x-request-id') ?? '';
    await capture.waitFor((l) => l.requestId === requestId && l.service === 'api');

    const shopIds = [h.shop.shopId];
    const publisher = createLivePublisher({ pool: h.pool, clock, log: () => {}, logger: capture.logger, shopIds });
    expect((await publisher.stamp()).length).toBeGreaterThan(0);
    const consumer = createNotificationConsumer({ pool: h.pool, clock, log: () => {}, logger: capture.logger, shopIds });
    expect(await consumer.drain()).toBeGreaterThan(0);
    const deliver = notifyDeliverJob({ pool: h.pool, email: disabledEmailSender, whatsapp, logger: capture.logger, log: () => {} });
    const scheduler = createScheduler({ pool: h.pool, clock, jobs: [deliver], shopIds, log: () => {}, logger: capture.logger });
    expect(await scheduler.tick()).toBeGreaterThan(0);
    // The notice's own live event ("Notification changed") is published under the same id too.
    await publisher.stamp();

    expect(whatsapp.sent).toHaveLength(1);
    const mine = capture.lines().filter((l) => l.requestId === requestId);
    const services = new Set(mine.map((l) => l.service));
    for (const service of ['api', 'notifications', 'jobs', 'whatsapp', 'live']) expect(services, service).toContain(service);
    expect(mine.find((l) => l.service === 'api')).toMatchObject({ operation: 'stockOutPiece', outcome: 'ok', role: 'staff' });
    expect(mine.find((l) => l.service === 'notifications' && l.operation === 'lead.sla_passed')).toMatchObject({ outcome: 'ok' });
    expect(mine.find((l) => l.service === 'jobs')).toMatchObject({ operation: 'notify-deliver', outcome: 'ok' });
    const send = mine.find((l) => l.service === 'whatsapp');
    expect(send).toMatchObject({ operation: 'send', outcome: 'ok', detail: { templateRef: 'jgd_lead_late' } });
    expect((send?.detail as { notificationId?: string } | undefined)?.notificationId).toMatch(/^NT-/);
    expect(mine.find((l) => l.service === 'live' && (l.detail as { topic: string }).topic === 'metal_pool.changed')).toMatchObject({
      operation: 'publish',
      outcome: 'ok',
    });
    // The background lines name no actor: they did not borrow the request's session.
    expect(mine.filter((l) => l.service !== 'api').every((l) => l.actorId === undefined)).toBe(true);
    // The rows themselves carry the id.
    const { rows } = await h.pool.query<{ n: string }>(
      `select count(*) as n from pending_jobs where shop_id = $1 and job_name = 'notify-deliver' and request_id = $2`,
      [h.shop.shopId, requestId],
    );
    expect(Number(rows[0].n)).toBe(1);
    // No phone number, email address or customer name reached any line.
    const text = capture.raw.join('\n');
    for (const secret of ['98410', 'sanjay.seth@example.com', 'Priya', '90000']) expect(text).not.toContain(secret);
  });

  describe('AC5', () => {
    it('a scheduled run with no request gets its own request id, service jobs and the job name', async () => {
      const jobCapture = captureLogger();
      const probe = testJob('ep37-probe', async () => {}, { schedule: { kind: 'every', minutes: 15 } });
      const scheduler = createScheduler({ pool: h.pool, clock, jobs: [probe], shopIds: [h.shop.shopId], log: () => {}, logger: jobCapture.logger });
      expect(await scheduler.tick()).toBe(1);
      const lines = jobCapture.lines();
      expect(lines).toHaveLength(1);
      expect(lines[0]).toMatchObject({ service: 'jobs', operation: 'ep37-probe', outcome: 'ok' });
      expect(lines[0].requestId).toMatch(/^[0-9a-f-]{36}$/);
      expect(capture.lines().some((l) => l.requestId === lines[0].requestId)).toBe(false);
      expect((lines[0].detail as { runCode: string }).runCode).toMatch(/^RUN-/);
    });
  });
});
