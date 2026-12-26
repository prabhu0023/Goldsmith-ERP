/**
 * Shop scoping over the production contract (EP-40-S5 AC8, D7): a signed-in user of shop A who
 * calls every list and read operation, with or without a forged `shopId` in the body, never sees
 * a record of shop B, and shop B's rows are unchanged afterwards. The shop comes from the session
 * only; a `shopId` in the body is ignored or refused. The EP-39 operations (consent history,
 * deletion requests, access review) are covered too, writes included (EP-39-S15 AC6, epic AC7).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addKarigar, addPiece, addStoredFile, describeDb, newShop, type TestShop } from '../db/db-test-helpers.js';
import { addCustomer, addKarigarJob, addLead } from '../jobs/job-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { type Harness, newSession, newUser, startHarness } from '../support/api-harness.js';
const B_USER = 'Bhavna Quillfeather';
const B_PHONE = '+91 98765 43210';
const B_FILE = 'FILE-2026-0B001';
const B_ATTACHMENT = 'AT-2026-0B001';
const B_JOB = 'MO-2026-0B01';
const B_LEAD = 'LD-2026-0B01';
const B_RUN = 'JR-2026-0B001';
const B_AUDIT_SUMMARY = 'Shop B private change';
const B_POOL_NOTE = 'Shop B pool note 7731';
const B_POOL_KARIGAR = 'KG-B-POOL';
const B_POOL_JOB = 'MO-B-POOL-1';
const B_WA_TEMPLATE = 'shop_b_private_offer';
const B_WA_MESSAGE = 'WA-2026-0B001';
const B_DESIGN = 'DS-0901';
const B_DESIGN_NAME = 'Shop B Peacock 7731';
const B_PARCEL = 'BATCH-2026-0B1';
const B_PARCEL_PO = 'PO-B-7731';
const B_CUSTOMER = 'CU-B-0001';
const B_CUSTOMER_NAME = 'Bhavna Customer Zephyr';
const B_CUSTOMER_PHONE = '+91 98765 11122';
const B_ESTIMATE = 'EST-2026-0B01';
const B_ESTIMATE_PIECE = 'Shop B Estimate Piece 7731';
const B_EVIDENCE = 'wamid.shop-b-7731';
const B_DELETION = 'DR-001';
const B_DELETION_REASON = 'Shop B deletion reason 4410';
const B_REVIEW = 'AR-001';
const B_BROADCAST = 'BC-2026-0B01';
const B_BROADCAST_TEXT = 'Shop B broadcast text 7731';
const B_SHOWCASE = 'SC-2026-0B01';
const B_PROBLEM = 'PR-0B01';
const B_PROBLEM_TEXT = 'Shop B problem text 7731';
const B_TABLES = [
  'users',
  'pieces',
  'stored_files',
  'attachments',
  'karigar_jobs',
  'leads',
  'job_runs',
  'audit_entries',
  'metal_pools',
  'pool_entries',
  'customers',
  'consent_events',
  'deletion_requests',
  'access_reviews',
  'whatsapp_templates',
  'whatsapp_outbound_messages',
  'parcels',
  'problems',
  'broadcasts',
  'showcases',
  'showcase_pieces',
  'estimates',
  'estimate_lines',
];
/** Every string value in a request body, however deep. */
const stringsIn = (v: unknown): string[] =>
  typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(stringsIn) : [];
