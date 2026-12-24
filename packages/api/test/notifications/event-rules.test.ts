/**
 * The consumer and recipient rules (EP-11-S3, S4, S5, S6, S8): committed outbox rows become
 * notices for exactly the right people, once.
 */
import { KARIGAR_SAFE_VARIABLES, renderTemplate } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { karigarOverdueJob } from '../../src/jobs/handlers/karigar-overdue.js';
import { EVENT_RULES } from '../../src/notifications/event-rules.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { startLiveHarness } from '../live/live-test-helpers.js';
import { newUser } from '../support/api-harness.js';
import {
  addKarigarJobFor,
  addMismatchParcel,
  addNotifyLead,
  emitLive,
  emitOutbox,
  type NotificationRow,
  type NotifyShop,
  notificationsOf,
  notifyConsumer,
  notifyShop,
  setSettings,
  whoGot,
} from './notify-test-helpers.js';

const NOW = '2026-11-21T10:00:00.000Z';

describeDb('EP-11 event consumer and recipient rules', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });

  /** A fresh shop, a consumer on it, and a reader of the notices of one source row. */
  async function setup() {
    const shop = await notifyShop(pool);
    const clock = manualClock(NOW);
    const logged: string[] = [];
    const consumer = notifyConsumer(pool, clock, shop, { log: (m) => logged.push(m) });
    const lastSource = async (): Promise<NotificationRow[]> => {
      const all = await notificationsOf(pool, shop);
      const last = all.at(-1)?.source_key;
      return all.filter((r) => r.source_key === last);
    };
    return { shop, clock, consumer, logged, lastSource };
  }

  const textOf = async (shop: NotifyShop, row: NotificationRow) => {
    const { rows } = await pool.query<{ text: string }>('select text from notification_templates where shop_id = $1 and kind = $2', [
      shop.shopId,
      row.kind,
    ]);
    return renderTemplate(rows[0].text, row.variables as Record<string, string | number>);
  };

  describe('S3', () => {
    it('AC1: each consumed event has a rule; a kind with no rule is logged and ignored', async () => {
      for (const topic of ['parcel.stopped', 'edit.proposed', 'lead.alert', 'lead.sla_passed', 'karigar_job.status_changed', 'karigar_job.overdue']) {
        expect(Object.hasOwn(EVENT_RULES, topic), topic).toBe(true);
      }
      const { shop, consumer, logged } = await setup();
      await pool.query(`insert into outbox_events (shop_id, topic, payload, created_at) values ($1, 'scale.calibrated', '{}', now())`, [
        shop.shopId,
      ]);
      expect(await consumer.drain()).toBe(1);
      expect(logged).toEqual(['[notify] no rule for scale.calibrated; ignored']);
      expect(await notificationsOf(pool, shop)).toEqual([]);
      const left = await pool.query('select 1 from outbox_events where shop_id = $1 and notified_at is null', [shop.shopId]);
      expect(left.rows).toEqual([]);
    });

    it('AC2: a job status change for MO-2026-118 reaches Vijay Kumar (KG-04), not Lakshmi Devi or Mahesh Soni', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addKarigarJobFor(pool, shop, 'MO-2026-118', shop.vijay.karigarId);
      await emitLive(pool, shop, 'karigar_job.status_changed', { entityId: 'MO-2026-118', entityVersion: 2, at: new Date(NOW), karigarUserId: shop.vijay.id });
      await consumer.drain();
      const got = whoGot(await lastSource(), shop);
      expect(got).toContain('Vijay Kumar app');
      expect(got.some((g) => g.startsWith('Lakshmi') || g.startsWith('Mahesh'))).toBe(false);
    });

    it('AC3 and AC4: a late lead reaches no karigar and no deactivated staff user', async () => {
      const { shop, consumer, lastSource } = await setup();
      await pool.query(`update users set status = 'deactivated' where id = $1`, [shop.deepak.id]);
      await addNotifyLead(pool, shop, 'LD-2026-301', 'Sharma wedding enquiry');
      await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-301' }, new Date(NOW));
      await consumer.drain();
      expect(whoGot(await lastSource(), shop)).toEqual(['Rajesh Verma app']);
    });

    it('AC5: the audience setting is read when the event is processed', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addNotifyLead(pool, shop, 'LD-2026-302', 'Bulk chain order from Erode');
      await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-302' }, new Date(NOW));
      await setSettings(pool, shop, "late_lead_audience = 'owner_only'");
      await consumer.drain();
      expect(whoGot(await lastSource(), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
    });
  });

  describe('S4', () => {
    it('several owners: a stopped parcel gives each active owner an app notice and nobody else', async () => {
      const { shop, consumer, lastSource } = await setup();
      const meera = await newUser(pool, shop, { name: 'Meera Iyer', role: 'owner' });
      await addMismatchParcel(pool, shop, 'BATCH-2026-044', shop.mahesh.karigarId);
      await emitLive(pool, shop, 'parcel.stopped', { entityId: 'BATCH-2026-044', parcelId: 'BATCH-2026-044', entityVersion: 3, at: new Date(NOW) });
      await consumer.drain();
      const app = (await lastSource()).filter((r) => r.channel === 'app');
      expect(app.map((r) => r.recipient_user_id).sort()).toEqual([shop.sanjay.id, meera].sort());
    });
    it('AC1: a mismatch stop gives Sanjay one signature notice per enabled channel, as on mockup 13', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addMismatchParcel(pool, shop, 'BATCH-2026-044', shop.mahesh.karigarId);
      await emitLive(pool, shop, 'parcel.stopped', { entityId: 'BATCH-2026-044', parcelId: 'BATCH-2026-044', entityVersion: 3, at: new Date(NOW) });
      await consumer.drain();
      const rows = await lastSource();
      expect(whoGot(rows, shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
      for (const r of rows) {
        expect(r.notice_group).toBe('signature');
        expect(await textOf(shop, r)).toBe('BATCH-2026-044 will not weigh up · 138 mg short');
      }
      const body = await pool.query<{ body: string }>("select body from notification_templates where shop_id = $1 and kind = 'parcel_mismatch'", [
        shop.shopId,
      ]);
      expect(renderTemplate(body.rows[0].body, rows[0].variables as Record<string, number | string>)).toBe(
        'Mahesh Soni · 447.1620 g vs 447.3000 g expected',
      );
    });

    it('AC2: "Tell the owner" on Stop the line gives a stopped notice with the note and the raiser', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addMismatchParcel(pool, shop, 'BATCH-2026-044', shop.mahesh.karigarId);
      await pool.query(
        `insert into problems (shop_id, code, target_kind, parcel_id, text, raised_by_name, raised_by_role, raised_at)
         select $1, 'PR-2026-001', 'parcel', id, 'Parcel is 138 mg under', 'Rajesh Verma', 'staff', now() from parcels
          where shop_id = $1 and code = 'BATCH-2026-044'`,
        [shop.shopId],
      );
      await emitLive(pool, shop, 'parcel.stopped', {
        entityId: 'BATCH-2026-044',
        parcelId: 'BATCH-2026-044',
        entityVersion: 4,
        at: new Date(NOW),
        payload: { problemId: 'PR-2026-001' },
      });
      await consumer.drain();
      const rows = await lastSource();
      expect(rows[0].notice_group).toBe('stopped');
      expect(await textOf(shop, rows[0])).toBe('Rajesh Verma stopped BATCH-2026-044: Parcel is 138 mg under');
    });

    it('AC3 and AC5: matched parcels reach nobody, and a stop reaches no staff or karigar', async () => {
      const { shop, consumer } = await setup();
      for (const code of ['BATCH-2026-045', 'BATCH-2026-046', 'BATCH-2026-047']) {
        await pool.query(
          `insert into parcels (shop_id, location_id, code, karigar_id, status, verdict, gap_net_units) values ($1, $2, $3, $4, 'released', 'exact', 0)`,
          [shop.shopId, shop.locationId, code, shop.mahesh.karigarId],
        );
        await emitLive(pool, shop, 'parcel.handed_over', { entityId: code, entityVersion: 2, at: new Date(NOW) });
        // Even a stray stop event on a matched parcel tells nobody.
        await emitLive(pool, shop, 'parcel.stopped', { entityId: code, parcelId: code, entityVersion: 3, at: new Date(NOW) });
      }
      await consumer.drain();
      expect(await notificationsOf(pool, shop)).toEqual([]);
      await addMismatchParcel(pool, shop, 'BATCH-2026-044', shop.mahesh.karigarId);
      await emitLive(pool, shop, 'parcel.stopped', { entityId: 'BATCH-2026-044', parcelId: 'BATCH-2026-044', entityVersion: 3, at: new Date(NOW) });
      await consumer.drain();
      expect(whoGot(await notificationsOf(pool, shop), shop).every((g) => g.startsWith('Sanjay Seth'))).toBe(true);
    });

    it('a redelivered event, and two consumers draining at once, give one row per recipient per channel', async () => {
      const { shop, clock, consumer } = await setup();
      await addMismatchParcel(pool, shop, 'BATCH-2026-044', shop.mahesh.karigarId);
      await emitLive(pool, shop, 'parcel.stopped', { entityId: 'BATCH-2026-044', parcelId: 'BATCH-2026-044', entityVersion: 3, at: new Date(NOW) });
      const second = notifyConsumer(pool, clock, shop);
      await Promise.all([consumer.drain(), second.drain()]);
      // Redelivery: the row is offered again.
      await pool.query('update outbox_events set notified_at = null where shop_id = $1', [shop.shopId]);
      await Promise.all([consumer.drain(), second.drain()]);
      expect(whoGot(await notificationsOf(pool, shop), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
    });
  });

  describe('S4 AC4 (live)', () => {
    it("the notice reaches Sanjay's open stream within about 1 second of the event", async () => {
      const h = await startLiveHarness();
      const consumer = notifyConsumer(h.pool, h.clock, h.shop);
      try {
        const sanjay = await h.user('Sanjay Seth', 'owner');
        const rajesh = await h.user('Rajesh Verma', 'staff');
        const karigarId = (await h.pool.query<{ id: string }>(
          `insert into karigars (shop_id, code, name, email, wastage_bp) values ($1, 'KG-07', 'Mahesh Soni', 'kg07@example.test', 70) returning id`,
          [h.shop.shopId],
        )).rows[0].id;
        await addMismatchParcel(h.pool, h.shop, 'BATCH-2026-044', karigarId);
        const owner = await h.connect(sanjay.token);
        const staff = await h.connect(rajesh.token);
        consumer.start();
        const started = Date.now();
        await h.emit('parcel.stopped', { entityId: 'BATCH-2026-044', parcelId: 'BATCH-2026-044', entityVersion: 3 });
        const got = await owner.waitFor((m) => m.type === 'event' && m.event.name === 'Notification changed', 1_500);
        expect(Date.now() - started).toBeLessThan(1_000);
        expect(got).toMatchObject({ event: { entityType: 'notification' } });
        await new Promise((r) => setTimeout(r, 200));
        expect(staff.events().some((e) => e.name === 'Notification changed')).toBe(false);
      } finally {
        await consumer.stop();
        await h.close();
      }
    });
  });

  describe('S5', () => {
    async function addEdit(shop: NotifyShop, code: string, tagNo: string, field: 'grossG' | 'stoneCount', token: string) {
      const piece = (
        await pool.query<{ id: string }>(
          `insert into pieces (shop_id, location_id, tag_no, name, gross_units, stone_units, status)
           values ($1, $2, $3, 'Necklace', 486500, 70600, 'in_stock') returning id`,
          [shop.shopId, shop.locationId, tagNo],
        )
      ).rows[0].id;
      const edit = (
        await pool.query<{ id: string }>(
          `insert into piece_edits (shop_id, code, piece_id, field, before_units, after_units, before_count, after_count, reason, status,
             proposed_by_name, proposed_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, 'Re-weighed', 'token_sent', $9, now()) returning id`,
          field === 'grossG'
            ? [shop.shopId, code, piece, field, 486500, 486100, null, null, 'Rajesh Verma']
            : [shop.shopId, code, piece, field, null, null, 12, 11, 'Deepak Rao'],
        )
      ).rows[0].id;
      // The token row holds the test's secret marker; no notice may carry it.
      await pool.query(
        `insert into edit_tokens (shop_id, edit_id, token_hash, issued_at, expires_at) values ($1, $2, $3, now(), now() + interval '10 minutes')`,
        [shop.shopId, edit, token],
      );
    }

    it('AC1, AC2, AC3, AC5: one owner notice per edit naming proposer, tag and change; no token; no staff', async () => {
      const { shop, consumer } = await setup();
      await addEdit(shop, 'ED-2026-001', 'TAG-8841', 'grossG', 'tok-SECRET-8841');
      await addEdit(shop, 'ED-2026-002', 'TAG-9012', 'stoneCount', 'tok-SECRET-9012');
      await emitLive(pool, shop, 'edit.proposed', { entityId: 'ED-2026-001', entityVersion: 1, at: new Date(NOW), payload: { actorUserId: shop.rajesh.id }, proposerUserId: shop.rajesh.id });
      await emitLive(pool, shop, 'edit.proposed', { entityId: 'ED-2026-002', entityVersion: 1, at: new Date(NOW), payload: { actorUserId: shop.deepak.id }, proposerUserId: shop.deepak.id });
      await consumer.drain();
      const rows = await notificationsOf(pool, shop, 'edit_proposed');
      expect(whoGot(rows, shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth app', 'Sanjay Seth whatsapp', 'Sanjay Seth whatsapp']);
      const texts = new Set(await Promise.all(rows.map((r) => textOf(shop, r))));
      expect([...texts].sort()).toEqual([
        'Deepak Rao proposed changing stone count on TAG-9012: 12 → 11',
        'Rajesh Verma proposed changing gross weight on TAG-8841: 48.6500 g → 48.6100 g',
      ]);
      expect(JSON.stringify(rows)).not.toContain('SECRET');
      for (const r of rows) expect(r.entity_type).toBe('piece_edit');
    });
    it('EP-25: edit.proposed for a token sent, a refusal or a void makes no notice', async () => {
      const { shop, consumer } = await setup();
      await addEdit(shop, 'ED-2026-003', 'TAG-8842', 'grossG', 'tok-SECRET-8842');
      for (const [n, status] of ['token_sent', 'refused', 'void'].entries()) {
        await emitLive(pool, shop, 'edit.proposed', {
          entityId: 'ED-2026-003',
          entityVersion: n + 2,
          at: new Date(NOW),
          payload: { actorUserId: shop.sanjay.id, status },
          proposerUserId: shop.rajesh.id,
        });
      }
      await consumer.drain();
      expect(await notificationsOf(pool, shop, 'edit_proposed')).toEqual([]);
    });
  });

  describe('S6', () => {
    it('AC1 and AC5: staff first; the owner and karigars get nothing yet', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addNotifyLead(pool, shop, 'LD-2026-311', 'Sharma wedding enquiry');
      await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-311' }, new Date(NOW));
      await consumer.drain();
      const rows = await lastSource();
      expect(whoGot(rows, shop)).toEqual(['Deepak Rao app', 'Rajesh Verma app']);
      expect(rows.every((r) => r.notice_group === 'late')).toBe(true);
      expect(await textOf(shop, rows[0])).toBe('Sharma wedding enquiry (LD-2026-311) passed its 8-hour timer');
    });

    it('AC3: with owner_only only Sanjay hears, and no staff', async () => {
      const { shop, consumer, lastSource } = await setup();
      await setSettings(pool, shop, "late_lead_audience = 'owner_only'");
      await addNotifyLead(pool, shop, 'LD-2026-312', 'Sharma wedding enquiry');
      await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-312' }, new Date(NOW));
      await consumer.drain();
      expect(whoGot(await lastSource(), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
    });

    it('AC4: a new lead gives staff an info notice and the owner none; the late half of lead.alert adds nothing', async () => {
      const { shop, consumer } = await setup();
      await addNotifyLead(pool, shop, 'LD-2026-313', 'Gold chain enquiry');
      await emitLive(pool, shop, 'lead.alert', { entityId: 'LD-2026-313', entityVersion: 1, at: new Date(NOW), payload: { phase: 'arrived' } });
      await emitLive(pool, shop, 'lead.alert', { entityId: 'LD-2026-313', entityVersion: 2, at: new Date(NOW) });
      await consumer.drain();
      const rows = await notificationsOf(pool, shop);
      expect(whoGot(rows, shop)).toEqual(['Deepak Rao app', 'Rajesh Verma app']);
      expect(rows.every((r) => r.notice_group === 'info' && r.kind === 'lead_new')).toBe(true);
    });
  });

  describe('S8', () => {
    it('AC1 and AC4: Vijay gets one notice naming the job and its new status, staff and owner too; only karigar-safe variables', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addKarigarJobFor(pool, shop, 'MO-2026-118', shop.vijay.karigarId, { status: 'accepted' });
      await emitLive(pool, shop, 'karigar_job.status_changed', { entityId: 'MO-2026-118', entityVersion: 2, at: new Date(NOW), karigarUserId: shop.vijay.id });
      await consumer.drain();
      const rows = await lastSource();
      expect(whoGot(rows, shop)).toEqual(['Deepak Rao app', 'Rajesh Verma app', 'Sanjay Seth app', 'Vijay Kumar app']);
      const vijay = rows.find((r) => r.recipient_user_id === shop.vijay.id) as NotificationRow;
      expect(await textOf(shop, vijay)).toBe('Job MO-2026-118 (Gold bangle) is now accepted');
      for (const key of Object.keys(vijay.variables)) expect(KARIGAR_SAFE_VARIABLES as readonly string[]).toContain(key);
      expect(await textOf(shop, vijay)).not.toMatch(/Priya|₹|LD-|TAG-/);
    });

    it('AC2: the overdue job hands Mahesh one reminder for his job for the day; the overdue status change is not repeated', async () => {
      const { shop, consumer } = await setup();
      await addKarigarJobFor(pool, shop, 'MO-2026-120', shop.mahesh.karigarId, { status: 'on_bench', dueDate: '2026-11-18T00:00:00+05:30' });
      const clock = manualClock('2026-11-21T10:00:00Z');
      const scheduler = makeScheduler(pool, clock, shop, [karigarOverdueJob]);
      await scheduler.tick();
      await scheduler.tick();
      await consumer.drain();
      const mahesh = (await notificationsOf(pool, shop)).filter((r) => r.recipient_user_id === shop.mahesh.id);
      expect(mahesh.map((r) => r.kind)).toEqual(['job_overdue_reminder']);
      expect(await textOf(shop, mahesh[0])).toBe('Job MO-2026-120 (Gold bangle) was due 2026-11-18 · 3 days over');
      const desk = await notificationsOf(pool, shop, 'job_overdue');
      expect(whoGot(desk, shop)).toEqual(['Deepak Rao app', 'Rajesh Verma app', 'Sanjay Seth app', 'Sanjay Seth whatsapp']);
      expect(await notificationsOf(pool, shop, 'job_status_changed')).toEqual([]);
    });

    it("AC3: Lakshmi Devi's job change reaches Vijay with nothing", async () => {
      const { shop, consumer, lastSource } = await setup();
      await addKarigarJobFor(pool, shop, 'MO-2026-121', shop.lakshmi.karigarId);
      await emitLive(pool, shop, 'karigar_job.status_changed', { entityId: 'MO-2026-121', entityVersion: 2, at: new Date(NOW), karigarUserId: shop.lakshmi.id });
      await consumer.drain();
      const got = whoGot(await lastSource(), shop);
      expect(got).toContain('Lakshmi Devi app');
      expect(got.some((g) => g.startsWith('Vijay'))).toBe(false);
    });

    it('AC5: Vijay changing the status himself gets no notice about it', async () => {
      const { shop, consumer, lastSource } = await setup();
      await addKarigarJobFor(pool, shop, 'MO-2026-122', shop.vijay.karigarId, { status: 'on_bench' });
      await emitLive(pool, shop, 'karigar_job.status_changed', {
        entityId: 'MO-2026-122',
        entityVersion: 3,
        at: new Date(NOW),
        karigarUserId: shop.vijay.id,
        payload: { actorUserId: shop.vijay.id },
      });
      await consumer.drain();
      expect(whoGot(await lastSource(), shop)).toEqual(['Deepak Rao app', 'Rajesh Verma app', 'Sanjay Seth app']);
    });

    it('S11 AC2 source: a karigar stopping his own job gives the owner a stopped notice', async () => {
      const { shop, consumer, lastSource } = await setup();
      const job = await addKarigarJobFor(pool, shop, 'MO-2026-118', shop.vijay.karigarId);
      await pool.query(
        `insert into problems (shop_id, code, target_kind, job_id, text, raised_by_name, raised_by_role, raised_at)
         values ($1, 'PR-2026-002', 'job', $2, 'Stone setting cracked', 'Vijay Kumar', 'karigar', now())`,
        [shop.shopId, job],
      );
      await emitLive(pool, shop, 'karigar_job.status_changed', {
        entityId: 'MO-2026-118',
        entityVersion: 3,
        at: new Date(NOW),
        karigarUserId: shop.vijay.id,
        payload: { actorUserId: shop.vijay.id, reason: 'stopped', problemId: 'PR-2026-002' },
      });
      await consumer.drain();
      const rows = await lastSource();
      expect(whoGot(rows, shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
      expect(rows[0].notice_group).toBe('stopped');
      expect(await textOf(shop, rows[0])).toBe('Vijay Kumar stopped job MO-2026-118: Stone setting cracked');
    });
  });

  it('a rule that keeps failing is retried, then given up after 5 attempts without holding back later rows', async () => {
    const { shop, clock } = await setup();
    const logged: string[] = [];
    const consumer = notifyConsumer(pool, clock, shop, {
      rules: { ...EVENT_RULES, 'lead.sla_passed': async () => Promise.reject(new Error('boom')) },
      log: (m) => logged.push(m),
    });
    await addNotifyLead(pool, shop, 'LD-2026-399', 'Bad lead');
    await emitOutbox(pool, shop, 'lead.sla_passed', { leadId: 'LD-2026-399' }, new Date(NOW));
    await addNotifyLead(pool, shop, 'LD-2026-400', 'Good lead');
    await emitLive(pool, shop, 'lead.alert', { entityId: 'LD-2026-400', entityVersion: 1, at: new Date(NOW), payload: { phase: 'arrived' } });
    await consumer.drain();
    expect((await notificationsOf(pool, shop, 'lead_new')).length).toBe(2);
    for (let i = 0; i < 4; i++) await consumer.drain();
    const { rows } = await pool.query<{ notify_attempts: number; notified: boolean }>(
      `select notify_attempts, notified_at is not null as notified from outbox_events where shop_id = $1 and topic = 'lead.sla_passed'`,
      [shop.shopId],
    );
    expect(rows).toEqual([{ notify_attempts: 5, notified: true }]);
    expect(logged.at(-1)).toBe('[notify] lead.sla_passed failed 5 times; given up');
  });
});
