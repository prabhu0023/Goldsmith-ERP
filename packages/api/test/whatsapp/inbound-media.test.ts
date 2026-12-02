/**
 * Inbound media (EP-12-S8): the webhook job downloads each image or document with the provider
 * (a FakeWhatsAppProvider) and stores it through EP-09 Create Inbound file (memory storage),
 * keyed by message id and media id, before the handoff to lead intake. Before EP-29 there is no
 * lead, so the file is kept without an attachment and its id goes in the handoff.
 */
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { tooLargeMessage, typeRefusedMessage } from '../../src/files/file-limits.js';
import { STORAGE_OFF_NOTE, whatsappWebhookJob } from '../../src/whatsapp/inbound.js';
import { WhatsAppProviderError } from '../../src/whatsapp/provider.js';
import { describeDb, testPool } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { executable, jpeg } from '../files/test-images.js';
import { notifyShop } from '../notifications/notify-test-helpers.js';
import { FakeWhatsAppProvider } from './fake-provider.js';
import { fakeIntake, imageMessage, inboundOf, messagesChange, metaBody, queueWebhook, runWebhookHandler } from './whatsapp-test-helpers.js';
const NOW = '2026-12-01T05:30:00.000Z';
const PHONE = '919003744120';
const MB = 1024 * 1024;
const LOOKASIDE = 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=media-1&ext=1764567000&hash=ATsecret';
describeDb('EP-12-S8 inbound media', () => {
  let pool: pg.Pool;
  beforeAll(() => {
    pool = testPool(8);
  });
  afterAll(async () => {
    await pool.end();
  });
  async function setup(opts: { maxBytes?: number; storage?: boolean } = {}) {
    const shop = await notifyShop(pool, 'WhatsApp media shop');
    const fake = new FakeWhatsAppProvider();
    const intake = fakeIntake();
    const clock = manualClock(NOW);
    const storage = new MemoryStorage();
    const lines: string[] = [];
    const files = opts.storage === false ? undefined : { storage, clock, limits: { maxBytes: opts.maxBytes ?? 10 * MB }, log: (l: string) => lines.push(l) };
    const job = whatsappWebhookJob({ pool, provider: fake, intake, files, optOutKeywords: ['STOP'], log: (l) => lines.push(l) });
    const deliver = async (message: Record<string, unknown>, runKey?: string) => {
      await queueWebhook(pool, shop.ctx, metaBody(messagesChange(message)), clock.now(), runKey);
      await makeScheduler(pool, clock, shop, [job]).tick();
    };
    const storedFiles = async () =>
      (
        await pool.query(
          `select code, inbound_key, retention_class, uploaded_by, uploaded_by_name, content_type, original_name
             from stored_files where shop_id = $1 order by code`,
          [shop.shopId],
        )
      ).rows;
    const counts = async () => ({
      attachments: (await pool.query('select 1 from attachments where shop_id = $1', [shop.shopId])).rows.length,
      audits: (await pool.query("select 1 from audit_entries where shop_id = $1 and kind = 'po_attachment_stored'", [shop.shopId])).rows.length,
    });
    return { shop, fake, intake, clock, storage, lines, job, deliver, storedFiles, counts };
  }
  it('AC1: an image is stored through EP-09, its file id is on the InboundMessage and in the handoff', async () => {
    const s = await setup();
    s.fake.media.set('media-1', { bytes: await jpeg(1200, 1600), mimeType: 'image/jpeg' });
    await s.deliver(imageMessage('wamid.S8.1', PHONE, 'media-1'));
    const files = await s.storedFiles();
    expect(files).toEqual([
      {
        code: expect.stringMatching(/^FILE-2026-\d{5}$/),
        inbound_key: 'whatsapp:wamid.S8.1:media-1',
        retention_class: 'po',
        uploaded_by: null,
        uploaded_by_name: 'System (WhatsApp intake)',
        content_type: 'image/jpeg',
        original_name: 'whatsapp-media-1.jpg',
      },
    ]);
    const [row] = await inboundOf(pool, s.shop.ctx);
    expect(row.media_file_ids).toEqual([files[0].code]);
    expect(s.intake.handoffs).toEqual([
      expect.objectContaining({ inboundMessageId: 'wamid.S8.1', mediaFileIds: [files[0].code], notKeptNotes: [] }),
    ]);
    // No lead yet (EP-29): kept, not attached, no attachment audit.
    expect(await s.counts()).toEqual({ attachments: 0, audits: 0 });
  });
  it('AC3: a file of a type not allowed or over the size limit is not kept; the message is still stored and handed over with a note', async () => {
    const s = await setup({ maxBytes: 4096 });
    s.fake.media.set('media-exe', { bytes: executable(), mimeType: 'application/octet-stream' });
    s.fake.media.set('media-big', { bytes: await jpeg(1200, 1600), mimeType: 'image/jpeg' });
    await s.deliver(imageMessage('wamid.S8.3a', PHONE, 'media-exe', { mime_type: 'application/octet-stream' }));
    await s.deliver(imageMessage('wamid.S8.3b', PHONE, 'media-big'));
    expect(await s.storedFiles()).toEqual([]);
    expect((await inboundOf(pool, s.shop.ctx)).map((r) => [r.provider_message_id, r.media_file_ids, r.processed_at !== null])).toEqual([
      ['wamid.S8.3a', [], true],
      ['wamid.S8.3b', [], true],
    ]);
    const notes = s.intake.handoffs.map((h) => h.notKeptNotes);
    expect(notes[0]).toEqual([`The attachment was not kept: ${typeRefusedMessage('po')}`]);
    expect(notes[1]).toEqual([`The attachment was not kept: ${tooLargeMessage(4096)}`]);
    // The big file is stopped at EP-09's limit while downloading, not read whole first.
    expect(s.fake.stoppedAtLimit).toEqual(['media-big']);
  });
  it('AC4: a redelivered message gives one stored file, also when the first run rolled back after storing it', async () => {
    const s = await setup();
    s.fake.media.set('media-4', { bytes: await jpeg(), mimeType: 'image/jpeg' });
    s.intake.failNext();
    await s.deliver(imageMessage('wamid.S8.4', PHONE, 'media-4'));
    expect(await inboundOf(pool, s.shop.ctx)).toEqual([]);
    s.clock.advance(60_000);
    await makeScheduler(pool, s.clock, s.shop, [s.job]).tick();
    s.clock.advance(60_000);
    await s.deliver(imageMessage('wamid.S8.4', PHONE, 'media-4'), 'redelivery');
    const files = await s.storedFiles();
    expect(files).toHaveLength(1);
    expect(await inboundOf(pool, s.shop.ctx)).toEqual([expect.objectContaining({ media_file_ids: [files[0].code] })]);
    expect(s.intake.handoffs).toHaveLength(1);
  });
  it('AC5: the provider media URL is never stored or handed on', async () => {
    const s = await setup();
    s.fake.media.set('media-5', { bytes: await jpeg(), mimeType: 'image/jpeg' });
    await s.deliver(imageMessage('wamid.S8.5', PHONE, 'media-5', { url: LOOKASIDE }));
    const stored = JSON.stringify([await inboundOf(pool, s.shop.ctx), await s.storedFiles(), s.intake.handoffs]);
    expect(stored).not.toContain('lookaside');
    expect(stored).not.toContain('fbsbx');
    expect(stored).not.toContain('http');
  });
  it('without file storage the message goes on with a note; a refused download is a note too; an outage is retried', async () => {
    const off = await setup({ storage: false });
    await off.deliver(imageMessage('wamid.S8.6a', PHONE, 'media-6'));
    expect(off.intake.handoffs.map((h) => h.notKeptNotes)).toEqual([[STORAGE_OFF_NOTE]]);
    const s = await setup();
    // The fake has no media-missing: Meta answers 404 (rejected).
    await s.deliver(imageMessage('wamid.S8.6b', PHONE, 'media-missing'));
    expect(s.intake.handoffs.map((h) => h.notKeptNotes)).toEqual([['The attachment was not kept: it could not be downloaded from WhatsApp.']]);
    // An outage on an early attempt fails the run, so the scheduler retries it.
    s.fake.downloadMedia = async () => {
      throw new WhatsAppProviderError('unavailable', 'The WhatsApp provider answered 503');
    };
    const body = metaBody(messagesChange(imageMessage('wamid.S8.6c', PHONE, 'media-7')));
    await expect(runWebhookHandler(pool, s.shop.ctx, s.job, body, new Date(NOW), 1)).rejects.toThrow('503');
    await runWebhookHandler(pool, s.shop.ctx, s.job, body, new Date(NOW), 5);
    expect(s.intake.handoffs.map((h) => h.inboundMessageId)).toEqual(['wamid.S8.6b', 'wamid.S8.6c']);
  });
});
