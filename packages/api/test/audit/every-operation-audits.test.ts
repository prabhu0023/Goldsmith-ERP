/**
 * The CI guard (EP-06-S2 AC4, S7 AC6): every state-changing operation in OPERATION_AUDIT_KINDS
 * and AUTH_OPERATION_AUDIT_KINDS has a case here that runs it through the production app and
 * checks it wrote at least one audit entry, all of declared kinds. A new state-changing operation
 * fails typecheck (AUDIT_CASES is typed over both maps) and "<op> has no audit case" below.
 * Every production job (and the file-retention job the api adds when storage is on, EP-09) is
 * audited or exempt with a reason.
 */
import { AUTH_OPERATION_AUDIT_KINDS, MIN, OPERATION_AUDIT_KINDS, type StateChangingOperation } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { fileRetentionJob } from '../../src/files/file-retention.js';
import { MemoryStorage } from '../../src/files/memory-storage.js';
import { editTokenExpiryJob } from '../../src/jobs/handlers/edit-token-expiry.js';
import { approvalOverdueJob } from '../../src/jobs/handlers/approval-overdue.js';
import { approvalReturnReminderJob } from '../../src/approvals/return-reminder-job.js';
import { karigarOverdueJob } from '../../src/jobs/handlers/karigar-overdue.js';
import { leadSlaBreachJob, leadSlaTimersJob } from '../../src/jobs/handlers/lead-sla.js';
import { wishesJob } from '../../src/jobs/handlers/wishes-9am.js';
import { scheduleJob } from '../../src/jobs/job-store.js';
import { productionJobs } from '../../src/jobs/production-jobs.js';
import { deletionRunJob } from '../../src/privacy/deletion-run.js';
import { rateCounterCleanupJob } from '../../src/security/rate-counter-cleanup.js';
import { accessReviewReminderJob } from '../../src/users/access-review-reminder.js';
import { addCustomer } from '../customers/customer-test-helpers.js';
import { addScale } from '../scales/scale-test-helpers.js';
import { addKarigar, addPiece, addStoredFile, describeDb, newShop, testPool } from '../db/db-test-helpers.js';
import {
  addKarigarJob,
  addLead,
  addPieceEdit,
  makeScheduler,
  manualClock,
  newJobsShop,
} from '../jobs/job-test-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addEntry, addPurity } from '../reference/reference-test-helpers.js';
import { newSession, newUser, newUserWithPassword } from '../support/api-harness.js';
import { activationToken, PASSWORD, startUsersHarness, type UsersHarness, userRow } from '../users/user-test-helpers.js';
import { FakeEditTokenSender } from '../edits/fake-edit-token-sender.js';
import { FakeWhatsAppProvider } from '../whatsapp/fake-provider.js';
import { addSenders } from '../whatsapp/whatsapp-test-helpers.js';

const editTokens = new FakeEditTokenSender();
type Kinds = Readonly<Record<string, readonly string[] | null>>;

interface Ctx extends UsersHarness {
  /** Extra shops whose entries the case's call writes (createFirstOwner). */
  shops: string[];
  /** The installation shop sign-in operations act on; the harness shop unless a case moves it. */
  installation: { shopId: string };
}

/** An open set of its own with `tags` (in-stock pieces) in it; returns its code. */
const auditSet = async (h: Ctx, tags: string[]): Promise<string> => {
  await h.pool.query(
    `insert into set_types (shop_id, code, name, sort_order) values ($1, 'SET-T-001', 'Bridal', 1) on conflict (shop_id, code) do nothing`,
    [h.shop.shopId],
  );
  const made = await h.call('createSet', { name: 'Audit set', setTypeId: 'SET-T-001' }, { session: h.session });
  const code = made.body.id as string;
  for (const tag of tags) {
    await addPiece(h.pool, h.shop, tag);
    await h.pool.query(`update pieces set status = 'in_stock' where shop_id = $1 and tag_no = $2`, [h.shop.shopId, tag]);
    expect((await h.call('addPieceToSet', { setId: code, tagNo: tag }, { session: h.session })).status).toBe(200);
  }
  return code;
};
type Answer = { status: number; body: Record<string, unknown> };
/** Prepare what the call needs, then return the call itself (only the call is measured). */
type AuditCase = (h: Ctx) => Promise<() => Promise<Answer>>;

let phoneSeq = 0;
/** A distinct mobile number per call. */
const phone = () => `+91 97${String(31_000_000 + ++phoneSeq).padStart(8, '0')}`;

const userWith = async (h: Ctx, options: Parameters<typeof newUser>[2]) => {
  const id = await newUser(h.pool, h.shop, options);
  return { id, version: (await userRow(h, id)).version };
};

/** A stored file the owner uploaded (so the owner may read it before it is attached). */
const ownersFile = async (h: Ctx, code: string) => {
  const id = await addStoredFile(h.pool, h.shop, code);
  await h.pool.query('update stored_files set uploaded_by = $2 where id = $1', [id, h.ownerId]);
};

/** The send body of an order copy to karigar `karigarCode` (EP-19). */
const jobSend = (karigarCode: string) => ({
  title: 'Audit haram',
  brief: 'Audit brief',
  qty: 1,
  purityId: 'PUR-901',
  targetGrossG: '10.0000',
  targetNetG: '9.0000',
  toleranceG: '0.1000',
  karigarId: karigarCode,
  dueDate: '2026-11-28',
  goldIssuedG: '10.0700',
});
/**
 * A shop of its own for one job case (its pool, purity and karigar), with a staff session; the
 * pool's own entries stay out of the measured shops, the job entries are in.
 */
const jobShop = async (h: Ctx, karigarCode: string): Promise<string> => {
  const shop = await newShop(h.pool, `Job audit shop ${karigarCode}`);
  h.shops.push(shop.shopId);
  await addKarigar(h.pool, shop, karigarCode);
  await addPurity(h.pool, shop, { code: 'PUR-901', label: '22K', fineness: 916 });
  await addLedgerEntry(h.pool, shop, { kind: 'opening', deltaUnits: 1_000_000 });
  return newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true }));
};
const sentJob = async (h: Ctx, session: string, karigarCode: string): Promise<string> => {
  const res = await h.call('createOrderCopyAndJob', jobSend(karigarCode), { session });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.id as string;
};
/**
 * A shop of its own for one parcel case (EP-21): a karigar, the Bench balance, one category and
 * the handed-over BATCH-2026-044 at version 1, with a staff session.
 */
const parcelShop = async (h: Ctx, name: string): Promise<string> => {
  const shop = await newShop(h.pool, name);
  h.shops.push(shop.shopId);
  const karigarId = await addKarigar(h.pool, shop, 'KG-02');
  await insertScoped(h.pool, shop, 'scales', { code: 'SC-BENCH', name: 'Bench balance', readability_units: 1, capacity_units: 6_000_000, status: 'active' });
  await addEntry(h.pool, shop, 'categories', { code: 'CAT-001', name: 'Temple Haram' });
  await insertScoped(h.pool, shop, 'parcels', { code: 'BATCH-2026-044', karigar_id: karigarId, arrived_at: new Date() });
  return newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true }));
};
const arrival = {
  parcelId: 'BATCH-2026-044',
  version: 1,
  weighings: [{ scaleId: 'SC-BENCH', grossG: '485.5000', stoneG: '38.2000' }],
  manifest: [{ kindId: 'CAT-001', count: 12 }],
};
/** A parcel shop with BATCH-2026-044 weighed in, and one tag saved on it when `tagged`. */
const taggingShop = async (h: Ctx, name: string, tagged: boolean): Promise<string> => {
  const session = await parcelShop(h, name);
  expect((await h.call('recordParcelArrival', arrival, { session })).status).toBe(200);
  if (tagged) expect((await h.call('saveTag', tag, { session })).status).toBe(200);
  return session;
};
const tag = {
  parcelId: 'BATCH-2026-044',
  tagNo: 'TAG-9108',
  kindId: 'CAT-001',
  name: 'Audit haram',
  grossG: '84.5000',
  stoneG: '6.1000',
  scaleId: 'SC-BENCH',
};
/**
 * A shop of its own for one match-gate case (EP-23): BATCH-2026-044 weighed at 84.5000 g with
 * 6.1000 g stones and one item on its list, and that one tag saved at `grossG` (84.5000 matches;
 * anything else stops the parcel). Returns staff and owner sessions and the parcel's version.
 */
