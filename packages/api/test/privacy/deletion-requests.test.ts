/**
 * Deletion requests over the production app (EP-39-S7, S8): staff record a customer's request,
 * the owner is told, and only the owner approves or refuses it with a reason. Approving fixes the
 * linked leads and files and schedules the deletion run (S9, deletion-run.test.ts).
 */
import { DELETION_REQUEST_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addCustomer, customerRow, type CustomersHarness, startCustomersHarness } from '../customers/customer-test-helpers.js';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
const FORBIDDEN_KARIGAR = { code: 'forbidden', message: 'A karigar can only work on their own jobs.' };
const FORBIDDEN_STAFF = { code: 'forbidden', message: 'Only the owner can decide a deletion request.' };
interface RequestRowView {
  code: string;
  status: string;
  received_via: string;
  received_at: Date;
  recorded_by: string;
  decided_by: string | null;
  decided_at: Date | null;
  reason: string | null;
  targets: { customerId: string; leadIds: string[]; fileIds: string[] } | null;
  version: number;
}
describeDb('deletion requests (EP-39-S7, S8)', () => {
  let h: CustomersHarness;
  let phoneSeq = 0;
  /** A customer with a fresh phone; Meera Iyer unless named. */
  const customer = async (name = 'Meera Iyer') => {
    const phone = `+9198840${String(21_100 + ++phoneSeq).padStart(5, '0')}`;
    return { ...(await addCustomer(h, { name, phone, city: 'Chennai', address: '12 Mylapore Road', dob: '1990-03-14' })), phone };
  };
  const record = (customerId: string) => h.asStaff('createDeletionRequest', { customerId, receivedVia: 'counter' });
  const decide = (requestId: unknown, decision: 'approve' | 'refuse', reason = 'Customer asked at the counter', version = 1) =>
    h.asOwner('decideDeletionRequest', { requestId, version, decision, reason });
  const requestRow = async (code: unknown): Promise<RequestRowView | undefined> =>
    (
      await h.pool.query<RequestRowView>(
        `select code, status, received_via, received_at, recorded_by, decided_by, decided_at, reason, targets, version
           from deletion_requests where shop_id = $1 and code = $2`,
        [h.shop.shopId, code],
      )
    ).rows[0];
  const requestCount = async (customerUuid: string) =>
    (
      await h.pool.query<{ n: number }>('select count(*)::int as n from deletion_requests where shop_id = $1 and customer_id = $2', [
        h.shop.shopId,
        customerUuid,
      ])
    ).rows[0].n;
  const pendingRun = async (code: unknown) =>
    (
      await h.pool.query<{ status: string; due_at: Date; payload: Record<string, unknown> }>(
        `select status, due_at, payload from pending_jobs where shop_id = $1 and job_name = 'deletion-run' and run_key = $2`,
        [h.shop.shopId, code],
      )
    ).rows[0];
  beforeAll(async () => {
    h = await startCustomersHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S7 AC1: staff record an open request received via counter at the server time; the customer is unchanged', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body).toEqual({ ok: true, id: expect.stringMatching(/^DR-\d{3}$/) });
    expect(await requestRow(res.body.id)).toMatchObject({
      status: 'open',
      received_via: 'counter',
      received_at: SERVER_NOW,
      recorded_by: h.userId,
      decided_by: null,
      decided_at: null,
      reason: null,
      targets: null,
      version: 1,
    });
    expect(await customerRow(h, meera.code)).toMatchObject({ name: 'Meera Iyer', phone: meera.phone, status: 'active', version: 1 });
  });
  it('S7 AC2: a second open request is refused and nothing is created', async () => {
    const meera = await customer();
    expect((await record(meera.code)).status).toBe(200);
    const second = await record(meera.code);
    expect(second).toEqual({ status: 422, body: { code: 'rule_refused', message: DELETION_REQUEST_MESSAGES.alreadyOpen } });
    expect(await requestCount(meera.id)).toBe(1);
  });
  it('S7 AC2: two records at the same moment create one request', async () => {
    const meera = await customer();
    const answers = await releaseTogether([() => record(meera.code), () => record(meera.code)]);
    const { losers } = expectExactlyOne(answers);
    expect(losers[0].body).toEqual({ code: 'rule_refused', message: DELETION_REQUEST_MESSAGES.alreadyOpen });
    expect(await requestCount(meera.id)).toBe(1);
  });
  it('S7 AC2: once decided, a new request may be recorded', async () => {
    const meera = await customer();
    const first = await record(meera.code);
    expect((await decide(first.body.id, 'refuse', 'Invoice still open')).status).toBe(200);
    expect((await record(meera.code)).status).toBe(200);
  });
  it('S7 AC3: the owner gets a deletion_request_open notice naming the request and the customer', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    const { rows } = await h.pool.query<{ recipient_user_id: string; kind: string; channel: string; variables: Record<string, unknown> }>(
      `select recipient_user_id, kind, channel, variables from notifications
        where shop_id = $1 and entity_type = 'deletion_request' and entity_id = $2 order by channel`,
      [h.shop.shopId, res.body.id],
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.find((r) => r.channel === 'app')).toEqual({
      recipient_user_id: h.ownerId,
      kind: 'deletion_request_open',
      channel: 'app',
      variables: { requestId: res.body.id, customerName: 'Meera Iyer' },
    });
    for (const r of rows) expect(r.recipient_user_id).toBe(h.ownerId);
    const mine = await h.asOwner('listMyNotifications', {});
    expect(JSON.stringify(mine.body)).toContain(`Deletion request ${String(res.body.id)} from Meera Iyer is waiting for your decision`);
  });
  it('S7 AC4: a karigar is refused recording or listing requests', async () => {
    const meera = await customer();
    const res = await h.call('createDeletionRequest', { customerId: meera.code, receivedVia: 'counter' }, { session: h.karigar });
    expect(res).toEqual({ status: 403, body: FORBIDDEN_KARIGAR });
    expect(await h.call('listDeletionRequests', {}, { session: h.karigar })).toEqual({ status: 403, body: FORBIDDEN_KARIGAR });
    expect(await requestCount(meera.id)).toBe(0);
  });
  it('S7 AC5: an erased or unknown customer is not_found', async () => {
    const erased = await addCustomer(h, { name: 'Erased customer', phone: null, status: 'erased' });
    expect(await record(erased.code)).toEqual({ status: 404, body: { code: 'not_found', message: `Customer ${erased.code} was not found.` } });
    expect((await record('CU-9999')).status).toBe(404);
  });
  it('S7: a way of receipt other than counter is a validation refusal', async () => {
    const meera = await customer();
    const res = await h.asStaff('createDeletionRequest', { customerId: meera.code, receivedVia: 'email' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'validation', field: 'receivedVia' });
  });
  it('S8 AC1: the owner approves; the request records who and when, the targets, and schedules the run', async () => {
    const meera = await customer();
    // Two leads with her phone, typed differently, and one of someone else.
    const digits = meera.phone.slice(3);
    const leads: Record<string, string> = {};
    for (const [code, phone] of [
      ['LD-2026-901', `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`],
      ['LD-2026-902', `0${digits}`],
      ['LD-2026-903', '+91 90000 00001'],
    ] as const) {
      const { rows } = await h.pool.query<{ id: string }>(
        `insert into leads (shop_id, code, source, state, arrived_at, customer_name, phone)
         values ($1, $2, 'whatsapp', 'opened', now(), 'Meera Iyer', $3) returning id`,
        [h.shop.shopId, code, phone],
      );
      leads[code] = rows[0].id;
    }
    const res = await record(meera.code);
    const approved = await decide(res.body.id, 'approve');
    expect(approved).toEqual({ status: 200, body: { ok: true } });
    const row = await requestRow(res.body.id);
    expect(row).toMatchObject({
      status: 'approved',
      decided_by: h.ownerId,
      decided_at: SERVER_NOW,
      reason: 'Customer asked at the counter',
      version: 2,
    });
    expect(row?.targets).toEqual({ customerId: meera.id, leadIds: [leads['LD-2026-901'], leads['LD-2026-902']], fileIds: [] });
    expect(await pendingRun(res.body.id)).toEqual({ status: 'pending', due_at: SERVER_NOW, payload: { requestId: res.body.id } });
    // Approving changes nothing of the customer yet: the run does.
    expect(await customerRow(h, meera.code)).toMatchObject({ name: 'Meera Iyer', status: 'active' });
  });
  it('S8 AC2: the owner refuses with a reason; the customer is unchanged and no run is scheduled', async () => {
    const meera = await customer();
    const before = await customerRow(h, meera.code);
    const res = await record(meera.code);
    expect((await decide(res.body.id, 'refuse', 'Invoice is still open')).status).toBe(200);
    expect(await requestRow(res.body.id)).toMatchObject({ status: 'refused', reason: 'Invoice is still open', decided_by: h.ownerId, targets: null });
    expect(await customerRow(h, meera.code)).toEqual(before);
    expect(await pendingRun(res.body.id)).toBeUndefined();
  });
  it('S8 AC3: no reason is refused with "Give a reason." and the request stays open', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    for (const decision of ['approve', 'refuse'] as const) {
      for (const reason of ['', '   ']) {
        expect(await decide(res.body.id, decision, reason)).toEqual({
          status: 400,
          body: { code: 'validation', message: 'Give a reason.', field: 'reason' },
        });
      }
    }
    expect(await requestRow(res.body.id)).toMatchObject({ status: 'open', version: 1 });
  });
  it('S8 AC4: staff are refused a decision', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    const staff = await h.asStaff('decideDeletionRequest', { requestId: res.body.id, version: 1, decision: 'approve', reason: 'Asked' });
    expect(staff).toEqual({ status: 403, body: FORBIDDEN_STAFF });
    const karigar = await h.call(
      'decideDeletionRequest',
      { requestId: res.body.id, version: 1, decision: 'approve', reason: 'Asked' },
      { session: h.karigar },
    );
    expect(karigar.status).toBe(403);
    expect(await requestRow(res.body.id)).toMatchObject({ status: 'open' });
  });
  it('S8 AC5: a second decision on an approved or refused request is a conflict', async () => {
    for (const first of ['approve', 'refuse'] as const) {
      const meera = await customer();
      const res = await record(meera.code);
      expect((await decide(res.body.id, first)).status).toBe(200);
      for (const second of ['approve', 'refuse'] as const) {
        for (const version of [1, 2]) {
          expect(await decide(res.body.id, second, 'Changed my mind', version)).toEqual({
            status: 409,
            body: { code: 'conflict', message: DELETION_REQUEST_MESSAGES.alreadyDecided },
          });
        }
      }
      expect((await requestRow(res.body.id))?.status).toBe(first === 'approve' ? 'approved' : 'refused');
    }
  });
  it('S8: a version the owner did not read is a conflict; an unknown request is not_found', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    const stale = await decide(res.body.id, 'approve', 'Asked', 3);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('conflict');
    expect(await decide('DR-999', 'approve')).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Deletion request DR-999 was not found.' },
    });
  });
  it('S8: two decisions at once: one commits, the other is a conflict', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    const answers = await releaseTogether([() => decide(res.body.id, 'approve'), () => decide(res.body.id, 'refuse', 'No')]);
    const { winner, losers } = expectExactlyOne(answers);
    expect(winner.body).toEqual({ ok: true });
    expect(losers[0]).toEqual({ status: 409, body: { code: 'conflict', message: DELETION_REQUEST_MESSAGES.alreadyDecided } });
    const decisions = await h.pool.query(
      `select kind from audit_entries where shop_id = $1 and entity_id = $2 and kind in ('deletion_request_approved', 'deletion_request_refused')`,
      [h.shop.shopId, res.body.id],
    );
    expect(decisions.rows).toHaveLength(1);
  });
  it('S8: staff and the owner list requests newest first, by status and by customer', async () => {
    const meera = await customer();
    const res = await record(meera.code);
    const list = await h.asStaff('listDeletionRequests', { customerId: meera.code });
    expect(list.status).toBe(200);
    expect(list.body.items).toEqual([
      {
        id: res.body.id,
        customerId: meera.code,
        customerName: 'Meera Iyer',
        status: 'open',
        receivedVia: 'counter',
        receivedAt: SERVER_NOW.toISOString(),
        receivedAtLocal: '2026-11-21T15:30:00.000+05:30',
        recordedBy: 'Rajesh Verma',
        decidedBy: null,
        decidedAt: null,
        reason: null,
        completedAt: null,
        scope: null,
        version: 1,
      },
    ]);
    expect((await decide(res.body.id, 'refuse', 'Invoice is still open')).status).toBe(200);
    const refused = await h.asOwner('listDeletionRequests', { customerId: meera.code, status: 'refused' });
    expect(refused.body.items).toMatchObject([{ id: res.body.id, status: 'refused', decidedBy: 'Sanjay Seth', reason: 'Invoice is still open' }]);
    expect((await h.asOwner('listDeletionRequests', { customerId: meera.code, status: 'open' })).body.items).toEqual([]);
    const all = await h.asOwner('listDeletionRequests', { pageSize: 2 });
    expect(all.body.items).toHaveLength(2);
    expect(all.body.nextCursor).toEqual(expect.any(String));
    const next = await h.asOwner('listDeletionRequests', { pageSize: 2, cursor: all.body.nextCursor });
    expect(next.status).toBe(200);
    const bad = await h.asOwner('listDeletionRequests', { cursor: 'not-a-cursor' });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ code: 'validation', field: 'cursor' });
  });
  it('no deletion request entry holds the customer name or phone', async () => {
    const { rows } = await h.pool.query<{ entry: unknown }>(
      `select row_to_json(a) as entry from audit_entries a
        where shop_id = $1 and kind in ('deletion_request_recorded', 'deletion_request_approved', 'deletion_request_refused')`,
      [h.shop.shopId],
    );
    expect(rows.length).toBeGreaterThan(5);
    for (const { entry } of rows) {
      const text = JSON.stringify(entry);
      expect(text).not.toContain('Meera');
      expect(text).not.toContain('98840');
      expect(text).toMatch(/DR-\d{3}/);
    }
    const recorded = await h.pool.query(
      `select entity_type, reference, detail from audit_entries where shop_id = $1 and kind = 'deletion_request_recorded' limit 1`,
      [h.shop.shopId],
    );
    expect(recorded.rows[0]).toMatchObject({ entity_type: 'deletion_request', reference: expect.stringMatching(/^CU-/) });
    expect(JSON.parse(recorded.rows[0].detail)).toEqual({ customerId: recorded.rows[0].reference, receivedVia: 'counter' });
    const decided = await h.pool.query(
      `select before_value, after_value, reason from audit_entries where shop_id = $1 and kind = 'deletion_request_approved' limit 1`,
      [h.shop.shopId],
    );
    expect(decided.rows[0]).toEqual({ before_value: { status: 'open' }, after_value: { status: 'approved' }, reason: 'Customer asked at the counter' });
  });
});
