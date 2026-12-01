/**
 * Late-lead escalation (EP-11-S6 AC2, S7): staff are told at 17:00 (Asia/Kolkata); after the
 * escalation wait (4 hours by default) the owner is told once, only if nobody acted on the lead.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leadEscalationJob } from '../../src/notifications/lead-escalation.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { addNotifyLead, emitOutbox, notificationsOf, notifyConsumer, notifyShop, setSettings, whoGot } from './notify-test-helpers.js';

/** 17:00 shop time. */
const FIVE_PM = '2026-11-21T11:30:00.000Z';
const HOUR = 3600_000;

describeDb('EP-11-S7 escalation of a late lead to the owner', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });

  /** A shop whose staff were told at 17:00 that the lead passed its SLA. */
  async function lateLead(opts: { minutes?: number; audience?: 'owner_only' } = {}) {
    const shop = await notifyShop(pool);
    if (opts.minutes) await setSettings(pool, shop, 'lead_escalation_minutes = $2', [opts.minutes]);
    if (opts.audience) await setSettings(pool, shop, "late_lead_audience = 'owner_only'");
    const clock = manualClock(FIVE_PM);
    const leadId = await addNotifyLead(pool, shop, 'LD-2026-214', 'Bulk chain order from Erode');
    await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-214' }, clock.now());
    await notifyConsumer(pool, clock, shop).drain();
    const ownerNotices = async () => (await notificationsOf(pool, shop, 'lead_late')).filter((r) => r.recipient_user_id === shop.sanjay.id);
    const timer = async () =>
      (
        await pool.query<{ escalate_at: Date; escalated: boolean }>(
          'select escalate_at, escalated from lead_escalations where shop_id = $1 and lead_id = $2',
          [shop.shopId, leadId],
        )
      ).rows[0];
    return { shop, clock, leadId, ownerNotices, timer, scheduler: makeScheduler(pool, clock, shop, [leadEscalationJob]) };
  }

  it('S6 AC2: notifying staff schedules the escalation timer, keyed by the lead', async () => {
    const { shop, leadId, timer, ownerNotices } = await lateLead();
    expect((await timer()).escalate_at.toISOString()).toBe(new Date(Date.parse(FIVE_PM) + 4 * HOUR).toISOString());
    const { rows } = await pool.query(
      `select due_at, idempotency_key, status from pending_jobs where shop_id = $1 and job_name = 'lead-escalation' and run_key = $2`,
      [shop.shopId, leadId],
    );
    expect(rows).toEqual([{ due_at: new Date(Date.parse(FIVE_PM) + 4 * HOUR), idempotency_key: 'LD-2026-214:escalate', status: 'pending' }]);
    expect(await ownerNotices()).toEqual([]);
  });

  describe('AC1', () => {
    it('at 17:00 plus 4 hours (the default wait) a still-unopened lead gives Sanjay one late notice per channel, and the flag is set', async () => {
      const { shop, clock, scheduler, ownerNotices, timer } = await lateLead();
      clock.set(new Date(Date.parse(FIVE_PM) + 4 * HOUR - 60_000));
      await scheduler.tick();
      expect(await ownerNotices()).toEqual([]);
      clock.set(new Date(Date.parse(FIVE_PM) + 4 * HOUR));
      await scheduler.tick();
      const rows = await ownerNotices();
      expect(whoGot(rows, shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
      expect(rows.every((r) => r.notice_group === 'late' && r.source_key.startsWith('escalate:'))).toBe(true);
      expect((await timer()).escalated).toBe(true);
    });

    it('a configured wait (90 minutes) is used when it is set', async () => {
      const { clock, scheduler, ownerNotices } = await lateLead({ minutes: 90 });
      clock.set(new Date(Date.parse(FIVE_PM) + 90 * 60_000));
      await scheduler.tick();
      expect((await ownerNotices()).length).toBe(2);
    });
  });

  it('AC2: a lead moved to being_worked before the wait ends tells the owner nothing', async () => {
    const { shop, leadId, clock, scheduler, ownerNotices, timer } = await lateLead();
    await pool.query(`update leads set state = 'being_worked' where shop_id = $1 and id = $2`, [shop.shopId, leadId]);
    clock.set(new Date(Date.parse(FIVE_PM) + 4 * HOUR));
    await scheduler.tick();
    expect(await ownerNotices()).toEqual([]);
    expect((await timer()).escalated).toBe(false);
  });

  it('AC3: two scheduler workers firing the same timer give one notice per channel', async () => {
    const { shop, clock, scheduler, ownerNotices } = await lateLead();
    const other = makeScheduler(pool, clock, shop, [leadEscalationJob], { workerId: 'second-worker' });
    clock.set(new Date(Date.parse(FIVE_PM) + 4 * HOUR));
    await Promise.all([scheduler.tick(), other.tick()]);
    await Promise.all([scheduler.tick(), other.tick()]);
    expect(whoGot(await ownerNotices(), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
  });

  it('AC4: after the scheduler was down past the due time, the timer fires once on catch-up', async () => {
    const { shop, clock, scheduler, ownerNotices } = await lateLead();
    clock.set(new Date(Date.parse(FIVE_PM) + 20 * HOUR));
    await scheduler.tick();
    await scheduler.tick();
    expect(whoGot(await ownerNotices(), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
  });

  it('AC5: with owner_only no escalation timer is created', async () => {
    const { shop, timer } = await lateLead({ audience: 'owner_only' });
    expect(await timer()).toBeUndefined();
    const { rows } = await pool.query(`select 1 from pending_jobs where shop_id = $1 and job_name = 'lead-escalation'`, [shop.shopId]);
    expect(rows).toEqual([]);
  });
});
