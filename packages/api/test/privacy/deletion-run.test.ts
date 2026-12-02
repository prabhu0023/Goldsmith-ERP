/**
 * The deletion run (EP-39-S9): an approved request for Meera Iyer erases her customer record, the
 * name and phone on the leads linked to her by phone, and the files attached to those leads (the
 * objects and their thumbnail and display copies), keeps her piece history by tag and integer
 * units, records the scope and marks the request done. A run that fails part-way is retried and
 * finishes; new audit entries hold no personal value and earlier ones do not change. A linked file
 * that is also attached to a piece is only detached from the leads.
 */
import { DELETION_REQUEST_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { runInTransaction } from '../../src/pipeline/operation-transaction.js';
import { deletionRunJob, runDeletion } from '../../src/privacy/deletion-run.js';
import { addCustomer, addHistory, customerRow, type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import { addPiece, addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock, runsOf } from '../jobs/job-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
const MEERA_PHONE = '+919884021107';
let seq = 0;
describeDb('deletion run (EP-39-S9)', () => {
  let h: CustomersHarness;
  beforeAll(async () => {
    h = await startCustomersHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  interface Seeded {
    customer: { id: string; code: string };
    leadIds: string[];
    otherLeadId: string;
    files: Array<{ id: string; code: string; keys: string[] }>;
    otherFile: { code: string; keys: string[] };
    requestId: string;
  }
  /** Meera Iyer with history, two leads with her phone (a PO and a WhatsApp image), one lead of someone else. */
  async function seed(storage: MemoryStorage, phone = MEERA_PHONE): Promise<Seeded> {
    const n = ++seq;
    const customer = await addCustomer(h, {
      name: 'Meera Iyer',
      phone,
      city: 'Chennai',
      address: '12 Mylapore Road, Chennai',
      dob: '1990-03-14',
      anniversary: '2015-11-20',
      notes: 'Prefers temple designs',
    });
    await addHistory(h, customer.id, [
      { tag: 'TAG-7521', name: 'Temple necklace', units: 784000, on: '2026-09-12T06:00:00Z' },
      { tag: 'TAG-6690', name: 'Kasu mala', units: 574900, on: '2026-06-02T06:00:00Z' },
    ]);
    const digits = phone.slice(3);
    const lead = async (code: string, leadPhone: string, name: string) =>
      (
        await h.pool.query<{ id: string }>(
          `insert into leads (shop_id, code, source, state, arrived_at, customer_name, phone, message)
           values ($1, $2, 'whatsapp', 'opened', now(), $3, $4, 'Temple necklace like the photo') returning id`,
          [h.shop.shopId, code, name, leadPhone],
        )
      ).rows[0].id;
    const leadIds = [
      await lead(`LD-2026-${n}01`, `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`, 'Meera Iyer'),
      await lead(`LD-2026-${n}02`, digits, 'Meera'),
    ];
    const otherLeadId = await lead(`LD-2026-${n}03`, '+91 90000 00001', 'Anita Rao');
    const file = async (code: string, leadId: string, role: 'po' | 'reference') => {
      const id = await addStoredFile(h.pool, h.shop, code, { retentionClass: role === 'po' ? 'po' : 'standard' });
      const { rows } = await h.pool.query<{ storage_key: string }>(
        `update stored_files set thumbnail_key = storage_key || '-thumb', display_key = storage_key || '-display',
                original_name = 'PO Meera Iyer.jpg'
          where id = $1 returning storage_key`,
        [id],
      );
      const keys = [rows[0].storage_key, `${rows[0].storage_key}-thumb`, `${rows[0].storage_key}-display`];
      for (const key of keys) await storage.put(key, Buffer.from('jpeg'), 'image/jpeg');
      await h.pool.query(
        `insert into attachments (shop_id, code, file_id, owner_type, lead_id, role, position, attached_by_name, attached_at)
         values ($1, $2, $3, 'lead', $4, $5, 1, 'Test', now())`,
        [h.shop.shopId, `AT-${code}`, id, leadId, role],
      );
      return { id, code, keys };
    };
    const files = [await file(`FILE-2026-${n}0001`, leadIds[0], 'po'), await file(`FILE-2026-${n}0002`, leadIds[1], 'reference')];
    const other = await file(`FILE-2026-${n}0003`, otherLeadId, 'reference');
    const recorded = await h.asStaff('createDeletionRequest', { customerId: customer.code, receivedVia: 'counter' });
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
    const requestId = String(recorded.body.id);
    const approved = await h.asOwner('decideDeletionRequest', {
      requestId,
      version: 1,
      decision: 'approve',
      reason: 'Customer asked at the counter',
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    return { customer, leadIds, otherLeadId, files, otherFile: { code: other.code, keys: other.keys }, requestId };
  }
  const logged: string[] = [];
  const scheduler = (storage: MemoryStorage | undefined, clock = manualClock(new Date(SERVER_NOW.getTime() + 60_000))) => ({
    clock,
    run: makeScheduler(h.pool, clock, h.shop, [deletionRunJob({ storage, log: (line) => logged.push(line) })]),
  });
  /** The request as the owner's list shows it. */
  const request = async (requestId: string): Promise<Record<string, unknown> | undefined> => {
    const list = await h.asOwner('listDeletionRequests', { pageSize: 200 });
    return (list.body.items as Array<Record<string, unknown>>).find((r) => r.id === requestId);
  };
  const leads = async (ids: string[]) =>
    (
      await h.pool.query<{ customer_name: string | null; phone: string | null }>(
        'select customer_name, phone from leads where shop_id = $1 and id = any($2::uuid[]) order by code',
        [h.shop.shopId, ids],
      )
    ).rows;
  const auditSnapshot = async () =>
    (
      await h.pool.query<{ id: string; entry: string }>(
        'select id, row_to_json(a)::text as entry from audit_entries a where shop_id = $1 order by id',
        [h.shop.shopId],
      )
    ).rows;
  describe('a full run', () => {
    const storage = new MemoryStorage();
    let s: Seeded;
    let earlier: Array<{ id: string; entry: string }>;
    beforeAll(async () => {
      s = await seed(storage);
      earlier = await auditSnapshot();
      await scheduler(storage).run.tick();
    });
    it('AC1: name, phone, address, birthday and anniversary are gone from the customer and the linked leads', async () => {
      expect(await customerRow(h, s.customer.code)).toMatchObject({
        name: 'Erased customer',
        phone: null,
        address: null,
        dob: null,
        anniversary: null,
        status: 'erased',
        opted_in: false,
      });
      expect(await leads(s.leadIds)).toEqual([
        { customer_name: null, phone: null },
        { customer_name: null, phone: null },
      ]);
      expect(await leads([s.otherLeadId])).toEqual([{ customer_name: 'Anita Rao', phone: '+91 90000 00001' }]);
    });
    it('AC2: the history rows TAG-7521 and TAG-6690 remain with name, integer units and date', async () => {
      const { rows } = await h.pool.query(
        `select tag_no, name, pure_units, on_at from customer_history where shop_id = $1 and customer_id = $2 order by position`,
        [h.shop.shopId, s.customer.id],
      );
      expect(rows.map((r) => ({ ...r, pure_units: Number(r.pure_units) }))).toEqual([
        { tag_no: 'TAG-7521', name: 'Temple necklace', pure_units: 784000, on_at: new Date('2026-09-12T06:00:00Z') },
        { tag_no: 'TAG-6690', name: 'Kasu mala', pure_units: 574900, on_at: new Date('2026-06-02T06:00:00Z') },
      ]);
      for (const r of rows) expect(Number.isSafeInteger(Number(r.pure_units)) && String(r.pure_units) === String(Number(r.pure_units))).toBe(true);
      const read = await h.asStaff('readCustomer', { customerId: s.customer.code });
      expect(read.status).toBe(404);
    });
    it('AC3: the files and their copies are deleted from storage, detached, and their links stop working', async () => {
      for (const f of s.files) for (const key of f.keys) expect(storage.objects.has(key), key).toBe(false);
      for (const key of s.otherFile.keys) expect(storage.objects.has(key), key).toBe(true);
      const { rows } = await h.pool.query<{ removed_at: Date | null; original_name: string; attachments: number }>(
        `select f.removed_at, f.original_name,
                (select count(*)::int from attachments a where a.shop_id = f.shop_id and a.file_id = f.id) as attachments
           from stored_files f where f.shop_id = $1 and f.id = any($2::uuid[]) order by f.code`,
        [h.shop.shopId, s.files.map((f) => f.id)],
      );
      expect(rows).toEqual([
        { removed_at: new Date(SERVER_NOW.getTime() + 60_000), original_name: 'erased', attachments: 0 },
        { removed_at: new Date(SERVER_NOW.getTime() + 60_000), original_name: 'erased', attachments: 0 },
      ]);
      for (const f of s.files) {
        const links = await h.asOwner('readFileLinks', { files: [{ fileId: f.code, size: 'display' }] });
        expect(links.status, JSON.stringify(links.body)).toBe(404);
        expect(links.body.code).toBe('not_found');
      }
      const other = await h.asOwner('readFileLinks', { files: [{ fileId: s.otherFile.code, size: 'display' }] });
      expect(other.status).toBe(200);
    });
    it('AC4: the request is done, with the completion time and the scope of erasure', async () => {
      expect(await request(s.requestId)).toMatchObject({
        status: 'done',
        customerName: 'Erased customer',
        completedAt: new Date(SERVER_NOW.getTime() + 60_000).toISOString(),
        scope: { customer: 1, leads: 2, files: 2, erasedFields: ['name', 'phone', 'address', 'dob', 'anniversary'] },
      });
      const { rows } = await h.pool.query<{ status: string }>(
        `select status from pending_jobs where shop_id = $1 and job_name = 'deletion-run' and run_key = $2`,
        [h.shop.shopId, s.requestId],
      );
      expect(rows).toEqual([{ status: 'done' }]);
      expect(logged).toContain(`[jobs] deletion-run ${s.requestId} done customer=1 leads=2 files=2`);
    });
    it('AC6: new entries name the request and field kinds, hold no name or phone; earlier entries are unchanged', async () => {
      const now = await auditSnapshot();
      const before = new Map(earlier.map((e) => [e.id, e.entry]));
      for (const e of earlier) expect(now.find((x) => x.id === e.id)?.entry, e.id).toBe(e.entry);
      const added = now.filter((e) => !before.has(e.id));
      const kinds = added.map((e) => (JSON.parse(e.entry) as { kind: string }).kind).sort();
      expect(kinds).toEqual(['customer_erased', 'deletion_run_done']);
      for (const e of added) {
        expect(e.entry).not.toContain('Meera');
        expect(e.entry).not.toContain('9884021107');
        expect(e.entry).not.toContain('98840');
        expect(e.entry).toContain(s.requestId);
        const entry = JSON.parse(e.entry) as { actor_name: string; actor_role: string; actor_id: string | null };
        expect(entry).toMatchObject({ actor_name: 'System (deletion run)', actor_role: 'system', actor_id: null });
      }
      const done = JSON.parse(added.find((e) => e.entry.includes('deletion_run_done'))?.entry ?? '{}') as Record<string, unknown>;
      expect(done).toMatchObject({ entity_type: 'deletion_request', entity_id: s.requestId, reference: s.customer.code });
      expect(JSON.parse(String(done.detail))).toEqual({
        customer: 1,
        leads: 2,
        files: 2,
        erasedFields: ['name', 'phone', 'address', 'dob', 'anniversary'],
      });
    });
    it("the owner's notice about the request no longer names the customer", async () => {
      const { rows } = await h.pool.query<{ variables: Record<string, unknown> }>(
        `select variables from notifications where shop_id = $1 and entity_type = 'deletion_request' and entity_id = $2`,
        [h.shop.shopId, s.requestId],
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(r.variables).toEqual({ requestId: s.requestId, customerName: 'Erased customer' });
    });
    it('a second run of a done request does nothing', async () => {
      const entries = (await auditSnapshot()).length;
      const result = await runInTransaction(h.pool, (tx) => runDeletion(tx, h.shop, { storage, log: () => {} }, s.requestId, new Date()), () => {});
      expect(result).toBeNull();
      expect((await auditSnapshot()).length).toBe(entries);
      expect((await request(s.requestId))?.status).toBe('done');
    });
  });
  it('AC5: a run that fails part-way is retried and finishes, without failing on what was already erased', async () => {
    const storage = new MemoryStorage();
    const s = await seed(storage, '+919884021208');
    // The second file's original cannot be deleted on the first try: the first file's objects go, then the run fails.
    storage.failKeys.add(s.files[1].keys[0]);
    const { clock, run } = scheduler(storage);
    await run.tick();
    expect(s.files[0].keys.some((k) => storage.objects.has(k))).toBe(false);
    expect((await request(s.requestId))?.status).toBe('approved');
    expect(await customerRow(h, s.customer.code)).toMatchObject({ name: 'Meera Iyer', status: 'active' });
    const failed = await runsOf(h.pool, h.shop, 'deletion-run');
    expect(failed.some((r) => r.result === 'retrying' && r.error_text?.includes('failKeys'))).toBe(true);
    storage.failKeys.clear();
    clock.advance(31_000);
    await run.tick();
    expect(await request(s.requestId)).toMatchObject({ status: 'done', scope: { customer: 1, leads: 2, files: 2 } });
    for (const f of s.files) for (const key of f.keys) expect(storage.objects.has(key), key).toBe(false);
    expect(await customerRow(h, s.customer.code)).toMatchObject({ name: 'Erased customer', phone: null, status: 'erased' });
    const erased = await h.pool.query(`select 1 from audit_entries where shop_id = $1 and kind = 'customer_erased' and entity_id = $2`, [
      h.shop.shopId,
      s.customer.code,
    ]);
    expect(erased.rows).toHaveLength(1);
  });
  it('a linked file also attached to a piece is only detached from the leads, and the piece keeps it (FU-107)', async () => {
    const storage = new MemoryStorage();
    const s = await seed(storage, '+919884021511');
    const pieceId = await addPiece(h.pool, h.shop, `TAG-S9-${seq}`);
    const shared = s.files[1];
    await h.pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       values ($1, $2, $3, 'piece', $4, 'photo', 1, 'Test', now())`,
      [h.shop.shopId, `AT-P-${shared.code}`, shared.id, pieceId],
    );
    await scheduler(storage).run.tick();
    expect((await request(s.requestId))?.status).toBe('done');
    for (const key of s.files[0].keys) expect(storage.objects.has(key), key).toBe(false);
    for (const key of shared.keys) expect(storage.objects.has(key), key).toBe(true);
    const { rows } = await h.pool.query<{ owner_type: string; removed_at: Date | null }>(
      `select a.owner_type, f.removed_at from attachments a join stored_files f on f.shop_id = a.shop_id and f.id = a.file_id
        where a.shop_id = $1 and a.file_id = $2`,
      [h.shop.shopId, shared.id],
    );
    expect(rows).toEqual([{ owner_type: 'piece', removed_at: null }]);
  });
  it('EP-29 intake data on the linked leads is erased: title, message, field values, intake messages and a copy’s file', async () => {
    const storage = new MemoryStorage();
    const n = ++seq;
    const customer = await addCustomer(h, { name: 'Meera Iyer', phone: '+919884021612' });
    const { rows: leadRows } = await h.pool.query<{ id: string }>(
      `insert into leads (shop_id, code, source, state, arrived_at, title, customer_name, phone, message)
       values ($1, $2, 'whatsapp', 'needs_glance', now(), 'WhatsApp from +91 98840 21612', 'Meera Iyer', '+91 98840 21612',
               'Meera here, temple necklace please') returning id`,
      [h.shop.shopId, `LD-2026-${n}01`],
    );
    const leadId = leadRows[0].id;
    await h.pool.query(
      `insert into lead_fields (shop_id, lead_id, position, field_key, label, value, flagged, corrected_value)
       values ($1, $2, 0, 'customer', 'Customer', 'Meera Iyer', false, 'Meera I.'),
              ($1, $2, 1, 'items', 'What they want', 'Meera here, temple necklace please', true, null)`,
      [h.shop.shopId, leadId],
    );
    // A copy's photo is kept on its intake message only, not attached to the lead.
    const copyFile = await addStoredFile(h.pool, h.shop, `FILE-2026-${n}0009`, { retentionClass: 'po' });
    const { rows: keyRows } = await h.pool.query<{ storage_key: string }>('select storage_key from stored_files where id = $1', [copyFile]);
    await storage.put(keyRows[0].storage_key, Buffer.from('jpeg'), 'image/jpeg');
    const { rows: first } = await h.pool.query<{ id: string }>(
      `insert into inbound_messages (shop_id, channel, provider_message_id, sender_phone, sender_name, received_at, raw_text, content_hash, lead_id)
       values ($1, 'whatsapp', $2, '+91 98840 21612', 'Meera', now(), 'Meera here, temple necklace please', 'h1', $3) returning id`,
      [h.shop.shopId, `wamid.E${n}.1`, leadId],
    );
    await h.pool.query(
      `insert into inbound_messages (shop_id, channel, provider_message_id, sender_phone, sender_name, received_at, raw_text,
         content_hash, attachment_file_ids, lead_id, duplicate_of)
       values ($1, 'whatsapp', $2, '+91 98840 21612', 'Meera', now(), 'Meera here, temple necklace please', 'h1', $3, $4, $5)`,
      [h.shop.shopId, `wamid.E${n}.2`, [`FILE-2026-${n}0009`], leadId, first[0].id],
    );
    const recorded = await h.asStaff('createDeletionRequest', { customerId: customer.code, receivedVia: 'counter' });
    const requestId = String(recorded.body.id);
    const approved = await h.asOwner('decideDeletionRequest', { requestId, version: 1, decision: 'approve', reason: 'Asked' });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    await scheduler(storage).run.tick();
    expect(await request(requestId)).toMatchObject({ status: 'done', scope: { leads: 1, files: 1 } });
    const lead = await h.pool.query('select title, customer_name, phone, message from leads where id = $1', [leadId]);
    expect(lead.rows).toEqual([{ title: 'Erased customer', customer_name: null, phone: null, message: null }]);
    const fields = await h.pool.query('select value, corrected_value from lead_fields where lead_id = $1 order by position', [leadId]);
    expect(fields.rows).toEqual([
      { value: null, corrected_value: null },
      { value: null, corrected_value: null },
    ]);
    const messages = await h.pool.query(
      `select sender_phone, sender_address, sender_name, subject, raw_text, content_hash, lead_id
         from inbound_messages where shop_id = $1 and lead_id = $2 order by provider_message_id`,
      [h.shop.shopId, leadId],
    );
    expect(messages.rows).toEqual([
      { sender_phone: 'erased', sender_address: null, sender_name: null, subject: null, raw_text: null, content_hash: null, lead_id: leadId },
      { sender_phone: 'erased', sender_address: null, sender_name: null, subject: null, raw_text: null, content_hash: null, lead_id: leadId },
    ]);
    expect(storage.objects.has(keyRows[0].storage_key)).toBe(false);
    const removed = await h.pool.query<{ removed_at: Date | null }>('select removed_at from stored_files where id = $1', [copyFile]);
    expect(removed.rows[0].removed_at).not.toBeNull();
  });
  it('a run with files to remove and no file storage fails and leaves the request approved', async () => {
    const s = await seed(new MemoryStorage(), '+919884021309');
    await expect(
      runInTransaction(h.pool, (tx) => runDeletion(tx, h.shop, { log: () => {} }, s.requestId, new Date()), () => {}),
    ).rejects.toThrow('File storage is not configured');
    expect((await request(s.requestId))?.status).toBe('approved');
  });
  it('a refused or open request is never run', async () => {
    const customer = await addCustomer(h, { name: 'Meera Iyer', phone: '+919884021410' });
    const recorded = await h.asStaff('createDeletionRequest', { customerId: customer.code, receivedVia: 'counter' });
    const requestId = String(recorded.body.id);
    const runOnce = () => runInTransaction(h.pool, (tx) => runDeletion(tx, h.shop, { log: () => {} }, requestId, new Date()), () => {});
    expect(await runOnce()).toBeNull();
    expect((await h.asOwner('decideDeletionRequest', { requestId, version: 1, decision: 'refuse', reason: 'Invoice open' })).status).toBe(200);
    expect(await runOnce()).toBeNull();
    expect(await customerRow(h, customer.code)).toMatchObject({ name: 'Meera Iyer', status: 'active' });
    const again = await h.asOwner('decideDeletionRequest', { requestId, version: 2, decision: 'approve', reason: 'Asked' });
    expect(again.body).toEqual({ code: 'conflict', message: DELETION_REQUEST_MESSAGES.alreadyDecided });
  });
});
