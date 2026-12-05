/**
 * Schedule a broadcast for later and cancel it (EP-34-S10). The time is picked in Asia/Kolkata
 * (18:00 on 14 March 2026 is 12:30 UTC) and the broadcast-schedule job starts it through the same
 * path as Send, as System "Scheduler", on the test's clock, with a FakeWhatsAppProvider.
 */
import { BROADCAST_MESSAGES } from '@goldsmith/shared';
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import {
  addGroup,
  addNamed,
  broadcastAudit,
  broadcastOf,
  type BroadcastClockHarness,
  ledgerForOptedIn,
  optOut,
  recipientsOf,
  runBroadcastJobs,
  startBroadcastClockHarness,
  storeBroadcastTemplates,
} from './broadcast-test-helpers.js';

const SIX_PM = '2026-03-14T12:30:00.000Z';

async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>): Promise<void> {
  const h = await startBroadcastClockHarness();
  try {
    await storeBroadcastTemplates(h, 'approved', h.fake);
    await fn(h);
  } finally {
    await h.close();
  }
}
const draftOf = async (h: BroadcastClockHarness, audience = 'VIP Bridal') => {
  const res = await h.asStaff('createBroadcastDraft', { audience, templateId: 'new' });
  return { id: res.body.id as string, version: 1 };
};
const schedule = (h: BroadcastClockHarness, d: { id: string; version: number }, sendAt: string) =>
  h.asStaff('scheduleBroadcast', { broadcastId: d.id, version: d.version, sendAt });
const jobsOf = async (h: BroadcastClockHarness, name: string) =>
  (await h.pool.query<{ run_key: string; due_at: Date; status: string }>(`select run_key, due_at, status from pending_jobs where shop_id = $1 and job_name = $2 order by run_key`, [h.shop.shopId, name])).rows;

