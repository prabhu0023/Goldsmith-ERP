/**
 * Create Order copy and job (EP-19-S2, S3 server rules, S4 AC2–AC4, EP-16-S5 AC4): one
 * transaction checks the inputs, takes the pool lock, writes the order copy and its job in
 * `sent`, issues the gold and writes the audit entry; a refusal anywhere stores nothing.
 */
import { JOB_MESSAGES, POOL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addStoredFile, describeDb } from '../db/db-test-helpers.js';
import { poolBalance, storedEntries } from '../pool/pool-api-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { jobAudits, type JobShop, newJobShop, sendCounts, sendInput, sendJob } from './job-api-helpers.js';

const validation = (field: string, message: string) => ({ status: 400, body: { code: 'validation', field, message } });

describeDb('EP-19-S2 the order copy, its job and the gold issue in one transaction', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 16 });
  });
  afterAll(async () => {
    await h?.close();
  });

  const send = (s: JobShop, over: Record<string, unknown> = {}, opts: { session?: string; idempotencyKey?: string } = {}) =>
    h.call('createOrderCopyAndJob', sendInput(s, over), { session: opts.session ?? s.staff, idempotencyKey: opts.idempotencyKey });

  it('AC1: 812.5800 g in the pool, 162.4000 g issued to Lakshmi Devi leaves 650.1800 g, with OC and MO in sent', async () => {
    const s = await newJobShop(h);
    const res = await send(s);
    expect(res).toEqual({ status: 200, body: { ok: true, id: 'MO-2026-001' } });
    const job = await h.pool.query(
      `select j.code, j.status, j.title, j.style, j.qty, j.purity, j.target_gross_units, j.gold_issued_units, j.sent_at, j.due_date,
              oc.code as oc_code, oc.lead_id, oc.allowance_bp, oc.created_by, oc.created_by_name, oc.brief, oc.job_id = j.id as linked
         from karigar_jobs j join order_copies oc on oc.id = j.order_copy_id where j.shop_id = $1`,
      [s.shop.shopId],
    );
    expect(job.rows).toEqual([
      {
        code: 'MO-2026-001',
        status: 'sent',
        title: 'Chettinad long haram',
        style: 'Chettinad haram',
        qty: 2,
        purity: '22K',
        target_gross_units: 800000,
        gold_issued_units: 1624000,
        sent_at: new Date('2026-11-21T10:00:00.000Z'),
        due_date: new Date('2026-11-27T18:30:00.000Z'),
        oc_code: 'OC-2026-001',
        lead_id: null,
        allowance_bp: 70,
        created_by: s.staffId,
        created_by_name: 'Rajesh Verma',
        brief: 'Chettinad long haram, Goddess Lakshmi centre',
        linked: true,
      },
    ]);
    const entries = await storedEntries(h.pool, s.shop);
    expect(entries.at(-1)).toMatchObject({ kind: 'issued', delta_units: -1624000, ref_type: 'job', ref_id: 'MO-2026-001', actor_name: 'Rajesh Verma' });
    expect(await poolBalance(h.pool, s.shop)).toBe(6501800);
    expect((await h.call('readPoolBalance', {}, { session: s.staff })).body.balanceG).toBe('650.1800');
  });

  it('S2 audit: one order_copy_job_created entry naming the job and its copy, figures in units, no lead', async () => {
    const s = await newJobShop(h);
    await sendJob(h, s);
    const audits = await jobAudits(h, s);
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({
      kind: 'order_copy_job_created',
      entity_type: 'job',
      entity_id: 'MO-2026-001',
      reference: 'OC-2026-001',
      actor_name: 'Rajesh Verma',
      actor_role: 'staff',
      before_value: null,
      after_value: {
        karigarId: 'KG-LD',
        qty: 2,
        purityId: 'PUR-001',
        targetGrossG: 800000,
        targetNetG: 720000,
        toleranceG: 5000,
        goldIssuedG: 1624000,
        allowanceBp: 70,
        dueDate: '2026-11-28',
        leadId: null,
        designId: null,
      },
    });
  });

  it('AC2: a pool of 100.0000 g refuses 162.4000 g, and no order copy, job or pool entry is stored', async () => {
    const s = await newJobShop(h, { poolUnits: 1_000_000 });
    const before = await sendCounts(h, s);
    expect(await send(s)).toEqual({ status: 422, body: { code: 'pool_insufficient', message: POOL_MESSAGES.insufficient } });
    expect(POOL_MESSAGES.insufficient).toBe('The metal pool does not have that much gold to issue.');
    expect(await sendCounts(h, s)).toEqual(before);
    expect(await poolBalance(h.pool, s.shop)).toBe(1_000_000);
    expect(await jobAudits(h, s)).toEqual([]);
  });

  it('AC3: no karigar, a zero target and negative gold are refused with their sentences', async () => {
    const s = await newJobShop(h);
    const before = await sendCounts(h, s);
    expect(await send(s, { karigarId: '' })).toEqual(validation('karigarId', 'Pick who makes it.'));
    expect(await send(s, { targetGrossG: '0.0000' })).toEqual(validation('targetGrossG', 'Enter the weight the finished piece should have.'));
    expect(await send(s, { goldIssuedG: '-1.0000' })).toEqual(validation('goldIssuedG', 'Gold issued cannot be negative.'));
    expect(await sendCounts(h, s)).toEqual(before);
  });

  it('S3 rules: the brief, title, quantity and target net are checked on the server', async () => {
    const s = await newJobShop(h);
    expect(await send(s, { brief: '   ' })).toEqual(validation('brief', JOB_MESSAGES.briefRequired));
    expect(await send(s, { title: '' })).toEqual(validation('title', JOB_MESSAGES.titleRequired));
    expect(await send(s, { qty: 0 })).toEqual(validation('qty', JOB_MESSAGES.qtyRequired));
    expect(await send(s, { targetNetG: '0.0000' })).toEqual(validation('targetNetG', JOB_MESSAGES.targetNetRequired));
    expect(await send(s, { targetNetG: '80.0001' })).toEqual(validation('targetNetG', 'The gold inside cannot be more than the whole piece.'));
    expect((await send(s, { targetGrossG: '80.00005' })).body).toMatchObject({ code: 'validation', field: 'targetGrossG' });
    expect((await send(s, { brief: 'x'.repeat(1001) })).body).toMatchObject({ code: 'validation', field: 'brief' });
    expect(await send(s, { styleId: 'STY-999' })).toEqual(validation('styleId', 'Pick a style from the list.'));
    expect(await sendCounts(h, s)).toMatchObject({ orderCopies: 0, jobs: 0 });
  });

  it('S3 rule: a retired purity or style is refused', async () => {
    const s = await newJobShop(h);
    await h.pool.query(`update styles set status = 'retired' where shop_id = $1 and code = 'STY-001'`, [s.shop.shopId]);
    expect(await send(s)).toEqual(validation('styleId', 'Chettinad haram is no longer on the style list.'));
  });

  it('AC4: a karigar deactivated after the form loaded is refused through the active check, and nothing is stored', async () => {
    const s = await newJobShop(h);
    await h.pool.query(`update karigars set status = 'deactivated' where id = $1`, [s.karigarId]);
    const before = await sendCounts(h, s);
    expect(await send(s)).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Lakshmi Devi is no longer active. Pick another karigar.' } });
    expect(await sendCounts(h, s)).toEqual(before);
  });

  it('AC5: the same request twice with one idempotency key stores one of each and answers the same id', async () => {
    const s = await newJobShop(h);
    const first = await send(s, {}, { idempotencyKey: 'send-oc-ac5-0001' });
    const second = await send(s, {}, { idempotencyKey: 'send-oc-ac5-0001' });
    expect(first).toEqual({ status: 200, body: { ok: true, id: 'MO-2026-001' } });
    expect(second).toEqual(first);
    expect(await sendCounts(h, s)).toEqual({ orderCopies: 1, jobs: 1, entries: 2 });
  });

  it('concurrency: two sends against a pool that holds enough for one leave one job', async () => {
    const s = await newJobShop(h, { poolUnits: 2_000_000 });
    const results = await releaseTogether([() => send(s), () => send(s)]);
    const { losers } = expectExactlyOne(results);
    expect(losers[0]).toMatchObject({ status: 422, body: { code: 'pool_insufficient' } });
    expect(await sendCounts(h, s)).toEqual({ orderCopies: 1, jobs: 1, entries: 2 });
    expect(await poolBalance(h.pool, s.shop)).toBe(2_000_000 - 1_624_000);
  });

  it('S4 AC2: an empty gold figure is a validation refusal on the gold field; zero gold is refused by the issue', async () => {
    const s = await newJobShop(h);
    expect((await send(s, { goldIssuedG: '' })).body).toMatchObject({ code: 'validation', field: 'goldIssuedG' });
    expect(await send(s, { goldIssuedG: '0.0000' })).toEqual(
      validation('goldIssuedG', 'Gold issued must be a weight above zero, with up to four decimals.'),
    );
    expect(await sendCounts(h, s)).toMatchObject({ orderCopies: 0, jobs: 0 });
  });

  it('S4 AC3: 162.4000 g typed is issued and stored, though the hint is 161.1200 g', async () => {
    const s = await newJobShop(h);
    const id = await sendJob(h, s);
    const read = await h.call('readJob', { jobId: id }, { session: s.staff });
    expect(read.body.job).toMatchObject({ goldIssuedG: '162.4000' });
  });

  it('S4 AC4: a due date before today in Asia/Kolkata is refused; today is accepted', async () => {
    const s = await newJobShop(h);
    expect(await send(s, { dueDate: '2026-11-20' })).toEqual(validation('dueDate', 'Pick a due date from today on.'));
    expect((await send(s, { dueDate: '2026-11-21' })).status).toBe(200);
  });

  it('EP-16-S5 AC4: a later wastage change leaves the sent job at the allowance it was sent with', async () => {
    const s = await newJobShop(h);
    const id = await sendJob(h, s);
    const { rows } = await h.pool.query<{ version: number }>('select version from karigars where id = $1', [s.karigarId]);
    const changed = await h.call(
      'updateKarigarWastage',
      { karigarId: s.karigarCode, version: rows[0].version, wastageBp: 100 },
      { session: s.owner },
    );
    expect(changed.status, JSON.stringify(changed.body)).toBe(200);
    const read = await h.call('readJob', { jobId: id }, { session: s.owner });
    expect(read.body.job).toMatchObject({ allowanceBp: 70 });
    const next = await sendJob(h, s);
    expect((await h.call('readJob', { jobId: next }, { session: s.owner })).body.job).toMatchObject({ allowanceBp: 100 });
  });

  it('S3: reference images the caller may read are attached to the order copy; another file is not_found', async () => {
    const s = await newJobShop(h);
    const fileId = await addStoredFile(h.pool, s.shop, 'FILE-2026-00901');
    await h.pool.query('update stored_files set uploaded_by = $2 where id = $1', [fileId, s.staffId]);
    await addStoredFile(h.pool, s.shop, 'FILE-2026-00902');
    const refused = await send(s, { referenceImageFileIds: ['FILE-2026-00902'] });
    expect(refused).toEqual({ status: 404, body: { code: 'not_found', message: 'File FILE-2026-00902 was not found.' } });
    expect(await sendCounts(h, s)).toMatchObject({ jobs: 0 });
    const res = await send(s, { referenceImageFileIds: ['FILE-2026-00901'] });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const read = await h.call('readJob', { jobId: res.body.id }, { session: s.staff });
    expect(read.body.job).toMatchObject({ orderCopyId: 'OC-2026-001', referenceImageFileIds: ['FILE-2026-00901'] });
    const kinds = (await h.pool.query('select kind, entity_type from audit_entries where shop_id = $1 order by kind', [s.shop.shopId])).rows;
    expect(kinds).toEqual([
      { kind: 'file_attached', entity_type: 'order_copy' },
      { kind: 'order_copy_job_created', entity_type: 'job' },
    ]);
  });

  it('S2 rule: a karigar cannot send an order copy', async () => {
    const s = await newJobShop(h);
    expect(await send(s, {}, { session: s.karigar })).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });
});
