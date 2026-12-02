/**
 * The email-intake job (EP-29-S2 AC1, AC2, AC5; S4 email half; S12 AC1): a raw email read from
 * memoryEmailSource becomes a needs_glance lead through the real intake, attachments go to memory
 * storage. No call reaches AWS.
 */
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SPAM_NOTE, UNVERIFIED_SENDER_NOTE, VIRUS_NOTE } from '../../src/email-intake/email-intake-job.js';
import { STORAGE_OFF_NOTE } from '../../src/whatsapp/inbound.js';
import { leadSlaSettings, loadLead, toLeadRow } from '../../src/leads/lead-store.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { jpeg, pdf } from '../files/test-images.js';
import { makeScheduler } from '../jobs/job-test-helpers.js';
import { attachmentsOf, auditsOf, fieldsOf, intakeRowsOf, leadAlertsOf, leadsOf, slaTimerCount } from '../leads/intake-test-helpers.js';
import { buildMime, startEmailIntake } from './email-test-helpers.js';
const BODY = 'Please make 2 bangles 22k, about 40 g each.\nNeeded by 20 Dec.\nRegards, Senthil';
const SUBJECT = 'PO 4471 - 2 bangles 22k';
const SENDER = 'orders@srimurugan.example';
describeDb('EP-29 email lead intake', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  const emailRowsOf = async (shopId: string) =>
    (
      await pool.query(
        `select provider_message_id, email_message_id, thread_id, sender_address, sender_name, subject
           from inbound_messages where shop_id = $1 order by received_at, created_at`,
        [shopId],
      )
    ).rows;
  describe('S2 a lead from an email', () => {
    it('AC1, S14: the Sri Murugan email gives one inbound row and one email needs_glance lead whose message is the body', async () => {
      const s = await startEmailIntake(pool, 'Email S2 AC1');
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY }), { sesMessageId: 'ses-s2-1' });
      const [lead, ...more] = await leadsOf(pool, s.shop);
      expect(more).toEqual([]);
      expect(lead).toMatchObject({
        code: 'LD-2026-001',
        title: SUBJECT,
        source: 'email',
        state: 'needs_glance',
        confidence: 'unsure',
        customer_name: 'Sri Murugan Jewellers',
        phone: null,
        customer_id: null,
        message: BODY,
        sla_limit_hours: 8,
      });
      expect(await fieldsOf(pool, s.shop, lead.code)).toEqual([
        { position: 0, field_key: 'customer', label: 'Customer', value: 'Sri Murugan Jewellers', flagged: true },
        { position: 1, field_key: 'items', label: 'What they want', value: BODY, flagged: true },
      ]);
      expect(await intakeRowsOf(pool, s.shop)).toEqual([
        expect.objectContaining({ channel: 'email', provider_message_id: 'ses-s2-1', sender_phone: null, raw_text: BODY, lead_code: lead.code, duplicate_of: null }),
      ]);
      expect(await emailRowsOf(s.shop.shopId)).toEqual([
        {
          provider_message_id: 'ses-s2-1',
          email_message_id: 'po-4471@srimurugan.example',
          thread_id: 'po-4471@srimurugan.example',
          sender_address: SENDER,
          sender_name: 'Sri Murugan Jewellers',
          subject: SUBJECT,
        },
      ]);
      const row = toLeadRow(await loadLead(pool, s.shop.ctx, lead.code), s.clock.now(), await leadSlaSettings(pool, s.shop.ctx));
      expect(row).toMatchObject({ leadId: lead.code, source: 'email', state: 'needs_glance' });
      expect(await auditsOf(pool, s.shop, ['lead_created'])).toEqual([
        expect.objectContaining({ actor_id: null, actor_name: 'System (email intake)', actor_role: 'system', entity_id: lead.code }),
      ]);
      expect(await leadAlertsOf(pool, s.shop)).toEqual([{ entity_id: lead.code, entity_version: 1, payload: { phase: 'arrived', state: 'needs_glance', source: 'email', slaPhase: 'running' } }]);
      expect(s.lines).toEqual([`[email] message ses-s2-1 handed to lead intake as ${lead.code}`]);
      const logged = s.lines.join('\n');
      for (const secret of ['bangles', SENDER, 'Murugan', 'PO 4471']) expect(logged).not.toContain(secret);
    });
    it('AC2: arrivedAt is the SES receive time (10:00:00) though the job runs at 10:00:40; the row shows 8 h left', async () => {
      const s = await startEmailIntake(pool, 'Email S2 AC2', { at: '2026-12-01T10:00:40.000Z' });
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY }), { sesMessageId: 'ses-s2-2', receivedAt: '2026-12-01T10:00:00.000Z' });
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead.arrived_at).toEqual(new Date('2026-12-01T10:00:00.000Z'));
      const row = toLeadRow(await loadLead(pool, s.shop.ctx, lead.code), s.clock.now(), await leadSlaSettings(pool, s.shop.ctx));
      expect(row).toMatchObject({ source: 'email', sla: { phase: 'running', label: 'within time · 8 h left' } });
      expect(await slaTimerCount(pool, s.shop)).toBe(1);
    });
    it('AC5: the title is the subject, else "Email from <sender>" (display name, else address); confidence unsure', async () => {
      const s = await startEmailIntake(pool, 'Email S2 AC5');
      await s.deliver(buildMime({ subject: '', text: BODY, messageId: 'a@x' }), { sesMessageId: 'ses-s2-5a' });
      await s.deliver(buildMime({ from: SENDER, subject: '', text: 'Another order: 1 chain 18k', messageId: 'b@x' }), { sesMessageId: 'ses-s2-5b' });
      expect((await leadsOf(pool, s.shop)).map((l) => [l.title, l.customer_name, l.confidence])).toEqual([
        ['Email from Sri Murugan Jewellers', 'Sri Murugan Jewellers', 'unsure'],
        [`Email from ${SENDER}`, SENDER, 'unsure'],
      ]);
    });
    it('an HTML-only email gives its text with the tags removed and white space collapsed', async () => {
      const s = await startEmailIntake(pool, 'Email S2 HTML');
      const html = '<html><head><style>p { color: red }</style></head><body><p>Please make <b>2 bangles</b>&nbsp;22k</p>\n\n<p>Thanks</p></body></html>';
      await s.deliver(buildMime({ subject: SUBJECT, html }), { sesMessageId: 'ses-html' });
      expect((await leadsOf(pool, s.shop))[0].message).toBe('Please make 2 bangles 22k Thanks');
    });
    it('the thread is the first References id, else In-Reply-To, else the Message-ID', async () => {
      const s = await startEmailIntake(pool, 'Email thread');
      await s.deliver(buildMime({ text: 'one', messageId: 'm1@x', references: '<root@x> <m0@x>', inReplyTo: '<m0@x>' }), { sesMessageId: 'ses-t1' });
      await s.deliver(buildMime({ text: 'two', messageId: 'm2@x', inReplyTo: '<m1@x>' }), { sesMessageId: 'ses-t2' });
      await s.deliver(buildMime({ text: 'three', messageId: 'm3@x' }), { sesMessageId: 'ses-t3' });
      expect((await emailRowsOf(s.shop.shopId)).map((r) => r.thread_id)).toEqual(['root@x', 'm1@x', 'm3@x']);
    });
  });
  describe('SES verdicts', () => {
    const PASS = { virus: 'PASS', spam: 'PASS', spf: 'PASS', dkim: 'PASS' };
    it('virus FAIL: no attachment is stored, each gets the virus note, and the lead is still made', async () => {
      const s = await startEmailIntake(pool, 'Email virus');
      await s.deliver(
        buildMime({
          subject: SUBJECT,
          text: BODY,
          attachments: [
            { filename: 'po.pdf', contentType: 'application/pdf', bytes: pdf() },
            { filename: 'design.jpg', contentType: 'image/jpeg', bytes: await jpeg() },
          ],
        }),
        { sesMessageId: 'ses-virus', verdicts: { ...PASS, virus: 'FAIL' } },
      );
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead).toMatchObject({ state: 'needs_glance', message: [BODY, VIRUS_NOTE, VIRUS_NOTE].join('\n') });
      expect(await attachmentsOf(pool, s.shop, lead.code)).toEqual([]);
      expect(s.storage.objects.size).toBe(0);
      const { rows } = await pool.query('select count(*)::int as n from stored_files where shop_id = $1', [s.shop.shopId]);
      expect(rows[0].n).toBe(0);
      expect(s.lines).toContain('[email] message ses-virus: virus verdict FAIL, 2 attachment(s) not stored');
    });
    it('spam FAIL and SPF or DKIM FAIL add warnings to the lead and keep the attachments', async () => {
      const s = await startEmailIntake(pool, 'Email spam');
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY, attachments: [{ filename: 'po.pdf', contentType: 'application/pdf', bytes: pdf() }] }), {
        sesMessageId: 'ses-spam',
        verdicts: { ...PASS, spam: 'FAIL', dkim: 'FAIL' },
      });
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead.message).toBe([BODY, SPAM_NOTE, UNVERIFIED_SENDER_NOTE].join('\n'));
      expect(await attachmentsOf(pool, s.shop, lead.code)).toHaveLength(1);
    });
    it('all PASS adds nothing', async () => {
      const s = await startEmailIntake(pool, 'Email pass');
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY }), { sesMessageId: 'ses-pass', verdicts: PASS });
      expect((await leadsOf(pool, s.shop))[0].message).toBe(BODY);
    });
  });
  describe('S4 email attachments', () => {
    it('AC2: a JPEG and a PDF are stored and attached to the lead in order as po, by System (email intake)', async () => {
      const s = await startEmailIntake(pool, 'Email S4 AC2');
      const attachments = [
        { filename: 'design.jpg', contentType: 'image/jpeg', bytes: await jpeg(320, 240) },
        { filename: 'po-4471.pdf', contentType: 'application/pdf', bytes: pdf() },
      ];
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY, attachments }), { sesMessageId: 'ses-s4-2' });
      const [lead] = await leadsOf(pool, s.shop);
      const [row] = await intakeRowsOf(pool, s.shop);
      expect(row.attachment_file_ids).toHaveLength(2);
      expect(await attachmentsOf(pool, s.shop, lead.code)).toEqual([
        { file: row.attachment_file_ids[0], role: 'po', position: 1, attached_by_name: 'System (email intake)' },
        { file: row.attachment_file_ids[1], role: 'po', position: 2, attached_by_name: 'System (email intake)' },
      ]);
      const { rows: files } = await pool.query(
        'select code, original_name, retention_class, inbound_key from stored_files where shop_id = $1 order by inbound_key',
        [s.shop.shopId],
      );
      expect(files).toEqual([
        { code: row.attachment_file_ids[0], original_name: 'design.jpg', retention_class: 'po', inbound_key: 'email:po-4471@srimurugan.example:0' },
        { code: row.attachment_file_ids[1], original_name: 'po-4471.pdf', retention_class: 'po', inbound_key: 'email:po-4471@srimurugan.example:1' },
      ]);
      expect(lead.message).toBe(BODY);
    });
    it('AC3: a file over the size limit is not kept; the lead is still made with the note on its message', async () => {
      const s = await startEmailIntake(pool, 'Email S4 AC3', { maxBytes: 4096 });
      const big = Buffer.concat([pdf(), Buffer.alloc(8192, 0x20)]);
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY, attachments: [{ filename: 'big.pdf', contentType: 'application/pdf', bytes: big }] }), {
        sesMessageId: 'ses-s4-3',
      });
      const [lead] = await leadsOf(pool, s.shop);
      const [row] = await intakeRowsOf(pool, s.shop);
      expect(row.not_kept_notes).toHaveLength(1);
      expect(row.not_kept_notes[0]).toMatch(/^The attachment was not kept: /);
      expect(lead.message).toBe(`${BODY}\n${row.not_kept_notes[0]}`);
      expect(await attachmentsOf(pool, s.shop, lead.code)).toEqual([]);
      expect((await pool.query('select 1 from stored_files where shop_id = $1', [s.shop.shopId])).rows).toEqual([]);
    });
    it('without file storage each attachment gets the storage-off note and the lead is still made', async () => {
      const s = await startEmailIntake(pool, 'Email storage off', { storage: false });
      await s.deliver(buildMime({ subject: SUBJECT, text: BODY, attachments: [{ filename: 'po.pdf', contentType: 'application/pdf', bytes: pdf() }] }), {
        sesMessageId: 'ses-off',
      });
      const [lead] = await leadsOf(pool, s.shop);
      expect(lead.message).toBe(`${BODY}\n${STORAGE_OFF_NOTE}`);
    });
    it('AC4, S12 AC1: the same email (same Message-ID) delivered twice gives one lead and one file per attachment; the second row is a duplicate of the first', async () => {
      const s = await startEmailIntake(pool, 'Email S12 AC1');
      const raw = buildMime({
        subject: SUBJECT,
        text: BODY,
        attachments: [
          { filename: 'design.jpg', contentType: 'image/jpeg', bytes: await jpeg(320, 240) },
          { filename: 'po-4471.pdf', contentType: 'application/pdf', bytes: pdf() },
        ],
      });
      await s.deliver(raw, { sesMessageId: 'ses-s12-1', receivedAt: '2026-12-01T10:00:00.000Z' });
      s.clock.advance(5 * 60_000);
      // SES delivers the same email again (a new SES id) …
      await s.deliver(raw, { sesMessageId: 'ses-s12-2', receivedAt: '2026-12-01T10:05:00.000Z' });
      // … and SNS redelivers the first notification: the same job run key, so nothing more.
      await s.deliver(raw, { sesMessageId: 'ses-s12-1', receivedAt: '2026-12-01T10:00:00.000Z' });
      await makeScheduler(pool, s.clock, s.shop, [s.job]).tick();
      const leads = await leadsOf(pool, s.shop);
      expect(leads).toHaveLength(1);
      const rows = await intakeRowsOf(pool, s.shop);
      expect(rows.map((r) => [r.provider_message_id, r.lead_code, r.duplicate_of])).toEqual([
        ['ses-s12-1', leads[0].code, null],
        ['ses-s12-2', leads[0].code, rows[0].id],
      ]);
      expect(await attachmentsOf(pool, s.shop, leads[0].code)).toHaveLength(2);
      expect((await pool.query('select 1 from stored_files where shop_id = $1', [s.shop.shopId])).rows).toHaveLength(2);
      expect(rows[1].attachment_file_ids).toEqual(rows[0].attachment_file_ids);
      expect(await auditsOf(pool, s.shop, ['lead_created'])).toEqual([
        expect.objectContaining({ actor_name: 'System (email intake)', entity_id: leads[0].code }),
      ]);
      expect(await slaTimerCount(pool, s.shop)).toBe(1);
      expect(s.lines.filter((l) => l.startsWith('[email]'))).toEqual([
        `[email] message ses-s12-1 handed to lead intake as ${leads[0].code}`,
        `[email] message ses-s12-2 handed to lead intake as ${leads[0].code} (a copy)`,
      ]);
    });
  });
});
