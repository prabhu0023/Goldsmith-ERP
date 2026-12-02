/**
 * EP-29 WhatsApp intake (S3, S4 WhatsApp half, S6, S7, S14 AC4) and the FU-EP12-03 backfill: the
 * EP-12 webhook job runs with the real lead intake, a FakeWhatsAppProvider and memory storage.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { leadSlaSettings, loadLead, toLeadRow } from '../../src/leads/lead-store.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { scheduleWhatsAppLeadBackfill, whatsappLeadBackfillJob } from '../../src/whatsapp/lead-backfill.js';
import { recordingLeadIntake, whatsappLeadIntake } from '../../src/whatsapp/lead-intake.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { executable, jpeg } from '../files/test-images.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import {
  imageMessage,
  inboundOf,
  MESSAGE_AT,
  messagesChange,
  metaBody,
  queueWebhook,
  textMessage,
} from '../whatsapp/whatsapp-test-helpers.js';
import {
  addCustomer,
  attachmentsOf,
  auditsOf,
  fieldsOf,
  intakeRowsOf,
  leadAlertsOf,
  leadsOf,
  RAMESH_WA,
  slaTimerCount,
  startIntake,
  UNKNOWN_WA,
} from './intake-test-helpers.js';
const RAMESH_TEXT = 'need 2 temple haram ... around 80g each ... need by 20 nov';
const HOUR = 3600_000;
describeDb('EP-29 WhatsApp lead intake', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  describe('S3 a lead from a WhatsApp message', () => {
    it('AC1, S7 AC1, S14 AC4: Ramesh Sharma (CU-004) gets one needs_glance lead, linked, audited by System (WhatsApp intake)', async () => {
      const s = await startIntake(pool, 'Intake S3 AC1');
      const ramesh = await addCustomer(pool, s.shop, 'CU-004', 'Ramesh Sharma', '+919840155504');
      await s.deliver(textMessage('wamid.S3.1', RAMESH_WA, RAMESH_TEXT));
      const leads = await leadsOf(pool, s.shop);
      expect(leads).toEqual([
        expect.objectContaining({
          code: 'LD-2026-001',
          title: 'Ramesh Sharma',
          source: 'whatsapp',
          state: 'needs_glance',
          confidence: 'unsure',
          arrived_at: new Date(MESSAGE_AT),
          customer_name: 'Ramesh Sharma',
          phone: '+91 98401 55504',
          customer_id: ramesh.id,
          message: RAMESH_TEXT,
          broadcast_id: null,
          sla_limit_hours: 8,
        }),
      ]);
      expect(await fieldsOf(pool, s.shop, 'LD-2026-001')).toEqual([
        { position: 0, field_key: 'customer', label: 'Customer', value: 'Ramesh Sharma', flagged: false },
        { position: 1, field_key: 'items', label: 'What they want', value: RAMESH_TEXT, flagged: true },
      ]);
      const [row] = await intakeRowsOf(pool, s.shop);
      expect(row).toMatchObject({
        channel: 'whatsapp',
        provider_message_id: 'wamid.S3.1',
        thread_id: '+91 98401 55504',
        sender_phone: '+91 98401 55504',
        raw_text: RAMESH_TEXT,
        lead_code: 'LD-2026-001',
        duplicate_of: null,
      });
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.handed_to_lead_code)).toEqual(['LD-2026-001']);
      const audits = await auditsOf(pool, s.shop, ['lead_created']);
      expect(audits).toEqual([
        {
          kind: 'lead_created',
          actor_id: null,
          actor_name: 'System (WhatsApp intake)',
          actor_role: 'system',
          entity_type: 'lead',
          entity_id: 'LD-2026-001',
          before_value: null,
          after_value: {
            source: 'whatsapp',
            state: 'needs_glance',
            inboundMessageId: row.id,
            customerId: 'CU-004',
            broadcastId: null,
            attachmentFileIds: [],
          },
        },
      ]);
      const audited = JSON.stringify(audits);
      for (const secret of ['temple haram', '98401', 'Ramesh']) expect(audited).not.toContain(secret);
      expect(await leadAlertsOf(pool, s.shop)).toEqual([{ entity_id: 'LD-2026-001', entity_version: 1, payload: { phase: 'arrived', state: 'needs_glance', source: 'whatsapp', slaPhase: 'running' } }]);
      expect(await slaTimerCount(pool, s.shop)).toBe(1);
      expect(s.lines.join('\n')).not.toContain('temple haram');
    });
    it('AC2: arrivedAt is the stored received time, also when the job runs late; the age counts from it', async () => {
      const s = await startIntake(pool, 'Intake S3 AC2');
      s.clock.advance(2 * HOUR);
      await s.deliver(textMessage('wamid.S3.2', RAMESH_WA, RAMESH_TEXT));
      const [inbound] = await inboundOf(pool, s.shop.ctx);
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead.arrived_at).toEqual(inbound.received_at);
      expect(lead.arrived_at).toEqual(new Date(Date.parse(MESSAGE_AT) + 2 * HOUR));
      const later = new Date(lead.arrived_at.getTime() + 3 * HOUR);
      const inbox = toLeadRow(await loadLead(pool, s.shop.ctx, lead.code), later, await leadSlaSettings(pool, s.shop.ctx));
      expect(inbox).toMatchObject({ source: 'whatsapp', ageLabel: 'arrived 3 h ago', sla: { phase: 'running', label: 'within time · 5 h left' } });
    });
    it('AC3: a retried handoff of the same message gives the same lead and no second one', async () => {
      const s = await startIntake(pool, 'Intake S3 AC3');
      const intake = whatsappLeadIntake();
      const handoff = {
        inboundMessageId: 'wamid.S3.3',
        senderPhone: '+919840155504',
        text: RAMESH_TEXT,
        mediaFileIds: [],
        notKeptNotes: [],
        repliedToOutboundCode: null,
        receivedAt: new Date(MESSAGE_AT),
      };
      const first = await runInTransaction(pool, (tx) => intake.handOff(tx, s.shop.ctx, handoff), () => {});
      const again = await runInTransaction(pool, (tx) => intake.handOff(tx, s.shop.ctx, handoff), () => {});
      expect([first, again]).toEqual([{ leadCode: 'LD-2026-001' }, { leadCode: 'LD-2026-001' }]);
      expect(await leadsOf(pool, s.shop)).toHaveLength(1);
      expect(await intakeRowsOf(pool, s.shop)).toHaveLength(1);
      expect(await auditsOf(pool, s.shop, ['lead_created'])).toHaveLength(1);
    });
    it('AC4: a second message in the same conversation is its own lead (thread rule)', async () => {
      const s = await startIntake(pool, 'Intake S3 AC4');
      await s.deliver(textMessage('wamid.S3.4a', RAMESH_WA, RAMESH_TEXT));
      s.clock.advance(60_000);
      await s.deliver(textMessage('wamid.S3.4b', RAMESH_WA, 'also 1 kundan choker'));
      expect((await intakeRowsOf(pool, s.shop)).map((r) => [r.provider_message_id, r.lead_code, r.duplicate_of])).toEqual([
        ['wamid.S3.4a', 'LD-2026-001', null],
        ['wamid.S3.4b', 'LD-2026-002', null],
      ]);
    });
    it('AC5, S11 AC4: an opt-out keyword is not handed over and makes no lead', async () => {
      const s = await startIntake(pool, 'Intake S3 AC5');
      await s.deliver(textMessage('wamid.S3.5', RAMESH_WA, 'STOP'));
      expect(await leadsOf(pool, s.shop)).toEqual([]);
      expect(await intakeRowsOf(pool, s.shop)).toEqual([]);
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => [r.opt_out, r.handed_to_lead_code])).toEqual([[true, null]]);
    });
  });
  describe('S4 attachments, S6 unreadable, S7 phone match', () => {
    it('S4 AC1, S6 AC1, AC5, S7 AC2: a photo from an unknown number is an unreadable lead with the photo attached as po', async () => {
      const s = await startIntake(pool, 'Intake S6 AC1');
      const customersBefore = (await pool.query('select 1 from customers where shop_id = $1', [s.shop.shopId])).rows.length;
      s.fake.media.set('media-1', { bytes: await jpeg(1200, 1600), mimeType: 'image/jpeg' });
      await s.deliver(imageMessage('wamid.S6.1', UNKNOWN_WA, 'media-1'));
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead).toMatchObject({
        title: 'A photo we could not read · +91 90037 44120',
        state: 'needs_glance',
        confidence: 'unreadable',
        customer_name: 'Unknown sender',
        phone: '+91 90037 44120',
        customer_id: null,
        message: null,
      });
      expect(await fieldsOf(pool, s.shop, lead.code)).toEqual([
        { position: 0, field_key: 'customer', label: 'Customer', value: 'Unknown sender', flagged: true },
        { position: 1, field_key: 'items', label: 'What they want', value: 'Could not read', flagged: true },
      ]);
      const [inbound] = await inboundOf(pool, s.shop.ctx);
      expect(inbound.media_file_ids).toHaveLength(1);
      const file = inbound.media_file_ids[0];
      expect(await attachmentsOf(pool, s.shop, lead.code)).toEqual([
        { file, role: 'po', position: 1, attached_by_name: 'System (WhatsApp intake)' },
      ]);
      expect((await intakeRowsOf(pool, s.shop)).map((r) => [r.attachment_file_ids, r.content_hash])).toEqual([[[file], null]]);
      const stored = await auditsOf(pool, s.shop, ['po_attachment_stored', 'lead_created']);
      expect(stored.map((a) => [a.kind, a.actor_name, a.entity_id]).sort()).toEqual([
        ['lead_created', 'System (WhatsApp intake)', lead.code],
        ['po_attachment_stored', 'System (WhatsApp intake)', lead.code],
      ]);
      expect(stored.find((a) => a.kind === 'lead_created')?.after_value.attachmentFileIds).toEqual([file]);
      expect((await pool.query('select 1 from customers where shop_id = $1', [s.shop.shopId])).rows.length).toBe(customersBefore);
    });
    it('S4 AC3: a refused file still gives a lead; the message ends with the not-kept note', async () => {
      const s = await startIntake(pool, 'Intake S4 AC3');
      s.fake.media.set('media-exe', { bytes: executable(), mimeType: 'application/octet-stream' });
      await s.deliver(imageMessage('wamid.S4.3', UNKNOWN_WA, 'media-exe', { mime_type: 'application/octet-stream' }));
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead.message).toMatch(/^The attachment was not kept: /);
      expect(await attachmentsOf(pool, s.shop, lead.code)).toEqual([]);
      expect((await intakeRowsOf(pool, s.shop))[0].not_kept_notes).toEqual([lead.message]);
    });
    it('S4 AC4: the same message delivered twice gives one file, one attachment and one lead', async () => {
      const s = await startIntake(pool, 'Intake S4 AC4');
      s.fake.media.set('media-4', { bytes: await jpeg(), mimeType: 'image/jpeg' });
      const message = imageMessage('wamid.S4.4', UNKNOWN_WA, 'media-4');
      await s.deliver(message);
      s.clock.advance(60_000);
      // Meta's redelivery: another body, the same message.
      await queueWebhook(pool, s.shop.ctx, metaBody(messagesChange(message)), s.clock.now(), 'redelivery');
      await makeScheduler(pool, s.clock, s.shop, [s.job]).tick();
      const leads = await leadsOf(pool, s.shop);
      expect(leads).toHaveLength(1);
      expect(await attachmentsOf(pool, s.shop, leads[0].code)).toHaveLength(1);
      expect((await pool.query('select 1 from stored_files where shop_id = $1', [s.shop.shopId])).rows).toHaveLength(1);
    });
    it('S6 AC2: the SLA counts from arrival; after 8 hours the row shows the limit passed', async () => {
      const s = await startIntake(pool, 'Intake S6 AC2');
      s.fake.media.set('media-2', { bytes: await jpeg(), mimeType: 'image/jpeg' });
      await s.deliver(imageMessage('wamid.S6.2', UNKNOWN_WA, 'media-2'));
      const [lead] = await leadsOf(pool, s.shop);
      const settings = await leadSlaSettings(pool, s.shop.ctx);
      const row = await loadLead(pool, s.shop.ctx, lead.code);
      expect(toLeadRow(row, new Date(lead.arrived_at.getTime() + 8 * HOUR), settings).sla).toMatchObject({
        phase: 'late',
        label: '8 h limit passed · owner told',
        dueAt: new Date(lead.arrived_at.getTime() + 8 * HOUR).toISOString(),
      });
    });
    it('S7 AC5: an erased customer on that phone is not matched', async () => {
      const s = await startIntake(pool, 'Intake S7 AC5');
      const old = await addCustomer(pool, s.shop, 'CU-009', 'Old Customer', '+919840155504');
      await pool.query(`update customers set status = 'erased' where id = $1`, [old.id]);
      await s.deliver(textMessage('wamid.S7.5', RAMESH_WA, RAMESH_TEXT));
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead).toMatchObject({ customer_id: null, customer_name: 'Unknown sender', title: 'WhatsApp from +91 98401 55504' });
      expect((await fieldsOf(pool, s.shop, lead.code))[0]).toMatchObject({ value: 'Unknown sender', flagged: true });
    });
  });
  describe('FU-EP12-03 backfill', () => {
    it('hands each message stored before EP-29 to the intake once; opt-outs and handed messages are left alone', async () => {
      const s = await startIntake(pool, 'Intake backfill', { intake: recordingLeadIntake(() => {}) });
      await addCustomer(pool, s.shop, 'CU-004', 'Ramesh Sharma', '+919840155504');
      s.fake.media.set('media-b', { bytes: await jpeg(), mimeType: 'image/jpeg' });
      await s.deliver(textMessage('wamid.B.1', RAMESH_WA, RAMESH_TEXT));
      s.clock.advance(60_000);
      await s.deliver(imageMessage('wamid.B.2', UNKNOWN_WA, 'media-b'));
      await s.deliver(textMessage('wamid.B.3', UNKNOWN_WA, 'STOP'));
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => r.handed_to_lead_code)).toEqual([null, null, null]);
      expect(await leadsOf(pool, s.shop)).toEqual([]);
      s.clock.advance(60 * 60_000);
      const scheduler = makeScheduler(pool, s.clock, s.shop, [whatsappLeadBackfillJob]);
      await scheduleWhatsAppLeadBackfill(pool, s.shop.ctx, s.clock.now());
      await scheduler.tick();
      const leads = await leadsOf(pool, s.shop);
      // The leads arrive, and their SLA starts, at the backfill time; the intake rows keep the original time.
      const backfilledAt = s.clock.now();
      expect(leads.map((l) => [l.code, l.title, l.arrived_at])).toEqual([
        ['LD-2026-001', 'Ramesh Sharma', backfilledAt],
        ['LD-2026-002', 'A photo we could not read · +91 90037 44120', backfilledAt],
      ]);
      expect((await intakeRowsOf(pool, s.shop)).map((r) => r.received_at)).toEqual([
        new Date(MESSAGE_AT),
        new Date(Date.parse(MESSAGE_AT) + 60_000),
      ]);
      const timers = await pool.query<{ due_at: Date }>(
        `select due_at from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and status = 'pending'`,
        [s.shop.shopId],
      );
      expect(timers.rows).toHaveLength(2);
      for (const t of timers.rows) expect(t.due_at.getTime()).toBeGreaterThan(backfilledAt.getTime());
      expect((await inboundOf(pool, s.shop.ctx)).map((r) => [r.provider_message_id, r.handed_to_lead_code])).toEqual([
        ['wamid.B.1', 'LD-2026-001'],
        ['wamid.B.2', 'LD-2026-002'],
        ['wamid.B.3', null],
      ]);
      expect(await attachmentsOf(pool, s.shop, 'LD-2026-002')).toHaveLength(1);
      expect((await auditsOf(pool, s.shop, ['lead_created'])).map((a) => a.actor_name)).toEqual([
        'System (WhatsApp intake)',
        'System (WhatsApp intake)',
      ]);
      // A second start runs again and finds nothing to hand over.
      s.clock.advance(60_000);
      await scheduleWhatsAppLeadBackfill(pool, s.shop.ctx, s.clock.now());
      await scheduler.tick();
      expect(await leadsOf(pool, s.shop)).toHaveLength(2);
    });
  });
});