const gateShop = async (h: Ctx, name: string, grossG: string) => {
  const shop = await newShop(h.pool, name);
  h.shops.push(shop.shopId);
  const karigarId = await addKarigar(h.pool, shop, 'KG-02');
  await insertScoped(h.pool, shop, 'scales', { code: 'SC-BENCH', name: 'Bench balance', readability_units: 1, capacity_units: 6_000_000, status: 'active' });
  await addEntry(h.pool, shop, 'categories', { code: 'CAT-001', name: 'Temple Haram' });
  await insertScoped(h.pool, shop, 'parcels', { code: 'BATCH-2026-044', karigar_id: karigarId, arrived_at: new Date() });
  const staff = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true }));
  const owner = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Sanjay Seth', role: 'owner' }));
  const one = { ...arrival, weighings: [{ scaleId: 'SC-BENCH', grossG: '84.5000', stoneG: '6.1000' }], manifest: [{ kindId: 'CAT-001', count: 1 }] };
  expect((await h.call('recordParcelArrival', one, { session: staff })).status).toBe(200);
  expect((await h.call('saveTag', { ...tag, grossG }, { session: staff })).status).toBe(200);
  const version = async () =>
    (await h.pool.query<{ version: number }>('select version from parcels where shop_id = $1 and code = $2', [shop.shopId, 'BATCH-2026-044'])).rows[0]
      .version;
  return { staff, owner, version };
};
/** A broadcast draft to one opted-in customer with an approved template, for the send and schedule cases (EP-34). */
const broadcastDraftCase = async (h: Ctx, label: string) => {
  const group = `Wholesale`;
  const { id } = await addCustomer(h, { name: `Audit ${label}`, phone: phone(), optedIn: true, group });
  await h.pool.query(
    `insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_in', 'counter', '2026-01-01T00:00:00Z')`,
    [h.shop.shopId, id],
  );
  await h.pool.query(
    `insert into whatsapp_templates (shop_id, name, purpose, language, body, status, created_at, updated_at)
     values ($1, 'broadcast_new', 'broadcast', 'en', 'Namaste {{1}}', 'approved', now(), now()) on conflict do nothing`,
    [h.shop.shopId],
  );
  const res = await h.call('createBroadcastDraft', { audience: group, templateId: 'new' }, { session: h.session });
  return { code: res.body.id as string };
};
const AUDIT_CASES: Record<StateChangingOperation, AuditCase> = {
  async markLeadLost(h) {
    await addLead(h.pool, h.shop, { code: 'LD-2026-601', state: 'opened', arrivedAt: '2026-11-21T09:00:00Z' });
    return () => h.call('markLeadLost', { leadId: 'LD-2026-601', reason: 'Went elsewhere.' }, { session: h.session });
  },
  async createLead(h) {
    return () =>
      h.call('createLead', { customerName: 'Mrs Nair', items: [{ name: 'Polki Choker', qty: 1 }] }, { session: h.session });
  },
  async startWorkingLead(h) {
    await addLead(h.pool, h.shop, { code: 'LD-2026-611', state: 'opened', arrivedAt: '2026-11-21T09:00:00Z' });
    return () => h.call('startWorkingLead', { leadId: 'LD-2026-611' }, { session: h.session });
  },
  async confirmLead(h) {
    await addLead(h.pool, h.shop, { code: 'LD-2026-621', state: 'needs_glance', arrivedAt: '2026-11-21T09:00:00Z' });
    const body = { leadId: 'LD-2026-621', version: 1, customerName: 'Test customer', neededBy: null, items: [{ name: 'Temple Haram', qty: 1 }] };
    return () => h.call('confirmLead', body, { session: h.session });
  },
  async markLeadNotAnOrder(h) {
    await addLead(h.pool, h.shop, { code: 'LD-2026-631', state: 'needs_glance', arrivedAt: '2026-11-21T09:00:00Z' });
    return () => h.call('markLeadNotAnOrder', { leadId: 'LD-2026-631' }, { session: h.session });
  },
  async linkLeadLineToStock(h) {
    const leadId = await addLead(h.pool, h.shop, { code: 'LD-2026-641', state: 'opened', arrivedAt: '2026-11-21T09:00:00Z' });
    await insertScoped(h.pool, h.shop, 'lead_items', { lead_id: leadId, position: 0, name: 'Kundan Choker', qty: 1 });
    await addPiece(h.pool, h.shop, 'TAG-8841');
    return () => h.call('linkLeadLineToStock', { leadId: 'LD-2026-641', lineNo: 0, tagNo: 'TAG-8841' }, { session: h.session });
  },
  async unlinkLeadLine(h) {
    const leadId = await addLead(h.pool, h.shop, { code: 'LD-2026-651', state: 'converted', arrivedAt: '2026-11-21T09:00:00Z' });
    const pieceId = await addPiece(h.pool, h.shop, 'TAG-8842');
    const line = await insertScoped<{ id: string }>(h.pool, h.shop, 'lead_items', {
      lead_id: leadId,
      position: 0,
      name: 'Kundan Choker',
      qty: 1,
      route_kind: 'stock',
      route_piece_id: pieceId,
      routed_at: new Date('2026-11-21T10:00:00Z'),
    });
    await insertScoped(h.pool, h.shop, 'lead_item_pieces', { lead_item_id: line.id, piece_id: pieceId, position: 0 });
    return () => h.call('unlinkLeadLine', { leadId: 'LD-2026-651', lineNo: 0 }, { session: h.session });
  },
  async retryJobRun(h) {
    await h.pool.query(
      `insert into job_runs (shop_id, code, job_name, scheduled_at, started_at, finished_at, attempts, result, error_text)
       values ($1, 'RUN-2026-00601', 'lead-sla-timers', $2, $2, $2, 3, 'failed', 'Boom')`,
      [h.shop.shopId, new Date('2026-11-21T09:00:00Z')],
    );
    return () => h.asOwner('retryJobRun', { runId: 'RUN-2026-00601' });
  },
  async createUser(h) {
    return () => h.asOwner('createUser', { name: 'Kavya Nair', phone: phone(), email: 'kavya@example.com', role: 'staff' });
  },
  async resendActivation(h) {
    const { id } = await userWith(h, { name: 'Arjun Rao', status: 'pending_activation' });
    return () => h.asOwner('resendActivation', { userId: id });
  },
  async updateUserProfile(h) {
    const { id, version } = await userWith(h, { name: 'Ravi Kumar' });
    return () =>
      h.asOwner('updateUserProfile', { userId: id, version, name: 'Ravi K', phone: phone(), email: 'ravi.k@example.com' });
  },
  async updateUserRole(h) {
    const { id, version } = await userWith(h, { name: 'Suresh Pillai' });
    await addKarigar(h.pool, h.shop, 'KG-61');
    return () => h.asOwner('updateUserRole', { userId: id, version, role: 'karigar', karigarId: 'KG-61' });
  },
  async setUserQc(h) {
    const { id, version } = await userWith(h, { name: 'Kiran Joshi' });
    return () => h.asOwner('setUserQc', { userId: id, version, canQc: true });
  },
  async setUserTeams(h) {
    const { id, version } = await userWith(h, { name: 'Mala Nair' });
    return () => h.asOwner('setUserTeams', { userId: id, version, teams: ['sales', 'finance'] });
  },
  async deactivateUser(h) {
    const { id, version } = await userWith(h, { name: 'Deepa Menon' });
    return () => h.asOwner('deactivateUser', { userId: id, version, reason: 'Left the shop' });
  },
  async recordAccessReview(h) {
    const { id } = await userWith(h, { name: 'Lakshmi Rao' });
    return () => h.asOwner('recordAccessReview', { reviewedUserIds: [h.ownerId, id] });
  },
  async reactivateUser(h) {
    const { id, version } = await userWith(h, { name: 'Anil Shah', status: 'deactivated' });
    return () => h.asOwner('reactivateUser', { userId: id, version });
  },
  async unlockUser(h) {
    const { id } = await userWith(h, { name: 'Neha Gupta' });
    return () => h.asOwner('unlockUser', { userId: id });
  },
  async linkKarigar(h) {
    const { id, version } = await userWith(h, { name: 'Gopal Das', role: 'karigar' });
    await addKarigar(h.pool, h.shop, 'KG-62');
    return () => h.asOwner('linkKarigar', { userId: id, version, karigarId: 'KG-62' });
  },
  async stockOut(h) {
    await addPiece(h.pool, h.shop, 'TAG-9201');
    return () =>
      h.call('stockOut', { tagNos: ['TAG-9201'], reference: 'REF-1', invoiceNo: 'INV-2026-0901' }, { session: h.session });
  },
  async createSet(h) {
    await h.pool.query(
      `insert into set_types (shop_id, code, name, sort_order) values ($1, 'SET-T-001', 'Bridal', 1) on conflict (shop_id, code) do nothing`,
      [h.shop.shopId],
    );
    return () => h.call('createSet', { name: 'Audit set', setTypeId: 'SET-T-001' }, { session: h.session });
  },
  async addPieceToSet(h) {
    const set = await auditSet(h, []);
    await addPiece(h.pool, h.shop, 'TAG-ST-A9211');
    await h.pool.query(`update pieces set status = 'in_stock' where shop_id = $1 and tag_no = 'TAG-ST-A9211'`, [h.shop.shopId]);
    return () => h.call('addPieceToSet', { setId: set, tagNo: 'TAG-ST-A9211' }, { session: h.session });
  },
  async removePieceFromSet(h) {
    const set = await auditSet(h, ['TAG-ST-A9212']);
    return () => h.call('removePieceFromSet', { setId: set, tagNo: 'TAG-ST-A9212' }, { session: h.session });
  },
  async swapSetPiece(h) {
    const set = await auditSet(h, ['TAG-ST-A9213']);
    await addPiece(h.pool, h.shop, 'TAG-ST-A9214');
    await h.pool.query(`update pieces set status = 'in_stock' where shop_id = $1 and tag_no = 'TAG-ST-A9214'`, [h.shop.shopId]);
    return () => h.call('swapSetPiece', { setId: set, removeTagNo: 'TAG-ST-A9213', addTagNo: 'TAG-ST-A9214' }, { session: h.session });
  },
  async sellSet(h) {
    const set = await auditSet(h, ['TAG-ST-A9215', 'TAG-ST-A9216']);
    return () => h.call('sellSet', { setId: set, reference: 'REF-1', invoiceNo: 'INV-2026-0902' }, { session: h.session });
  },
  async requestScrap(h) {
    await addPiece(h.pool, h.shop, 'TAG-9202');
    return () => h.call('requestScrap', { tagNo: 'TAG-9202', reason: '108 days unsold.' }, { session: h.session });
  },
  async ownerScrap(h) {
    await addPiece(h.pool, h.shop, 'TAG-9203');
    const request = await h.call('requestScrap', { tagNo: 'TAG-9203', reason: '108 days unsold.' }, { session: h.session });
    return () => h.asOwner('ownerScrap', { requestId: request.body.id as string });
  },
  async ownerDeclineScrap(h) {
    await addPiece(h.pool, h.shop, 'TAG-9204');
    const request = await h.call('requestScrap', { tagNo: 'TAG-9204', reason: '108 days unsold.' }, { session: h.session });
    return () => h.asOwner('ownerDeclineScrap', { requestId: request.body.id as string });
  },
  async createApproval(h) {
    await addPiece(h.pool, h.shop, 'TAG-9210');
    const { code } = await addCustomer(h, { name: 'Meera Iyer', phone: phone() });
    return () => h.call('createApproval', { customerId: code, dueDate: '2026-12-20', tagNos: ['TAG-9210'] }, { session: h.session });
  },
  async returnApprovalPiece(h) {
    await addPiece(h.pool, h.shop, 'TAG-9211');
    await addScale(h, 'SC-AUD1', 'Audit balance', 1, 6_000_000);
    const { code } = await addCustomer(h, { name: 'Meera Iyer', phone: phone() });
    const memo = await h.call('createApproval', { customerId: code, dueDate: '2026-12-20', tagNos: ['TAG-9211'] }, { session: h.session });
    const gross = (await h.pool.query<{ gross_units: string }>('select gross_units::text from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-9211'])).rows[0].gross_units;
    const grossG = `${Math.trunc(Number(gross) / 10000)}.${String(Number(gross) % 10000).padStart(4, '0')}`;
    return () => h.call('returnApprovalPiece', { approvalId: memo.body.id as string, tagNo: 'TAG-9211', grossG, scaleId: 'SC-AUD1' }, { session: h.session });
  },
  async ownerDecideApprovalReturn(h) {
    await addPiece(h.pool, h.shop, 'TAG-9212');
    await addScale(h, 'SC-AUD2', 'Audit balance two', 1, 6_000_000);
    const { code } = await addCustomer(h, { name: 'Meera Iyer', phone: phone() });
    const memo = await h.call('createApproval', { customerId: code, dueDate: '2026-12-20', tagNos: ['TAG-9212'] }, { session: h.session });
    await h.call('returnApprovalPiece', { approvalId: memo.body.id as string, tagNo: 'TAG-9212', grossG: '1.0000', scaleId: 'SC-AUD2' }, { session: h.session });
    return () => h.asOwner('ownerDecideApprovalReturn', { approvalId: memo.body.id as string, tagNo: 'TAG-9212', decision: 'accept', note: 'Checked on the scale' });
  },
  async createEstimate(h) {
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-802', name: 'Nakas' });
    await addPurity(h.pool, h.shop, { code: 'PUR-801', label: '22K', fineness: 916 });
    const { code } = await addCustomer(h, { name: 'Lakshmi Traders', phone: '+919800000791' });
    const id = await addPiece(h.pool, h.shop, 'TAG-9220');
    await h.pool.query(`update pieces set purity_id = (select id from purities where shop_id = $1 and code = 'PUR-801') where id = $2`, [h.shop.shopId, id]);
    return () => h.call('createEstimate', { customerId: code, tagNos: ['TAG-9220'] }, { session: h.session });
  },
  async approveEstimate(h) {
    await addPurity(h.pool, h.shop, { code: 'PUR-802', label: '18K', fineness: 750 });
    const { code } = await addCustomer(h, { name: 'Lakshmi Traders', phone: '+919800000792' });
    const id = await addPiece(h.pool, h.shop, 'TAG-9221');
    await h.pool.query(`update pieces set purity_id = (select id from purities where shop_id = $1 and code = 'PUR-802') where id = $2`, [h.shop.shopId, id]);
    const made = await h.call('createEstimate', { customerId: code, tagNos: ['TAG-9221'] }, { session: h.session });
    return () => h.asOwner('approveEstimate', { estimateId: made.body.id as string });
  },
  async createCustomer(h) {
    return () => h.call('createCustomer', { name: 'Meera Iyer', phone: phone(), group: 'VIP Bridal' }, { session: h.session });
  },
  async updateCustomer(h) {
    const { code } = await addCustomer(h, { name: 'Priya Malhotra', phone: '+919800000701', city: 'Chennai' });
    return () =>
      h.call(
        'updateCustomer',
        { customerId: code, version: 1, name: 'Priya Malhotra', phone: '98000 00701', city: 'Pune', group: 'Regular' },
        { session: h.session },
      );
  },
  async setCustomerTerms(h) {
    const { code } = await addCustomer(h, { name: 'Lakshmi Traders', phone: '+919800000790' });
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-801', name: 'Deep Nakas' });
    return () =>
      h.asOwner('setCustomerTerms', { customerId: code, addOns: [{ categoryId: 'CAT-801', addOn: '7.4' }], stoneRates: [] });
  },
  async recordConsent(h) {
    const { code } = await addCustomer(h, { name: 'Ravi Shankar', phone: '+919800000702' });
    return () => h.call('recordConsent', { customerId: code, kind: 'opt_in', source: 'counter' }, { session: h.session });
  },
  async eraseCustomer(h) {
    const { code } = await addCustomer(h, { name: 'Anita Rao', phone: '+919800000703' });
    return () =>
      h.asOwner('eraseCustomer', { customerId: code, version: 1, deletionRequestRef: 'DPDP-2026-0801', reason: 'Asked in writing' });
  },
  async sendWishes(h) {
    // The harness day is 21 November 2026 in the shop.
    const { id, code } = await addCustomer(h, { name: 'Priya Malhotra', phone: '+919800000706', dob: '1992-11-21', optedIn: true });
    await h.pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_in', 'counter', '2026-01-01T00:00:00Z')`,
      [h.shop.shopId, id],
    );
    await h.pool.query(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, status, created_at, updated_at)
       values ($1, 'wish_birthday', 'wish', 'en', 'Happy birthday {{1}}!', 'approved', now(), now())`,
      [h.shop.shopId],
    );
    return () => h.call('sendWishes', { items: [{ customerId: code, occasion: 'birthday' }] }, { session: h.session });
  },
  async sendBroadcast(h) {
    const { code } = await broadcastDraftCase(h, 'send');
    return () => h.call('sendBroadcast', { broadcastId: code, version: 1 }, { session: h.session, idempotencyKey: 'audit-send-broadcast' });
  },
  async scheduleBroadcast(h) {
    const { code } = await broadcastDraftCase(h, 'schedule');
    return () => h.call('scheduleBroadcast', { broadcastId: code, version: 1, sendAt: '2026-12-01T18:00' }, { session: h.session });
  },
  async cancelScheduledBroadcast(h) {
    const { code } = await broadcastDraftCase(h, 'cancel');
    expect((await h.call('scheduleBroadcast', { broadcastId: code, version: 1, sendAt: '2026-12-01T18:00' }, { session: h.session })).status).toBe(200);
    return () => h.call('cancelScheduledBroadcast', { broadcastId: code }, { session: h.session });
  },
  async sendShowcase(h) {
    const { id, code } = await addCustomer(h, { name: 'Audit showcase', phone: phone(), optedIn: true, group: 'Wholesale' });
    await h.pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_in', 'counter', '2026-01-01T00:00:00Z')`,
      [h.shop.shopId, id],
    );
    await h.pool.query(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, secret_variables, status, created_at, updated_at)
       values ($1, 'broadcast_showcase_pieces', 'broadcast', 'en', 'Namaste {{1}}\nSee the pieces: {{2}}', '{2}', 'approved', now(), now())
       on conflict do nothing`,
      [h.shop.shopId],
    );
    // The audit shop outlives a run, so the tag is new each time.
    const tag = `TAG-92${String(Date.now()).slice(-7)}`;
    await addPiece(h.pool, h.shop, tag);
    const draft = await h.call('createShowcaseDraft', { pieceIds: [tag] }, { session: h.session });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    return () =>
      h.call(
        'sendShowcase',
        { showcaseId: draft.body.id, version: 1, to: { kind: 'one', customerId: code } },
        { session: h.session, idempotencyKey: 'audit-send-showcase' },
      );
  },
  async createShowcaseLink(h) {
    // The audit shop outlives a run, so the tag is new each time.
    const tag = `TAG-93${String(Date.now()).slice(-7)}`;
    await addPiece(h.pool, h.shop, tag);
    const draft = await h.call('createShowcaseDraft', { pieceIds: [tag] }, { session: h.session });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    return () => h.call('createShowcaseLink', { showcaseId: draft.body.id, version: 1 }, { session: h.session });
  },
  async revokeShowcaseLink(h) {
    const tag = `TAG-94${String(Date.now()).slice(-7)}`;
    await addPiece(h.pool, h.shop, tag);
    const draft = await h.call('createShowcaseDraft', { pieceIds: [tag] }, { session: h.session });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    expect((await h.call('createShowcaseLink', { showcaseId: draft.body.id, version: 1 }, { session: h.session })).status).toBe(200);
    return () => h.call('revokeShowcaseLink', { showcaseId: draft.body.id }, { session: h.session });
  },
  async updateWishSenders(h) {
    await addSenders(h.pool, h.shop);
    const setup = await h.asOwner('readWishSetup', {});
    expect(setup.status, JSON.stringify(setup.body)).toBe(200);
    const version = (setup.body.senders as { version: number }).version;
    return () =>
      h.asOwner('updateWishSenders', {
        version,
        slots: [{ slot: 1, identity: 'JGD Main', displayName: 'Sanjay (Owner)', active: true }],
        defaultSlot: 1,
      });
  },
  async updateWishTemplate(h) {
    return () =>
      h.asOwner('updateWishTemplate', { occasion: 'anniversary', text: 'Happy anniversary {name}! From all of us at Jai Gulab Dev.' });
  },
  async createWhatsAppTemplate(h) {
    return () =>
      h.asOwner('createWhatsAppTemplate', { name: 'audit_alert', purpose: 'alert', language: 'en', body: 'Job {{1}} is late.' });
  },
  async createDeletionRequest(h) {
    const { code } = await addCustomer(h, { name: 'Kiran Desai', phone: '+919800000704' });
    return () => h.call('createDeletionRequest', { customerId: code, receivedVia: 'counter' }, { session: h.session });
  },
  async decideDeletionRequest(h) {
    const { code } = await addCustomer(h, { name: 'Sunita Bose', phone: '+919800000705' });
    const recorded = await h.call('createDeletionRequest', { customerId: code, receivedVia: 'counter' }, { session: h.session });
    expect(recorded.status, JSON.stringify(recorded.body)).toBe(200);
    return () =>
      h.asOwner('decideDeletionRequest', { requestId: recorded.body.id, version: 1, decision: 'refuse', reason: 'Order still open' });
  },
  async onboardKarigar(h) {
    await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-601', name: 'Temple' });
    return () =>
      h.asOwner('onboardKarigar', {
        name: 'Ravi Achari',
        phone: phone(),
        email: 'ravi.achari@example.com',
        specialties: ['Temple'],
        wastageBp: 90,
      });
  },
  async updateKarigarDetails(h) {
    await addEntry(h.pool, h.shop, 'specialties', { code: 'SPC-602', name: 'Meenakari' });
    await addKarigar(h.pool, h.shop, 'KG-71');
    return () =>
      h.asOwner('updateKarigarDetails', {
        karigarId: 'KG-71',
        version: 1,
        name: 'Kavita Rao',
        phone: phone(),
        email: 'kg-63@example.test',
        specialties: ['Meenakari'],
      });
  },
  async updateKarigarWastage(h) {
    await addKarigar(h.pool, h.shop, 'KG-72');
    return () => h.asOwner('updateKarigarWastage', { karigarId: 'KG-72', version: 1, wastageBp: 100, reason: 'Harder pieces' });
  },
  async updateKarigarStatus(h) {
    await addKarigar(h.pool, h.shop, 'KG-73');
    return () => h.asOwner('updateKarigarStatus', { karigarId: 'KG-73', version: 1, status: 'deactivated' });
  },
  async linkKarigarAccount(h) {
    await addKarigar(h.pool, h.shop, 'KG-74');
    await h.pool.query("update karigars set phone = '+919740074074' where shop_id = $1 and code = 'KG-74'", [h.shop.shopId]);
    return () => h.asOwner('linkKarigarAccount', { karigarId: 'KG-74' });
  },
  async setSetting(h) {
    const { rows } = await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [h.shop.shopId]);
    return () => h.asOwner('setSetting', { key: 'autoSendWishes', value: true, version: rows[0].version });
  },
  async createAttachment(h) {
    const jobId = await addKarigarJob(h.pool, h.shop, { code: 'MO-2026-601', dueDate: '2026-11-30T12:00:00+05:30' });
    await h.pool.query(
      `insert into order_copies (shop_id, code, job_id, karigar_id, target_gross_units, target_net_units,
                                 tolerance_units, gold_issued_units, allowance_bp)
       select shop_id, 'OC-2026-601', id, karigar_id, 100000, 90000, 1000, 95000, 70 from karigar_jobs where id = $1`,
      [jobId],
    );
    await ownersFile(h, 'FILE-2026-00601');
    return () =>
      h.asOwner('createAttachment', { fileId: 'FILE-2026-00601', ownerType: 'order_copy', ownerId: 'OC-2026-601', role: 'reference' });
  },
  async deleteAttachment(h) {
    await addPiece(h.pool, h.shop, 'TAG-9602');
    await ownersFile(h, 'FILE-2026-00602');
    const attached = await h.asOwner('createAttachment', {
      fileId: 'FILE-2026-00602',
      ownerType: 'piece',
      ownerId: 'TAG-9602',
      role: 'photo',
    });
    expect(attached.status, JSON.stringify(attached.body)).toBe(200);
    return () => h.asOwner('deleteAttachment', { attachmentId: attached.body.id });
  },
  async createOpeningEntry(h) {
    // The opening balance is allowed only on an empty ledger, so it runs in a shop of its own.
    const shop = await newShop(h.pool, 'Opening shop');
    h.shops.push(shop.shopId);
    const session = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Sanjay Seth', role: 'owner' }));
    return () => h.call('createOpeningEntry', { amountG: '812.5800' }, { session });
  },
  async createReturnEntry(h) {
    const karigarId = await addKarigar(h.pool, h.shop, 'KG-81');
    await h.pool.query(
      `insert into karigar_jobs (shop_id, code, karigar_id, status, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       values ($1, 'MO-2026-603', $2, 'on_bench', 100000, 90000, 500, 340000)`,
      [h.shop.shopId, karigarId],
    );
    return () => h.asOwner('createReturnEntry', { jobId: 'MO-2026-603', amountG: '2.5000' });
  },
  async createScale(h) {
    return () => h.asOwner('createScale', { name: 'Audit balance', readability: '0.001', capacity: '200' });
  },
  async updateScale(h) {
    await insertScoped(h.pool, h.shop, 'scales', { code: 'SC-AUD-1', name: 'Audit scale 1', readability_units: 10, capacity_units: 2_000_000 });
    return () => h.asOwner('updateScale', { scaleId: 'SC-AUD-1', version: 1, name: 'Audit scale one', readability: '0.001', capacity: '200' });
  },
  async updateScaleStatus(h) {
    await insertScoped(h.pool, h.shop, 'scales', { code: 'SC-AUD-2', name: 'Audit scale 2', readability_units: 10, capacity_units: 2_000_000 });
    return () => h.asOwner('updateScaleStatus', { scaleId: 'SC-AUD-2', version: 1, status: 'retired' });
  },
  async updateScaleAssignment(h) {
    await insertScoped(h.pool, h.shop, 'scales', { code: 'SC-AUD-3', name: 'Audit scale 3', readability_units: 10, capacity_units: 2_000_000 });
    return () => h.asOwner('updateScaleAssignment', { scaleId: 'SC-AUD-3', version: 1, counterKey: 'Counter 2' });
  },
  async createReferenceEntry(h) {
    return () => h.asOwner('createReferenceEntry', { list: 'categories', name: 'Audit Vanki 604' });
  },
  async updateReferenceEntry(h) {
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-605', name: 'Audit Kada 605' });
    return () => h.asOwner('updateReferenceEntry', { list: 'categories', entryId: 'CAT-605', version: 1, name: 'Audit Kada pair 605' });
  },
  async createSubType(h) {
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-606', name: 'Audit Nakas 606' });
    return () => h.asOwner('createSubType', { categoryId: 'CAT-606', name: 'Audit Light 606' });
  },
  async updateSubType(h) {
    const categoryId = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-607', name: 'Audit Nakas 607' });
    await h.pool.query(
      `insert into category_sub_types (shop_id, category_id, code, name, sort_order) values ($1, $2, 'SUB-607', 'Audit Light 607', 1)`,
      [h.shop.shopId, categoryId],
    );
    return () => h.asOwner('updateSubType', { subTypeId: 'SUB-607', version: 1, name: 'Audit Exclusive 607' });
  },
  async createDesign(h) {
    await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-601', name: 'Audit Haram 601' });
    await addEntry(h.pool, h.shop, 'styles', { code: 'STY-601', name: 'Audit Style 601' });
    return () => h.call('createDesign', { name: 'Peacock Ruby Pendant', categoryId: 'CAT-601', styleId: 'STY-601' }, { session: h.session });
  },
  async updateDesign(h) {
    const categoryId = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-602', name: 'Audit Haram 602' });
    const styleId = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-602', name: 'Audit Style 602' });
    await h.pool.query(`insert into designs (shop_id, code, name, category_id, style_id) values ($1, 'DS-602', 'Kasu Mala', $2, $3)`, [
      h.shop.shopId,
      categoryId,
      styleId,
    ]);
    return () => h.asOwner('updateDesign', { designId: 'DS-602', version: 1, name: 'Kasu Mala long' });
  },
  async setPieceDesign(h) {
    const categoryId = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-603', name: 'Audit Haram 603' });
    const styleId = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-603', name: 'Audit Style 603' });
    await h.pool.query(`insert into designs (shop_id, code, name, category_id, style_id) values ($1, 'DS-603', 'Jhumka', $2, $3)`, [
      h.shop.shopId,
      categoryId,
      styleId,
    ]);
    await addPiece(h.pool, h.shop, 'TAG-6031');
    return () => h.call('setPieceDesign', { tagNo: 'TAG-6031', designId: 'DS-603', version: 1 }, { session: h.session });
  },
  // Edit proposals (EP-25-S14).
  async proposeEdit(h) {
    await addPiece(h.pool, h.shop, 'TAG-6041');
    return () =>
      h.call('proposeEdit', { tagNo: 'TAG-6041', field: 'name', to: 'Audit choker', reason: 'Typo on the tag.' }, { session: h.session });
  },
  async refuseEdit(h) {
    await addPiece(h.pool, h.shop, 'TAG-6042');
    const res = await h.call(
      'proposeEdit',
      { tagNo: 'TAG-6042', field: 'grossG', to: '48.6100', reason: 'Re-weighed this morning.' },
      { session: h.session },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return () => h.asOwner('refuseEdit', { editId: res.body.id, reason: 'The tag weight is right.' });
  },
  async ownerAgreeEdit(h) {
    await addPiece(h.pool, h.shop, 'TAG-6043');
    const res = await h.call(
      'proposeEdit',
      { tagNo: 'TAG-6043', field: 'name', to: 'Agree choker', reason: 'Typo on the tag.' },
      { session: h.session },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return () => h.asOwner('ownerAgreeEdit', { editId: res.body.id });
  },
  async applyEdit(h) {
    await addPiece(h.pool, h.shop, 'TAG-6044');
    const res = await h.call(
      'proposeEdit',
      { tagNo: 'TAG-6044', field: 'name', to: 'Apply choker', reason: 'Typo on the tag.' },
      { session: h.session },
    );
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect((await h.asOwner('ownerAgreeEdit', { editId: res.body.id })).status).toBe(200);
    const token = editTokens.digitsFor(res.body.id as string);
    return () => h.asOwner('applyEdit', { editId: res.body.id, token });
  },
  async createOrderCopyAndJob(h) {
    const shop = await jobShop(h, 'KG-91');
    return () => h.call('createOrderCopyAndJob', jobSend('KG-91'), { session: shop });
  },
  async acceptJob(h) {
    const session = await jobShop(h, 'KG-92');
    const id = await sentJob(h, session, 'KG-92');
    return () => h.call('acceptJob', { jobId: id, version: 1, confirmedDate: '2026-11-26' }, { session });
  },
  async startJob(h) {
    const session = await jobShop(h, 'KG-93');
    const id = await sentJob(h, session, 'KG-93');
    expect((await h.call('acceptJob', { jobId: id, version: 1, confirmedDate: '2026-11-26' }, { session })).status).toBe(200);
    return () => h.call('startJob', { jobId: id, version: 2 }, { session });
  },
  async markJobReady(h) {
    const session = await jobShop(h, 'KG-94');
    const id = await sentJob(h, session, 'KG-94');
    expect((await h.call('acceptJob', { jobId: id, version: 1, confirmedDate: '2026-11-26' }, { session })).status).toBe(200);
    expect((await h.call('startJob', { jobId: id, version: 2 }, { session })).status).toBe(200);
    return () => h.call('markJobReady', { jobId: id, version: 3 }, { session });
  },
  async handOver(h) {
    const session = await jobShop(h, 'KG-96');
    const id = await sentJob(h, session, 'KG-96');
    expect((await h.call('acceptJob', { jobId: id, version: 1, confirmedDate: '2026-11-26' }, { session })).status).toBe(200);
    expect((await h.call('startJob', { jobId: id, version: 2 }, { session })).status).toBe(200);
    expect((await h.call('markJobReady', { jobId: id, version: 3 }, { session })).status).toBe(200);
    return () => h.call('handOver', { jobId: id, version: 4 }, { session });
  },
  async recordParcelArrival(h) {
    const session = await parcelShop(h, 'Parcel audit shop A');
    return () => h.call('recordParcelArrival', arrival, { session });
  },
  async addParcelWeighings(h) {
    const session = await parcelShop(h, 'Parcel audit shop B');
    expect((await h.call('recordParcelArrival', arrival, { session })).status).toBe(200);
    return () =>
      h.call('addParcelWeighings', { parcelId: 'BATCH-2026-044', version: 2, weighings: [{ scaleId: 'SC-BENCH', grossG: '12.0000', stoneG: '0' }] }, { session });
  },
  async removeParcelWeighing(h) {
    const session = await parcelShop(h, 'Parcel audit shop G');
    const twoTrays = { ...arrival, weighings: [...arrival.weighings, { scaleId: 'SC-BENCH', grossG: '12.0000', stoneG: '0' }] };
    expect((await h.call('recordParcelArrival', twoTrays, { session })).status).toBe(200);
    return () => h.call('removeParcelWeighing', { parcelId: 'BATCH-2026-044', version: 2, trayNo: 2 }, { session });
  },
  async recordParcelTagWeight(h) {
    const session = await taggingShop(h, 'Parcel audit shop H', false);
    return () => h.call('recordParcelTagWeight', { parcelId: 'BATCH-2026-044', version: 2, tagWeight: { value: '5', unit: 'mg' } }, { session });
  },
  async saveTag(h) {
    const session = await taggingShop(h, 'Parcel audit shop C', false);
    return () => h.call('saveTag', tag, { session });
  },
  async updateTag(h) {
    const session = await taggingShop(h, 'Parcel audit shop D', true);
    return () => h.call('updateTag', { ...tag, version: 1, grossG: '84.4000' }, { session });
  },
  async qcTick(h) {
    const session = await taggingShop(h, 'Parcel audit shop E', true);
    const check = { scaleAgrees: true, hallmark: true, deductions: true };
    return () => h.call('qcTick', { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', reweighG: '84.5000', ...check }, { session });
  },
  async sendTagBack(h) {
    const session = await taggingShop(h, 'Parcel audit shop F', true);
    return () => h.call('sendTagBack', { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', version: 1, reason: 'Re-weigh' }, { session });
  },
  async releaseParcel(h) {
    const { staff, version } = await gateShop(h, 'Match audit shop A', '84.5000');
    const check = { scaleAgrees: true, hallmark: true, deductions: true };
    expect((await h.call('qcTick', { parcelId: 'BATCH-2026-044', tagNo: 'TAG-9108', reweighG: '84.5000', ...check }, { session: staff })).status).toBe(200);
    const v = await version();
    return () => h.call('releaseParcel', { parcelId: 'BATCH-2026-044', version: v }, { session: staff });
  },
  async ownerSendBack(h) {
    const { owner, version } = await gateShop(h, 'Match audit shop B', '84.4000');
    const v = await version();
    return () => h.call('ownerSendBack', { parcelId: 'BATCH-2026-044', version: v }, { session: owner });
  },
  async ownerRecheckTag(h) {
    const { owner, version } = await gateShop(h, 'Match audit shop C', '84.4000');
    const v = await version();
    return () => h.call('ownerRecheckTag', { parcelId: 'BATCH-2026-044', version: v, tagNo: 'TAG-9108' }, { session: owner });
  },
  async ownerAcceptLoss(h) {
    const { owner, version } = await gateShop(h, 'Match audit shop D', '84.4000');
    const v = await version();
    return () => h.call('ownerAcceptLoss', { parcelId: 'BATCH-2026-044', version: v, reason: 'kemp stones lost in setting' }, { session: owner });
  },
  async raiseProblem(h) {
    const session = await jobShop(h, 'KG-97');
    const id = await sentJob(h, session, 'KG-97');
    return () => h.call('raiseProblem', { targetKind: 'job', targetId: id, text: 'Two kemp stones are loose.' }, { session });
  },
  async clearProblem(h) {
    const shop = await newShop(h.pool, 'Job audit shop KG-99');
    h.shops.push(shop.shopId);
    await addKarigar(h.pool, shop, 'KG-99');
    await addPurity(h.pool, shop, { code: 'PUR-901', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, shop, { kind: 'opening', deltaUnits: 1_000_000 });
    const staff = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true }));
    const owner = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Sanjay Seth', role: 'owner' }));
    const id = await sentJob(h, staff, 'KG-99');
    const raised = await h.call('raiseProblem', { targetKind: 'job', targetId: id, text: 'Two kemp stones are loose.' }, { session: staff });
    expect(raised.status, JSON.stringify(raised.body)).toBe(200);
    return () => h.call('clearProblem', { problemId: raised.body.id }, { session: owner });
  },
  async updateJobNote(h) {
    const shop = await newShop(h.pool, 'Job audit shop KG-98');
    h.shops.push(shop.shopId);
    const karigarId = await addKarigar(h.pool, shop, 'KG-98');
    await addPurity(h.pool, shop, { code: 'PUR-901', label: '22K', fineness: 916 });
    await addLedgerEntry(h.pool, shop, { kind: 'opening', deltaUnits: 1_000_000 });
    const staff = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Rajesh Verma', role: 'staff', canQc: true }));
    const karigar = await newSession(h.pool, shop, await newUser(h.pool, shop, { name: 'Lakshmi Devi', role: 'karigar', karigarId }));
    const id = await sentJob(h, staff, 'KG-98');
    return () => h.call('updateJobNote', { jobId: id, version: 1, benchNote: 'Kemp stones set deep as asked' }, { session: karigar });
  },
  async cancelJob(h) {
    const session = await jobShop(h, 'KG-95');
    const id = await sentJob(h, session, 'KG-95');
    return () => h.call('cancelJob', { jobId: id, version: 1, reason: 'Customer changed the design' }, { session });
  },
  async createAdjustmentEntry(h) {
    return () => h.asOwner('createAdjustmentEntry', { adjustmentDeltaG: '1.0000', reason: 'Safe recount' });
  },
  async signIn(h) {
    const number = phone();
    await newUserWithPassword(h.pool, h.shop, { name: 'Farah Khan', phone: number, password: PASSWORD });
    return () => h.auth('signIn', { phone: number, password: PASSWORD });
  },
  async signOut(h) {
    const token = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Imran Ali' }));
    return () => h.auth('signOut', {}, { token });
  },
  async requestPasswordReset(h) {
    const number = phone();
    await newUserWithPassword(h.pool, h.shop, { name: 'Lata Joshi', phone: number, password: PASSWORD });
    return () => h.auth('requestPasswordReset', { phone: number });
  },
  async activateAccount(h) {
    const email = 'vikram.activate@example.com';
    const { id } = await userWith(h, { name: 'Vikram Singh', email, status: 'pending_activation' });
    expect((await h.asOwner('resendActivation', { userId: id })).status).toBe(200);
    const token = activationToken(h, email);
    return () => h.auth('activateAccount', { token, password: 'counter-2026' });
  },
  async resetPassword(h) {
    const number = phone();
    const email = 'pooja.reset@example.com';
    await newUserWithPassword(h.pool, h.shop, { name: 'Pooja Reddy', phone: number, email, password: PASSWORD });
    expect((await h.auth('requestPasswordReset', { phone: number })).status).toBe(200);
    const token = activationToken(h, email);
    return () => h.auth('resetPassword', { token, password: 'Pooja-resets-2027' });
  },
  async createFirstOwner(h) {
    const shop = await newShop(h.pool, 'First owner shop');
    h.shops.push(shop.shopId);
    h.installation.shopId = shop.shopId;
    return async () => {
      try {
        return await h.auth('createFirstOwner', { name: 'Mohan Lal', phone: phone(), email: 'mohan@example.com' });
      } finally {
        h.installation.shopId = h.shop.shopId;
      }
    };
  },
};

const declared: Kinds = { ...OPERATION_AUDIT_KINDS, ...AUTH_OPERATION_AUDIT_KINDS };
const STATE_CHANGING = Object.entries(declared)
  .filter(([, kinds]) => kinds !== null)
  .map(([name]) => name);

it('every state-changing operation has an audit case', () => {
  const cases: Record<string, unknown> = AUDIT_CASES;
  const missing = STATE_CHANGING.filter((op) => !Object.hasOwn(cases, op)).map((op) => `${op} has no audit case`);
  expect(missing).toEqual([]);
  expect(Object.keys(cases).filter((op) => !STATE_CHANGING.includes(op))).toEqual([]);
});

describeDb('every state-changing operation audits (EP-06-S7 AC6)', () => {
  let h: Ctx;

  beforeAll(async () => {
    const installation = { shopId: '' };
    const users = await startUsersHarness({
      auth: { installationShop: async () => installation.shopId },
      whatsapp: { provider: new FakeWhatsAppProvider() },
      editTokens,
    });
    installation.shopId = users.shop.shopId;
    h = Object.assign(users, { shops: [users.shop.shopId], installation });
  });

  afterAll(async () => {
    await h?.close();
  });

  const entries = async () =>
    (
      await h.pool.query<{ id: string; kind: string }>('select id, kind from audit_entries where shop_id = any($1)', [
        h.shops,
      ])
    ).rows;

  it.each(STATE_CHANGING)('%s writes an entry of a declared kind', async (op) => {
    const run = AUDIT_CASES[op as keyof typeof AUDIT_CASES];
    expect(run, `${op} has no audit case`).toBeDefined();
    const call = await run(h);
    const before = new Set((await entries()).map((e) => e.id));
    const res = await call();
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const written = (await entries()).filter((e) => !before.has(e.id)).map((e) => e.kind);
    expect(written.length, `${op} wrote no audit entry`).toBeGreaterThan(0);
    for (const kind of written) expect(declared[op], `${op} wrote ${kind}`).toContain(kind);
  });

  it("file entries name the file's owner as their entity (EP-09 under EP-06-S2)", async () => {
    const { rows } = await h.pool.query(
      `select kind, entity_type, entity_id, reference from audit_entries
        where shop_id = $1 and kind in ('file_attached', 'file_detached') order by kind, entity_id`,
      [h.shop.shopId],
    );
    expect(rows).toEqual([
      { kind: 'file_attached', entity_type: 'order_copy', entity_id: 'OC-2026-601', reference: 'OC-2026-601' },
      { kind: 'file_attached', entity_type: 'piece', entity_id: 'TAG-9602', reference: 'TAG-9602' },
      { kind: 'file_detached', entity_type: 'piece', entity_id: 'TAG-9602', reference: 'TAG-9602' },
    ]);
  });
});

/** Each production job: the kinds it writes, or why it changes no audited record. */
const JOB_AUDIT: Record<string, { kinds: readonly string[] } | { exempt: string }> = {
  'lead-sla-timers': { exempt: 'reschedules its own timer rows only; no business record changes' },
  'lead-sla-breach': { kinds: ['lead_marked_late'] },
  'karigar-overdue': { kinds: ['job_marked_overdue', 'job_reminder_sent'] },
  'edit-token-expiry': { kinds: ['edit_token_expired'] },
  'wishes-9am': { kinds: ['wish_sent', 'wish_resent'] },
  'file-retention': { kinds: ['file_removed_by_retention'] },
  'whatsapp-lead-backfill': { kinds: ['lead_created', 'po_attachment_stored'] },
  'approval-return-reminder': { kinds: ['approval_return_reminded'] },
  'approval-overdue': { kinds: ['approval_overdue'] },
  'lead-escalation': { exempt: 'creates notifications only; notifications are not audited (EP-11 epic section 13)' },
  'rate-counter-cleanup': { exempt: 'deletes expired rate-limit counters only' },
  'deletion-run': { kinds: ['customer_erased', 'deletion_run_done'] },
  'access-review-reminder': { exempt: 'schedules the next review row and creates notifications only' },
  'ops-retention': { exempt: 'deletes operational rows only (timings, request metrics, closed alerts); no business record changes (EP-37-S11)' },
};

/** The retention job as src/index.ts adds it when object storage is configured. */
const retentionJob = () => fileRetentionJob({ storage: new MemoryStorage(), retention: { poDays: 30 }, log: () => {} });

it('every production job is audited or exempt with a reason', () => {
  // The jobs src/index.ts adds to productionJobs (rate-counter-cleanup, deletion-run and
  // access-review-reminder when a database is set, EP-39).
  const jobs = [
    ...productionJobs,
    retentionJob(),
    rateCounterCleanupJob,
    deletionRunJob({ log: () => {} }),
    accessReviewReminderJob({ intervalDays: 90 }),
  ];
  expect(jobs.map((j) => j.name).sort()).toEqual(Object.keys(JOB_AUDIT).sort());
});

describeDb('production jobs audit their changes (EP-06-S6, EP-10-S12)', () => {
  const pool = testPool(4);

  afterAll(async () => {
    await pool.end();
  });

  const kindsIn = async (shopId: string) =>
    (await pool.query<{ kind: string }>('select kind from audit_entries where shop_id = $1', [shopId])).rows.map(
      (r) => r.kind,
    );
  const declaredKinds = (job: string) => {
    const entry = JOB_AUDIT[job];
    return 'kinds' in entry ? entry.kinds : [];
  };

  it('lead-sla-breach', async () => {
    const shop = await newJobsShop(pool);
    await addLead(pool, shop, { code: 'LD-2026-602', arrivedAt: '2026-11-01T09:00:00Z' });
    const clock = manualClock('2026-11-01T09:00:00Z');
    const scheduler = makeScheduler(pool, clock, shop, [leadSlaTimersJob, leadSlaBreachJob]);
    await scheduler.tick();
    clock.set('2026-11-01T17:00:00Z');
    await scheduler.tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) expect(declaredKinds('lead-sla-breach')).toContain(kind);
  });

  it('karigar-overdue', async () => {
    const shop = await newJobsShop(pool);
    await addKarigarJob(pool, shop, { code: 'MO-2026-602', dueDate: '2026-11-01T12:00:00+05:30' });
    await makeScheduler(pool, manualClock('2026-11-01T18:35:00Z'), shop, [karigarOverdueJob]).tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) expect(declaredKinds('karigar-overdue')).toContain(kind);
  });

  /** A memo of one line on a fresh shop with an owner; `held` makes the line a held return. */
  const memoOnApproval = async (held: boolean) => {
    const shop = await newJobsShop(pool);
    const ownerId = await newUser(pool, shop, { name: 'Sanjay Seth', role: 'owner' });
    const pieceId = await addPiece(pool, shop, 'TAG-9601');
    await pool.query(`update pieces set status = 'on_approval' where shop_id = $1 and id = $2`, [shop.shopId, pieceId]);
    const customer = await pool.query<{ id: string }>(
      `insert into customers (shop_id, code, name, phone, customer_group, opted_in) values ($1, 'CU-9601', 'Meera Iyer', '+91 98840 21107', 'Regular', false) returning id`,
      [shop.shopId],
    );
    const memo = await pool.query<{ id: string }>(
      `insert into approvals (shop_id, code, customer_id, due_date, created_by, created_at) values ($1, 'APR-2026-901', $2, '2026-11-01', $3, '2026-10-30T10:00:00Z') returning id`,
      [shop.shopId, customer.rows[0].id, ownerId],
    );
    const line = await pool.query<{ id: string }>(
      `insert into approval_pieces (shop_id, approval_id, piece_id, position, status, gross_units, stone_units, held_at, held_gross_units, held_gap_units)
       values ($1, $2, $3, 0, $4, 486500, 70600, $5, $6, $7) returning id`,
      [shop.shopId, memo.rows[0].id, pieceId, held ? 'held' : 'out', held ? new Date('2026-11-01T10:00:00Z') : null, held ? 486000 : null, held ? -500 : null],
    );
    return { shop, lineId: line.rows[0].id };
  };
  it('approval-return-reminder', async () => {
    const { shop, lineId } = await memoOnApproval(true);
    await scheduleJob(pool, shop, {
      jobName: 'approval-return-reminder',
      runKey: lineId,
      dueAt: new Date('2026-11-01T11:00:00Z'),
      maxAttempts: 3,
      now: new Date('2026-11-01T10:00:00Z'),
      payload: { approvalPieceId: lineId },
    });
    await makeScheduler(pool, manualClock('2026-11-01T11:00:00Z'), shop, [approvalReturnReminderJob]).tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) expect(declaredKinds('approval-return-reminder')).toContain(kind);
  });
  it('approval-overdue', async () => {
    const { shop } = await memoOnApproval(false);
    await makeScheduler(pool, manualClock('2026-11-02T03:35:00Z'), shop, [approvalOverdueJob]).tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) expect(declaredKinds('approval-overdue')).toContain(kind);
  });
  it('edit-token-expiry', async () => {
    const shop = await newJobsShop(pool);
    const now = Date.parse('2026-11-01T10:00:00Z');
    await addPieceEdit(pool, shop, { code: 'ED-602', tokenIssuedAt: new Date(now - 11 * MIN) });
    await makeScheduler(pool, manualClock(new Date(now)), shop, [editTokenExpiryJob]).tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds.length).toBeGreaterThan(0);
    for (const kind of kinds) expect(declaredKinds('edit-token-expiry')).toContain(kind);
  });

  it('wishes-9am', async () => {
    const shop = await newJobsShop(pool);
    await pool.query('update settings set auto_send_wishes = true where shop_id = $1', [shop.shopId]);
    const { rows } = await pool.query<{ id: string }>(
      `insert into customers (shop_id, code, name, phone, customer_group, dob, opted_in)
       values ($1, 'CU-604', 'Priya Malhotra', '+91 98100 00604', 'Regular', '1992-11-01', true) returning id`,
      [shop.shopId],
    );
    await pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, at) values ($1, $2, 'opt_in', 'counter', '2026-01-01T00:00:00Z')`,
      [shop.shopId, rows[0].id],
    );
    await pool.query(
      `insert into whatsapp_templates (shop_id, name, purpose, language, body, status, created_at, updated_at)
       values ($1, 'wish_birthday', 'wish', 'en', 'Happy birthday {{1}}!', 'approved', now(), now())`,
      [shop.shopId],
    );
    await makeScheduler(pool, manualClock('2026-11-01T03:30:00Z'), shop, [wishesJob]).tick();
    const kinds = await kindsIn(shop.shopId);
    expect(kinds).toEqual(['wish_sent']);
    for (const kind of kinds) expect(declaredKinds('wishes-9am')).toContain(kind);
  });
  it('file-retention', async () => {
    const shop = await newJobsShop(pool);
    const leadId = await addLead(pool, shop, { code: 'LD-2026-603', arrivedAt: '2026-11-01T09:00:00Z' });
    const fileId = await addStoredFile(pool, shop, 'FILE-2026-00603', { retentionClass: 'po' });
    await pool.query(
      `insert into attachments (shop_id, code, file_id, owner_type, lead_id, role, position, attached_by_name, attached_at)
       values ($1, 'AT-2026-00603', $2, 'lead', $3, 'po', 1, 'Test', now())`,
      [shop.shopId, fileId, leadId],
    );
    // A year after the file was stored, past the 30-day PO period; 10:00 UTC is after the 03:00 IST run.
    const later = new Date(Date.now() + 365 * 24 * 60 * MIN);
    later.setUTCHours(10, 0, 0, 0);
    await makeScheduler(pool, manualClock(later), shop, [retentionJob()]).tick();
    const { rows } = await pool.query<{ kind: string; entity_type: string; entity_id: string }>(
      'select kind, entity_type, entity_id from audit_entries where shop_id = $1',
      [shop.shopId],
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(declaredKinds('file-retention')).toContain(row.kind);
    expect(rows).toEqual([{ kind: 'file_removed_by_retention', entity_type: 'lead', entity_id: 'LD-2026-603' }]);
  });
});
