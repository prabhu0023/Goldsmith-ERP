/**
 * EP-11 schema (S1, S2, S7, S9, S13): the notification tables, their checks and keys, the settings
 * columns, the outbox's notified marker, and the templates every new shop gets.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { columnsOf, describeDb, expectPgError, newShop, testPool } from './db-test-helpers.js';
import { newUser } from '../support/api-harness.js';

describeDb('EP-11 notification schema', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(2);
  });
  afterAll(async () => {
    await pool.end();
  });

  it('a new shop gets one template per kind, each with a group', async () => {
    const shop = await newShop(pool, 'Template shop');
    const { rows } = await pool.query<{ kind: string; notice_group: string; whatsapp_template_ref: string | null }>(
      'select kind, notice_group, whatsapp_template_ref from notification_templates where shop_id = $1 order by kind',
      [shop.shopId],
    );
    expect(rows.map((r) => r.kind)).toEqual([
      'access_review_due',
      'account_activation',
      'approval_overdue',
      'approval_return_mismatch',
      'approval_return_reminder',
      'deletion_request_open',
      'edit_proposed',
      'job_overdue',
      'job_overdue_reminder',
      'job_status_changed',
      'job_stopped',
      'lead_late',
      'lead_new',
      'ops_alert',
      'parcel_mismatch',
      'parcel_problem',
      'password_reset',
      'scrap_requested',
    ]);
    // Info notices are not sent by WhatsApp, so they carry no template reference.
    for (const r of rows.filter((x) => x.notice_group === 'info')) expect(r.whatsapp_template_ref).toBeNull();
  });

  it('S1: channel, status and group are checked; the dedupe key is unique per shop', async () => {
    const shop = await newShop(pool, 'Notification checks');
    const user = await newUser(pool, shop, { name: 'Sanjay Seth', role: 'owner' });
    const template = (
      await pool.query<{ id: string }>("select id from notification_templates where shop_id = $1 and kind = 'lead_new'", [shop.shopId])
    ).rows[0].id;
    const insert = (code: string, over: { channel?: string; status?: string; group?: string; key?: string } = {}) =>
      pool.query(
        `insert into notifications (shop_id, code, recipient_user_id, kind, notice_group, source_event_name, source_key,
           template_id, channel, status, created_at, dedupe_key)
         values ($1, $2, $3, 'lead_new', $4, 'x', 'evt', $5, $6, $7, now(), $8)`,
        [shop.shopId, code, user, over.group ?? 'info', template, over.channel ?? 'app', over.status ?? 'queued', over.key ?? code],
      );
    await insert('NT-2026-00001');
    await expectPgError(insert('NT-2026-00002', { channel: 'sms' }), '23514');
    await expectPgError(insert('NT-2026-00003', { status: 'bounced' }), '23514');
    await expectPgError(insert('NT-2026-00004', { group: 'urgent' }), '23514');
    await expectPgError(insert('NT-2026-00005', { key: 'NT-2026-00001' }), '23505');
    const cols = await columnsOf(pool, 'notifications');
    expect(cols.created_at.type).toBe('timestamp with time zone');
    expect(cols.provider_message_id.nullable).toBe(true);
    expect(cols.attempts.default).toBe('0');
  });

  it('S7, S9: lead_escalations, the escalation wait (4 hours) and the per-role channels', async () => {
    const shop = await newShop(pool, 'Settings shop');
    const { rows } = await pool.query(
      `select lead_escalation_minutes, staff_notify_whatsapp, staff_notify_app, staff_notify_email,
              karigar_notify_whatsapp, karigar_notify_app, karigar_notify_email
         from settings where shop_id = $1`,
      [shop.shopId],
    );
    expect(rows[0]).toEqual({
      lead_escalation_minutes: 240,
      staff_notify_whatsapp: false,
      staff_notify_app: true,
      staff_notify_email: false,
      karigar_notify_whatsapp: false,
      karigar_notify_app: true,
      karigar_notify_email: false,
    });
    const cols = await columnsOf(pool, 'lead_escalations');
    expect(Object.keys(cols).sort()).toEqual(['created_at', 'escalate_at', 'escalated', 'id', 'lead_id', 'shop_id', 'source_key']);
    expect(cols.escalate_at.type).toBe('timestamp with time zone');
  });

  it('outbox rows carry the notification marker', async () => {
    const cols = await columnsOf(pool, 'outbox_events');
    expect(cols.notified_at.nullable).toBe(true);
    expect(cols.notify_attempts.default).toBe('0');
  });
});