describeDb('shop scoping over the production contract (EP-40-S5 AC8, D7)', () => {
  let h: Harness;
  let shopB: TestShop;
  let owner: string;
  let karigar: string;
  let bAuditId: string;
  let bUserId: string;
  let markers: string[];
  async function snapshotB(): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    for (const table of B_TABLES) {
      const { rows } = await h.pool.query(
        `select count(*)::int as n, coalesce(md5(string_agg(row_to_json(t)::text, '|' order by row_to_json(t)::text)), '') as digest
           from ${table} t where shop_id = $1`,
        [shopB.shopId],
      );
      out[table] = `${rows[0].n}:${rows[0].digest}`;
    }
    return out;
  }
  beforeAll(async () => {
    h = await startHarness({ production: true });
    owner = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Sanjay Seth', role: 'owner' }));
    const kg = await addKarigar(h.pool, h.shop, 'KG-A1');
    karigar = await newSession(
      h.pool,
      h.shop,
      await newUser(h.pool, h.shop, { name: 'Lakshmi Devi', role: 'karigar', karigarId: kg }),
    );
    await addKarigarJob(h.pool, h.shop, { code: 'MO-2026-0A01', dueDate: '2026-11-28T00:00:00Z', karigarCode: 'KG-A1X' });
    await h.pool.query(`update karigar_jobs set karigar_id = $2 where shop_id = $1`, [h.shop.shopId, kg]);
    await addPiece(h.pool, h.shop, 'TAG-8841');
    // Shop B: a user, a piece with an attached photo, a lead, a job, a job run and an audit entry.
    shopB = await newShop(h.pool, 'Shop B');
    const userB = await newUser(h.pool, shopB, { name: B_USER, role: 'owner', phone: B_PHONE });
    const pieceB = await addPiece(h.pool, shopB, 'TAG-8841');
    const fileB = await addStoredFile(h.pool, shopB, B_FILE);
    await h.pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, piece_id, role, position, attached_by_name, attached_at)
       values ($1, $2, $3, 'piece', $4, 'photo', 1, 'Test', now())`,
      [shopB.shopId, B_ATTACHMENT, fileB, pieceB],
    );
    await addLead(h.pool, shopB, { code: B_LEAD, arrivedAt: '2026-11-21T09:00:00Z' });
    await addKarigarJob(h.pool, shopB, { code: B_JOB, dueDate: '2026-11-28T00:00:00Z' });
    await h.pool.query(
      `insert into job_runs (shop_id, code, job_name, scheduled_at, started_at, attempts, result, error_text)
       values ($1, $2, 'lead_sla_breach', now(), now(), 1, 'failed', 'Shop B run failure')`,
      [shopB.shopId, B_RUN],
    );
    // Shop B's metal pool: an entry with a note, and a karigar with an open job holding gold.
    const poolB = await h.pool.query<{ id: string }>(
      'insert into metal_pools (shop_id, balance_units) values ($1, 7731) returning id',
      [shopB.shopId],
    );
    await h.pool.query(
      `insert into pool_entries (shop_id, location_id, metal_pool_id, code, at, kind, delta_units, note, actor_name)
       values ($1, $2, $3, 'PL-001', now(), 'opening', 7731, $4, 'Bhavna')`,
      [shopB.shopId, shopB.locationId, poolB.rows[0].id, B_POOL_NOTE],
    );
    const karigarB = await addKarigar(h.pool, shopB, B_POOL_KARIGAR);
    await h.pool.query(
      `insert into karigar_jobs (shop_id, code, karigar_id, status, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       values ($1, $2, $3, 'on_bench', 100000, 90000, 500, 5551234)`,
      [shopB.shopId, B_POOL_JOB, karigarB],
    );
    // Shop B's open parcel (EP-21).
    await h.pool.query(
      `insert into parcels (shop_id, location_id, code, karigar_id, po_ref, arrived_at) values ($1, $2, $3, $4, $5, now())`,
      [shopB.shopId, shopB.locationId, B_PARCEL, karigarB, B_PARCEL_PO],
    );
    // Shop B's open problem on its parcel (EP-24).
    await h.pool.query(
      `insert into problems (shop_id, code, target_kind, parcel_id, text, raised_by_name, raised_by_role, raised_at, status)
       select $1, $2, 'parcel', id, $3, $4, 'owner', now(), 'open' from parcels where shop_id = $1 and code = $5`,
      [shopB.shopId, B_PROBLEM, B_PROBLEM_TEXT, B_USER, B_PARCEL],
    );
    // Shop B's WhatsApp: a template and a message sent to its owner (EP-12).
    const senderB = await h.pool.query<{ id: string }>(
      `insert into whatsapp_sender_identities (shop_id, display_name, phone_e164, provider_account_ref)
       values ($1, 'Shop B desk', '+919876543210', 'pn-b-1') returning id`,
      [shopB.shopId],
    );
    const templateB = await h.pool.query<{ id: string }>(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, status, created_at, updated_at)
       values ($1, $2, 'broadcast', 'en', 'Shop B offer for {{1}}', 'approved', now(), now()) returning id`,
      [shopB.shopId, B_WA_TEMPLATE],
    );
    await h.pool.query(
      `insert into whatsapp_outbound_messages (shop_id, code, recipient_type, recipient_user_id, recipient_phone, sender_identity_id,
         template_id, session, status, created_at, source_kind, requested_by_user_id)
       values ($1, $2, 'user', $3, '+919876543210', $4, $5, false, 'sent', now(), 'broadcast', $3)`,
      [shopB.shopId, B_WA_MESSAGE, userB, senderB.rows[0].id, templateB.rows[0].id],
    );
    // Shop B's sold-out design: its only piece was billed, made by shop B's karigar.
    const categoryB = await addEntry(h.pool, shopB, 'categories', { code: 'CAT-0901', name: 'Shop B category' });
    const styleB = await addEntry(h.pool, shopB, 'styles', { code: 'STY-0901', name: 'Shop B style' });
    const designB = await h.pool.query<{ id: string }>(
      'insert into designs (shop_id, code, name, category_id, style_id) values ($1, $2, $3, $4, $5) returning id',
      [shopB.shopId, B_DESIGN, B_DESIGN_NAME, categoryB, styleB],
    );
    const soldB = await addPiece(h.pool, shopB, 'TAG-0901');
    await h.pool.query(`update pieces set design_id = $2, made_by_id = $3, status = 'billed', sold_at = now() where id = $1`, [
      soldB,
      designB.rows[0].id,
      karigarB,
    ]);
    // Shop B's customer with a consent entry, an open deletion request and a done access review.
    // Her birthday is the harness day (21 November), so shop B's wishes queue would list her (EP-33).
    const customerB = await addCustomer(h.pool, shopB, {
      code: B_CUSTOMER,
      name: B_CUSTOMER_NAME,
      phone: B_CUSTOMER_PHONE,
      dob: '1990-11-21',
    });
    // Shop B's estimate with one line (touch estimates).
    const estimateB = await h.pool.query<{ id: string }>(
      `insert into estimates (shop_id, code, customer_id, created_by, created_at) values ($1, $2, $3, $4, now()) returning id`,
      [shopB.shopId, B_ESTIMATE, customerB, userB],
    );
    await h.pool.query(
      `insert into estimate_lines (shop_id, estimate_id, piece_id, position, tag_no, name, purity_label, gross_units, stone_units, net_units,
         touch_bp, add_on_bp, add_on_source, charged_bp, fine_units, stone_amount_paise, hallmark_paise)
       values ($1, $2, $3, 0, 'TAG-8841', $4, '22K', 708200, 0, 708200, 9160, 740, 'customer', 9900, 701118, 0, 0)`,
      [shopB.shopId, estimateB.rows[0].id, pieceB, B_ESTIMATE_PIECE],
    );
    await h.pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, recorded_by, at, evidence_ref)
       values ($1, $2, 'opt_in', 'whatsapp_reply', null, now(), $3)`,
      [shopB.shopId, customerB, B_EVIDENCE],
    );
    await h.pool.query(
      `insert into deletion_requests (shop_id, code, customer_id, received_via, received_at, recorded_by, reason)
       values ($1, $2, $3, 'counter', now(), $4, $5)`,
      [shopB.shopId, B_DELETION, customerB, userB, B_DELETION_REASON],
    );
    await h.pool.query(
      `insert into access_reviews (shop_id, code, due_at, done_at, done_by, users_reviewed, users_deactivated)
       values ($1, $2, now(), now(), $3, 7, 3)`,
      [shopB.shopId, B_REVIEW, userB],
    );
    // Shop B's broadcast draft (EP-34) with a shop B piece attached.
    const broadcastB = await h.pool.query<{ id: string }>(
      `insert into broadcasts (shop_id, code, audience, message, status) values ($1, $2, 'All', $3, 'draft') returning id`,
      [shopB.shopId, B_BROADCAST, B_BROADCAST_TEXT],
    );
    await h.pool.query('insert into broadcast_pieces (shop_id, broadcast_id, piece_id, position) values ($1, $2, $3, 0)', [
      shopB.shopId,
      broadcastB.rows[0].id,
      pieceB,
    ]);
    // Shop B's showcase draft (EP-34) with the same shop B piece.
    const showcaseB = await h.pool.query<{ id: string }>(`insert into showcases (shop_id, code) values ($1, $2) returning id`, [shopB.shopId, B_SHOWCASE]);
    await h.pool.query('insert into showcase_pieces (shop_id, showcase_id, piece_id, position) values ($1, $2, $3, 0)', [
      shopB.shopId,
      showcaseB.rows[0].id,
      pieceB,
    ]);
    bAuditId = (
      await h.pool.query<{ id: string }>(
        `insert into audit_entries (shop_id, at, actor_id, actor_name, actor_role, kind, entity_type, entity_id, summary)
         values ($1, now(), $3, 'Bhavna', 'owner', 'setting_changed', 'setting', 'REC-B', $2) returning id`,
        [shopB.shopId, B_AUDIT_SUMMARY, userB],
      )
    ).rows[0].id;
    markers = [
      shopB.shopId,
      B_ESTIMATE_PIECE,
      B_USER,
      B_PHONE,
      B_FILE,
      B_ATTACHMENT,
      B_JOB,
      B_LEAD,
      B_RUN,
      B_AUDIT_SUMMARY,
      B_POOL_NOTE,
      B_POOL_JOB,
      B_DESIGN_NAME,
      B_PARCEL,
      B_PARCEL_PO,
      B_PROBLEM,
      B_PROBLEM_TEXT,
      B_BROADCAST,
      B_BROADCAST_TEXT,
      B_SHOWCASE,
      '555.1234',
      bAuditId,
      'Shop B run failure',
      B_WA_TEMPLATE,
      B_CUSTOMER_NAME,
      B_CUSTOMER_PHONE,
      '9876511122',
      B_EVIDENCE,
      B_DELETION_REASON,
      customerB,
    ];
    bUserId = userB;
  }, 30_000);
  afterAll(async () => {
    await h?.close();
  });
  type Call = [op: string, input: () => Record<string, unknown>, session: () => string];
  const CALLS: Call[] = [
    ['listUsers', () => ({}), () => owner],
    ['listAuditEntries', () => ({}), () => owner],
    ['readAuditEntry', () => ({ id: bAuditId }), () => owner],
    ['listJobRuns', () => ({}), () => owner],
    ['listAttachments', () => ({ ownerType: 'piece', ownerId: 'TAG-8841' }), () => owner],
    ['readFileLinks', () => ({ files: [{ fileId: B_FILE, size: 'display' }] }), () => owner],
    ['readRailBadges', () => ({}), () => owner],
    ['listLeads', () => ({ tab: 'all' }), () => owner],
    ['readLead', () => ({ leadId: B_LEAD }), () => owner],
    ['readLateLeads', () => ({}), () => owner],
    ['confirmLead', () => ({ leadId: B_LEAD, version: 1, customerName: 'Forged', neededBy: null, items: [{ name: 'Ring', qty: 1 }] }), () => owner],
    ['markLeadNotAnOrder', () => ({ leadId: B_LEAD }), () => owner],
    ['readPoolBalance', () => ({}), () => owner],
    ['listPoolEntries', () => ({}), () => owner],
    ['readCustodySummary', () => ({}), () => owner],
    ['readGoldWithKarigar', () => ({ karigarId: 'KG-B-POOL' }), () => owner],
    ['readSettings', () => ({}), () => owner],
    ['listSettingChanges', () => ({}), () => owner],
    ['listMyJobs', () => ({}), () => karigar],
    ['readMyJob', () => ({ jobId: B_JOB }), () => karigar],
    ['readMyBench', () => ({}), () => karigar],
    ['listWhatsAppTemplates', () => ({}), () => owner],
    ['listWishesQueue', () => ({}), () => owner],
    ['readWishSetup', () => ({}), () => owner],
    ['listSentWishes', () => ({}), () => owner],
    ['readWishPreview', () => ({ customerId: B_CUSTOMER, occasion: 'birthday' }), () => owner],
    ['countAudience', () => ({ audience: 'All' }), () => owner],
    ['listBroadcastTemplates', () => ({}), () => owner],
    ['listShareablePieces', () => ({}), () => owner],
    ['readBroadcastDraft', () => ({ broadcastId: B_BROADCAST }), () => owner],
    ['readLatestBroadcast', () => ({}), () => owner],
    ['readBroadcastPreview', () => ({ broadcastId: B_BROADCAST }), () => owner],
    ['updateBroadcastDraft', () => ({ broadcastId: B_BROADCAST, version: 1, audience: 'Regular' }), () => owner],
    ['readBroadcastStatus', () => ({ broadcastId: B_BROADCAST }), () => owner],
    ['sendBroadcast', () => ({ broadcastId: B_BROADCAST, version: 1 }), () => owner],
    ['scheduleBroadcast', () => ({ broadcastId: B_BROADCAST, version: 1, sendAt: '2030-01-01T10:00' }), () => owner],
    ['cancelScheduledBroadcast', () => ({ broadcastId: B_BROADCAST }), () => owner],
    ['readShowcaseDraft', () => ({ showcaseId: B_SHOWCASE }), () => owner],
    ['updateShowcaseDraft', () => ({ showcaseId: B_SHOWCASE, version: 1, pieceIds: [] }), () => owner],
    ['sendShowcase', () => ({ showcaseId: B_SHOWCASE, version: 1, to: { kind: 'one', customerId: B_CUSTOMER } }), () => owner],
    ['createShowcaseLink', () => ({ showcaseId: B_SHOWCASE, version: 1 }), () => owner],
    ['revokeShowcaseLink', () => ({ showcaseId: B_SHOWCASE }), () => owner],
    ['listOptedInCustomers', () => ({}), () => owner],
    ['readCustomerTerms', () => ({ customerId: B_CUSTOMER }), () => owner],
    ['listEstimates', () => ({}), () => owner],
    ['readEstimate', () => ({ estimateId: B_ESTIMATE }), () => owner],
    ['readWhatsAppMessageStatus', () => ({ id: B_WA_MESSAGE }), () => owner],
    ['readJob', () => ({ jobId: B_POOL_JOB }), () => owner],
    ['readSuggestedGold', () => ({ karigarId: B_POOL_KARIGAR, qty: 1, targetGrossG: '1.0000' }), () => owner],
    ['readJobTracker', () => ({}), () => owner],
    ['readJobTracker', () => ({ karigarId: B_POOL_KARIGAR }), () => owner],
    ['readOverdueJobs', () => ({}), () => owner],
    ['readJobSettlement', () => ({ jobId: B_POOL_JOB }), () => owner],
    ['readReorderDraft', () => ({ designId: B_DESIGN }), () => owner],
    ['listParcels', () => ({}), () => owner],
    ['readParcel', () => ({ parcelId: B_PARCEL }), () => owner],
    ['readParcelVerdict', () => ({ parcelId: B_PARCEL }), () => owner],
    ['readKarigarRecentGaps', () => ({ parcelId: B_PARCEL }), () => owner],
    ['releaseParcel', () => ({ parcelId: B_PARCEL, version: 1 }), () => owner],
    ['ownerSendBack', () => ({ parcelId: B_PARCEL, version: 1 }), () => owner],
    ['ownerRecheckTag', () => ({ parcelId: B_PARCEL, version: 1, tagNo: 'TAG-8841' }), () => owner],
    ['ownerAcceptLoss', () => ({ parcelId: B_PARCEL, version: 1, reason: 'Forged loss' }), () => owner],
    ['raiseProblem', () => ({ targetKind: 'parcel', targetId: B_PARCEL, text: 'Forged stop' }), () => owner],
    ['raiseProblem', () => ({ targetKind: 'job', targetId: B_POOL_JOB, text: 'Forged stop' }), () => owner],
    ['raiseProblem', () => ({ targetKind: 'job', targetId: B_JOB, text: 'Forged stop' }), () => karigar],
    ['raiseProblem', () => ({ targetKind: 'piece', targetId: 'TAG-0901', text: 'Forged stop' }), () => owner],
    ['clearProblem', () => ({ problemId: B_PROBLEM }), () => owner],
    ['listOpenProblems', () => ({}), () => owner],
    ['listOpenProblems', () => ({}), () => karigar],
    ['readProblemsOn', () => ({ targetKind: 'parcel', targetId: B_PARCEL }), () => owner],
    ['readProblemsOn', () => ({ targetKind: 'job', targetId: B_POOL_JOB }), () => owner],
    ['readProblemsOn', () => ({ targetKind: 'job', targetId: B_JOB }), () => karigar],
    ['listConsentHistory', () => ({ customerId: B_CUSTOMER }), () => owner],
    ['listDeletionRequests', () => ({}), () => owner],
    ['listDeletionRequests', () => ({ customerId: B_CUSTOMER }), () => owner],
    ['readAccessReview', () => ({}), () => owner],
    ['createDeletionRequest', () => ({ customerId: B_CUSTOMER, receivedVia: 'counter' }), () => owner],
    ['decideDeletionRequest', () => ({ requestId: B_DELETION, version: 1, decision: 'approve', reason: 'Forged' }), () => owner],
    ['recordAccessReview', () => ({ reviewedUserIds: [bUserId] }), () => owner],
  ];
  it.each(CALLS)('%s shows nothing of shop B, with and without a forged shopId', async (op, input, session) => {
    for (const forged of [undefined, 'shopId', 'shop_id']) {
      const body = forged ? { ...input(), [forged]: shopB.shopId } : input();
      const res = await h.call(op, body, { session: session() });
      expect([200, 400, 404], `${op} ${forged ?? 'plain'}: ${JSON.stringify(res.body)}`).toContain(res.status);
      // A not_found sentence repeats the id the caller asked for; that is the caller's own input.
      const asked = stringsIn(input());
      const shown = asked.reduce((t, v) => t.split(v).join(''), JSON.stringify(res.body));
      for (const marker of markers) expect(shown.includes(marker), `${op} ${forged ?? 'plain'} shows ${marker}`).toBe(false);
    }
  });
  it('answers a plain call for shop B records with not_found', async () => {
    expect((await h.call('readAuditEntry', { id: bAuditId }, { session: owner })).status).toBe(404);
    expect((await h.call('readFileLinks', { files: [{ fileId: B_FILE, size: 'display' }] }, { session: owner })).status).toBe(
      404,
    );
    expect((await h.call('readMyJob', { jobId: B_JOB }, { session: karigar })).status).toBe(404);
    expect((await h.call('readLead', { leadId: B_LEAD }, { session: owner })).status).toBe(404);
    expect((await h.call('markLeadNotAnOrder', { leadId: B_LEAD }, { session: owner })).status).toBe(404);
    expect((await h.call('readWhatsAppMessageStatus', { id: B_WA_MESSAGE }, { session: owner })).status).toBe(404);
    for (const op of ['readBroadcastDraft', 'readBroadcastPreview', 'readBroadcastStatus', 'cancelScheduledBroadcast']) {
      expect((await h.call(op, { broadcastId: B_BROADCAST }, { session: owner })).status, op).toBe(404);
    }
    expect((await h.call('updateBroadcastDraft', { broadcastId: B_BROADCAST, version: 1, audience: 'Regular' }, { session: owner })).status).toBe(404);
    expect((await h.call('sendBroadcast', { broadcastId: B_BROADCAST, version: 1 }, { session: owner })).status).toBe(404);
    expect((await h.call('readShowcaseDraft', { showcaseId: B_SHOWCASE }, { session: owner })).status).toBe(404);
    expect((await h.call('updateShowcaseDraft', { showcaseId: B_SHOWCASE, version: 1, pieceIds: [] }, { session: owner })).status).toBe(404);
    expect((await h.call('createShowcaseLink', { showcaseId: B_SHOWCASE, version: 1 }, { session: owner })).status).toBe(404);
    expect((await h.call('revokeShowcaseLink', { showcaseId: B_SHOWCASE }, { session: owner })).status).toBe(404);
    expect((await h.call('scheduleBroadcast', { broadcastId: B_BROADCAST, version: 1, sendAt: '2030-01-01T10:00' }, { session: owner })).status).toBe(404);
    expect((await h.call('listConsentHistory', { customerId: B_CUSTOMER }, { session: owner })).status).toBe(404);
    expect((await h.call('readCustomerTerms', { customerId: B_CUSTOMER }, { session: owner })).status).toBe(404);
    expect((await h.call('readEstimate', { estimateId: B_ESTIMATE }, { session: owner })).status).toBe(404);
    expect((await h.call('approveEstimate', { estimateId: B_ESTIMATE }, { session: owner })).status).toBe(404);
    expect((await h.call('setCustomerTerms', { customerId: B_CUSTOMER, addOns: [], stoneRates: [] }, { session: owner })).status).toBe(404);
    expect(
      (await h.call('decideDeletionRequest', { requestId: B_DELETION, version: 1, decision: 'refuse', reason: 'x' }, { session: owner }))
        .status,
    ).toBe(404);
  });
  it('the EP-39 lists show no shop B row: no deletion request, an access review of shop A users only', async () => {
    expect((await h.call('listDeletionRequests', {}, { session: owner })).body.items).toEqual([]);
    const review = await h.call('readAccessReview', {}, { session: owner });
    expect(review.status).toBe(200);
    const names = (review.body.users as Array<{ name: string }>).map((u) => u.name);
    expect(names).not.toContain(B_USER);
    expect(review.body.lastDoneAt).toBeNull();
  });
  it('lists only shop A rows: the owner and karigar users, TAG-8841 with no attachment, no job runs', async () => {
    const users = await h.call('listUsers', {}, { session: owner });
    const names = (users.body.items as Array<{ name: string }>).map((u) => u.name);
    expect(names).not.toContain(B_USER);
    expect(names).toEqual(expect.arrayContaining(['Sanjay Seth', 'Lakshmi Devi']));
    expect((await h.call('listAttachments', { ownerType: 'piece', ownerId: 'TAG-8841' }, { session: owner })).body.items).toEqual(
      [],
    );
    expect((await h.call('listJobRuns', {}, { session: owner })).body.items).toEqual([]);
    const mine = await h.call('listMyJobs', {}, { session: karigar });
    expect((mine.body.items as Array<{ code: string }>).map((j) => j.code)).toEqual(['MO-2026-0A01']);
  });
  it('leaves shop B rows unchanged after every call above', async () => {
    const before = await snapshotB();
    for (const [op, input, session] of CALLS) {
      await h.call(op, { ...input(), shopId: shopB.shopId }, { session: session() });
      await h.call(op, input(), { session: session() });
    }
    expect(await snapshotB()).toEqual(before);
  });
});
