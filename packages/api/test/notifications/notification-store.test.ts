/**
 * The notification store (EP-11-S1, S2, S9): one row per recipient per channel with a unique
 * dedupe key, rendered from the kind's template, routed by the recipient's role's channels.
 */
import { KARIGAR_SAFE_VARIABLES, templateVariables } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createNotifications } from '../../src/notifications/notification-store.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { newSession, newUser, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { inTx, type NotifyShop, notificationsOf, notifyShop, setSettings, whoGot } from './notify-test-helpers.js';

const MISMATCH = { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: 1380, actualG: 4471620, expectedG: 4473000 };
const SEED_CHANNELS = 'notify_whatsapp = true, notify_app = true, notify_email = false';

describeDb('EP-11-S1, S2, S9 notification store', () => {
  let pool: pg.Pool;
  let shop: NotifyShop;
  let n = 0;
  beforeAll(async () => {
    pool = testPool(6);
    shop = await notifyShop(pool);
  });
  afterAll(async () => {
    await pool?.end();
  });

  /** Create notices of `kind` for `recipients` from a fresh source event. */
  const create = (recipients: string[], opts: { kind?: string; variables?: Record<string, string | number>; source?: string } = {}) =>
    inTx(pool, (tx) =>
      createNotifications(tx, shop.ctx, {
        sourceKey: opts.source ?? `evt-${++n}`,
        sourceEventName: 'Parcel stopped (mismatch or raised problem)',
        kind: opts.kind ?? 'parcel_mismatch',
        entityType: 'parcel',
        entityId: 'BATCH-2026-044',
        variables: opts.variables ?? MISMATCH,
        recipients,
        at: SERVER_NOW,
      }),
    );
  const rowsOf = async (source: string) => (await notificationsOf(pool, shop)).filter((r) => r.source_key === source);

  describe('S1', () => {
    it('AC1 and AC4: an app and a whatsapp row for Sanjay, queued, attempts 0, signature group, parcel, UTC server time', async () => {
      await setSettings(pool, shop, SEED_CHANNELS);
      await create([shop.sanjay.id], { source: 'evt-5120' });
      const rows = await rowsOf('evt-5120');
      expect(whoGot(rows, shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
      for (const r of rows) {
        expect(r).toMatchObject({ status: 'queued', attempts: 0, notice_group: 'signature', entity_type: 'parcel', sent_at: null, read_at: null });
        expect(r.created_at.toISOString()).toBe(SERVER_NOW.toISOString());
        expect(r.code).toMatch(/^NT-2026-\d{5}$/);
      }
      expect(rows.map((r) => r.dedupe_key).sort()).toEqual([`evt-5120:${shop.sanjay.id}:app`, `evt-5120:${shop.sanjay.id}:whatsapp`]);
    });

    it('AC2: the same event delivered again creates no new row', async () => {
      const again = await create([shop.sanjay.id], { source: 'evt-5120' });
      expect(again).toEqual([]);
      expect(await rowsOf('evt-5120')).toHaveLength(2);
    });

    it('AC3: two workers on the same event at the same moment still give one row per channel', async () => {
      await Promise.all([create([shop.sanjay.id], { source: 'evt-5121' }), create([shop.sanjay.id], { source: 'evt-5121' })]);
      expect(whoGot(await rowsOf('evt-5121'), shop)).toEqual(['Sanjay Seth app', 'Sanjay Seth whatsapp']);
    });

    it('AC5: a browser session of any role cannot call Create Notification', async () => {
      const h = await startHarness({ production: true });
      try {
        for (const role of ['owner', 'staff', 'karigar'] as const) {
          const id = await newUser(h.pool, h.shop, { name: `Caller ${role}`, role });
          const session = await newSession(h.pool, h.shop, id);
          for (const op of ['createNotification', 'updateDeliveryStatus']) {
            const res = await h.call(op, { kind: 'parcel_mismatch' }, { session });
            expect(res.status, `${role} ${op}`).toBe(404);
            expect(res.body.code).toBe('not_found');
          }
        }
        expect((await h.pool.query('select 1 from notifications where shop_id = $1', [h.shop.shopId])).rows).toEqual([]);
      } finally {
        await h.close();
      }
    });
  });

  describe('S2', () => {
    it('AC3: every channel of a notice stores the same template and variables; the template carries the WhatsApp reference', async () => {
      await setSettings(pool, shop, SEED_CHANNELS);
      await create([shop.sanjay.id], { source: 'evt-s2-3' });
      const { rows } = await pool.query<{ channel: string; variables: unknown; ref: string | null }>(
        `select n.channel, n.variables, t.whatsapp_template_ref as ref
           from notifications n join notification_templates t on t.id = n.template_id
          where n.shop_id = $1 and n.source_key = 'evt-s2-3' order by n.channel`,
        [shop.shopId],
      );
      expect(rows.map((r) => r.channel)).toEqual(['app', 'whatsapp']);
      expect(rows[0].variables).toEqual(rows[1].variables);
      expect(rows.every((r) => r.ref === 'jgd_parcel_mismatch')).toBe(true);
    });

    it('AC4: a template variable the notice does not supply fails the notice with "missing variable" and schedules nothing', async () => {
      await create([shop.sanjay.id], { source: 'evt-s2-4', variables: { batchId: 'BATCH-2026-044' } });
      const rows = await rowsOf('evt-s2-4');
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r).toMatchObject({ status: 'failed', last_error: 'missing variable' });
      const jobs = await pool.query(`select 1 from pending_jobs where shop_id = $1 and run_key = any($2::text[])`, [
        shop.shopId,
        rows.map((r) => r.id),
      ]);
      expect(jobs.rows).toEqual([]);
    });

    it('AC5: no template holds a price or rupee variable, and karigar kinds use only karigar-safe variables', async () => {
      const { rows } = await pool.query<{ kind: string; subject: string | null; text: string; body: string | null }>(
        'select kind, subject, text, body from notification_templates where shop_id = $1',
        [shop.shopId],
      );
      // The 12 EP-11 kinds, ops_alert (EP-37), deletion_request_open (EP-39-S7), access_review_due (EP-39-S12) and the three on-approval kinds.
      expect(rows.length).toBe(18);
      for (const t of rows) {
        const vars = templateVariables([t.subject, t.text, t.body].filter(Boolean).join(' '));
        for (const v of vars) expect(v, `${t.kind} uses ${v}`).not.toMatch(/price|rupee|amount|inr|rate|value|money/i);
        expect(`${t.text} ${t.body ?? ''}`).not.toMatch(/₹/);
        if (t.kind === 'job_status_changed' || t.kind === 'job_overdue_reminder') {
          for (const v of vars) expect(KARIGAR_SAFE_VARIABLES as readonly string[], `${t.kind} uses ${v}`).toContain(v);
        }
      }
    });
  });

  describe('S9', () => {
    it('AC1: with the seed channels Sanjay gets a whatsapp and an app row and no email row', async () => {
      await setSettings(pool, shop, SEED_CHANNELS);
      const created = await create([shop.sanjay.id]);
      expect(created.map((c) => c.channel).sort()).toEqual(['app', 'whatsapp']);
    });

    it('AC2: once he switches email on, the next notice also gets an email row', async () => {
      await setSettings(pool, shop, 'notify_email = true');
      const created = await create([shop.sanjay.id]);
      expect(created.map((c) => c.channel).sort()).toEqual(['app', 'email', 'whatsapp']);
      await setSettings(pool, shop, SEED_CHANNELS);
    });

    it('AC3: with all three channels off an app row is still created and nothing goes outside the app', async () => {
      await setSettings(pool, shop, 'notify_whatsapp = false, notify_app = false, notify_email = false');
      const created = await create([shop.sanjay.id]);
      expect(created.map((c) => c.channel)).toEqual(['app']);
      await setSettings(pool, shop, SEED_CHANNELS);
    });

    it('AC4: an info-group notice goes to the app only', async () => {
      await setSettings(pool, shop, 'notify_whatsapp = true, notify_app = true, notify_email = true');
      const created = await create([shop.sanjay.id], {
        kind: 'job_status_changed',
        variables: { jobId: 'MO-2026-118', pieceName: 'Gold bangle', status: 'accepted' },
      });
      expect(created.map((c) => c.channel)).toEqual(['app']);
      await setSettings(pool, shop, SEED_CHANNELS);
    });

    it('AC5: notifyChannels is not applied to staff or karigars; by default they get the app channel', async () => {
      await setSettings(pool, shop, 'notify_whatsapp = true, notify_app = true, notify_email = true');
      const created = await create([shop.rajesh.id, shop.vijay.id]);
      expect(created.map((c) => c.channel)).toEqual(['app', 'app']);
      await setSettings(pool, shop, SEED_CHANNELS);
    });

    it('answered: the owner sets channels per role, so staff get a whatsapp row once he turns it on for staff', async () => {
      await setSettings(pool, shop, 'staff_notify_whatsapp = true');
      const created = await create([shop.rajesh.id, shop.vijay.id]);
      expect(created.map((c) => `${c.recipientUserId === shop.rajesh.id ? 'Rajesh' : 'Vijay'} ${c.channel}`).sort()).toEqual([
        'Rajesh app',
        'Rajesh whatsapp',
        'Vijay app',
      ]);
      await setSettings(pool, shop, 'staff_notify_whatsapp = false');
    });
  });
});