describeDb('Schedule a broadcast (EP-34-S10)', () => {
  it('AC1: 18:00 Asia/Kolkata is stored as 12:30 UTC, the broadcast is scheduled, one job is due then, and broadcast_scheduled is written', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      const d = await draftOf(h);
      const res = await schedule(h, d, '2026-03-14T18:00');
      expect(res).toEqual({ status: 200, body: { ok: true, version: 2, scheduledFor: SIX_PM } });
      expect(await broadcastOf(h, d.id)).toMatchObject({ status: 'scheduled', scheduled_for: new Date(SIX_PM) });
      expect(await jobsOf(h, 'broadcast-schedule')).toEqual([{ run_key: d.id, due_at: new Date(SIX_PM), status: 'pending' }]);
      const [entry] = await broadcastAudit(h, 'broadcast_scheduled');
      expect(entry).toMatchObject({
        actor_name: 'Rajesh Verma',
        entity_id: d.id,
        before_value: null,
        after_value: { scheduledFor: SIX_PM, audience: 'VIP Bridal', pieceIds: [] },
      });
      // Nothing goes before the time.
      expect(await runBroadcastJobs(h)).toBe(0);
      expect(h.fake.calls).toEqual([]);
    }));

  it('AC2: at the time it sends to the audience as it is then: an opt-out in between gets nothing, a new opt-in gets it; the entry is System "Scheduler"', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      expect((await schedule(h, d, '2026-03-14T18:00')).status).toBe(200);
      const first = await h.pool.query<{ id: string }>(`select id from customers where shop_id = $1 order by code limit 1`, [h.shop.shopId]);
      await optOut(h, first.rows[0].id);
      const late = await addNamed(h, 'Late Joiner', 'VIP Bridal', true);
      await ledgerForOptedIn(h);
      h.clock.set(new Date(SIX_PM));
      await runBroadcastJobs(h);
      const rows = await recipientsOf(h, d.id);
      expect(rows.map((r) => r.customer_code)).toContain(late.code);
      expect(rows).toHaveLength(3);
      expect(h.fake.delivered).toHaveLength(3);
      expect(await broadcastOf(h, d.id)).toMatchObject({ status: 'sent', recipient_count: 3, skipped_count: 1 });
      const [entry] = await broadcastAudit(h, 'broadcast_sent');
      expect(entry).toMatchObject({ actor_id: null, actor_name: 'Scheduler', entity_id: d.id });
    }));

  it('AC3: a time in the past is refused with "Pick a time in the future."; a text that is not a date is a validation error', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 2, notOptedIn: 0 });
      const d = await draftOf(h);
      expect(await schedule(h, d, '2026-03-14T11:00')).toEqual({ status: 422, body: { code: 'rule_refused', message: BROADCAST_MESSAGES.pickFuture } });
      expect(await schedule(h, d, '2026-03-14T17:00')).toMatchObject({ status: 200 });
      for (const bad of ['tomorrow', '2026-03-14 18:00', '2026-02-30T10:00', '2026-03-14T25:00']) {
        const res = await schedule(h, { id: d.id, version: 2 }, bad);
        expect(res.status, bad).toBe(400);
        expect(res.body).toMatchObject({ code: 'validation', field: 'sendAt' });
      }
      expect((await broadcastOf(h, d.id)).scheduled_for).toEqual(new Date('2026-03-14T11:30:00.000Z'));
    }));

  it('a save that carries an older version is a conflict; a sent broadcast cannot be scheduled', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 2, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      expect((await schedule(h, { id: d.id, version: 7 }, '2026-03-14T18:00')).status).toBe(409);
      expect((await h.asStaff('sendBroadcast', { broadcastId: d.id, version: 1 }, 'k')).status).toBe(200);
      expect(await schedule(h, { id: d.id, version: 2 }, '2026-03-14T18:00')).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: BROADCAST_MESSAGES.alreadySent },
      });
    }));

  it('AC4: cancel returns it to a draft, cancels the job and writes broadcast_scheduled from scheduled to draft; nothing is sent later', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      expect(await h.asStaff('cancelScheduledBroadcast', { broadcastId: d.id })).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: BROADCAST_MESSAGES.notScheduled },
      });
      expect((await schedule(h, d, '2026-03-14T18:00')).status).toBe(200);
      const res = await h.asStaff('cancelScheduledBroadcast', { broadcastId: d.id });
      expect(res).toEqual({ status: 200, body: { ok: true, version: 3 } });
      expect(await broadcastOf(h, d.id)).toMatchObject({ status: 'draft', scheduled_for: null });
      expect((await jobsOf(h, 'broadcast-schedule'))[0].status).toBe('cancelled');
      const entries = await broadcastAudit(h, 'broadcast_scheduled');
      expect(entries).toHaveLength(2);
      expect(entries.find((e) => e.before_value !== null)).toMatchObject({ before_value: { status: 'scheduled' }, after_value: { status: 'draft' } });
      h.clock.set(new Date(SIX_PM));
      await runBroadcastJobs(h);
      expect(h.fake.calls).toEqual([]);
      // Scheduled again, it runs; a broadcast that is sending cannot be cancelled.
      expect((await schedule(h, { id: d.id, version: 3 }, '2026-03-14T19:00')).status).toBe(200);
      h.clock.set(new Date('2026-03-14T13:30:00.000Z'));
      await runBroadcastJobs(h);
      expect(await h.asStaff('cancelScheduledBroadcast', { broadcastId: d.id })).toEqual({
        status: 422,
        body: { code: 'rule_refused', message: BROADCAST_MESSAGES.alreadySent },
      });
    }));

  it('AC5: a run missed during downtime sends once, however many times the scheduler ticks afterwards', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      expect((await schedule(h, d, '2026-03-14T18:00')).status).toBe(200);
      h.clock.set(new Date('2026-03-14T12:50:00.000Z'));
      await runBroadcastJobs(h);
      await runBroadcastJobs(h);
      // The job row stays after its run; a second occurrence for the same broadcast starts nothing.
      await h.pool.query(`update pending_jobs set status = 'pending', attempts = 0, run_id = null where shop_id = $1 and job_name = 'broadcast-schedule'`, [h.shop.shopId]);
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(3);
      expect(await broadcastAudit(h, 'broadcast_sent')).toHaveLength(1);
    }));

  it('a time in quiet hours is held to 09:00 and the scheduler is not refused at night', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 2, notOptedIn: 0 });
      await ledgerForOptedIn(h);
      const d = await draftOf(h);
      expect((await schedule(h, d, '2026-03-14T22:00')).status).toBe(200);
      expect((await jobsOf(h, 'broadcast-schedule'))[0].due_at).toEqual(new Date('2026-03-15T03:30:00.000Z'));
      h.clock.set(new Date('2026-03-14T17:00:00.000Z'));
      expect(await runBroadcastJobs(h)).toBe(0);
      h.clock.set(new Date('2026-03-15T03:30:00.000Z'));
      await runBroadcastJobs(h);
      expect(h.fake.delivered).toHaveLength(2);
    }));

  it('a scheduled broadcast that fails a check at its time (nobody opted in) is marked failed and sends nothing', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 2, notOptedIn: 0 });
      const d = await draftOf(h);
      expect((await schedule(h, d, '2026-03-14T18:00')).status).toBe(200);
      await h.pool.query('update customers set opted_in = false where shop_id = $1', [h.shop.shopId]);
      h.clock.set(new Date(SIX_PM));
      await runBroadcastJobs(h);
      expect((await broadcastOf(h, d.id)).status).toBe('failed');
      expect(await recipientsOf(h, d.id)).toEqual([]);
      expect(h.fake.calls).toEqual([]);
      expect(await broadcastAudit(h, 'broadcast_sent')).toEqual([]);
    }));
});
