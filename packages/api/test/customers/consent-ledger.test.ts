/** The consent ledger and List Consent history (EP-39-S1), consent at the counter and on the add form (EP-39-S4). */
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { columnsOf, createTempDatabase, describeDb, expectPgError, newShop } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import {
  addCustomer,
  auditCount,
  type CustomersHarness,
  customerAudit,
  customerRow,
  MEERA,
  startCustomersHarness,
} from './customer-test-helpers.js';

const MIGRATIONS = fileURLToPath(new URL('../../migrations/', import.meta.url));
const LEDGER_MIGRATION = '20261201T1905_ep39_consent_ledger.sql';

interface LedgerRow {
  kind: string;
  source: string;
  channel: string;
  recorded_by: string | null;
  evidence_ref: string | null;
  at: Date;
}

// Fixture codes stay at or below CU-108; createCustomer numbers after the highest code it finds.
describeDb('consent ledger (EP-39-S1, S4)', () => {
  let h: CustomersHarness;
  beforeAll(async () => {
    h = await startCustomersHarness();
  });
  afterAll(async () => {
    await h?.close();
  });

  const ledger = async (customerId: string): Promise<LedgerRow[]> =>
    (
      await h.pool.query<LedgerRow>(
        `select kind, source, channel, recorded_by, evidence_ref, at from consent_events
          where shop_id = $1 and customer_id = $2 order by at, seq`,
        [h.shop.shopId, customerId],
      )
    ).rows;
  const addEvent = (customerId: string, values: { kind: string; source: string; at: string; recordedBy?: string | null; evidenceRef?: string | null; channel?: string }) =>
    h.pool.query(
      `insert into consent_events (shop_id, customer_id, kind, source, recorded_by, at, evidence_ref, channel)
       values ($1, $2, $3, $4, $5, $6, $7, coalesce($8, 'whatsapp'))`,
      [h.shop.shopId, customerId, values.kind, values.source, values.recordedBy ?? null, values.at, values.evidenceRef ?? null, values.channel ?? null],
    );
  const history = (customerId: string, body: Record<string, unknown> = {}) =>
    h.asStaff('listConsentHistory', { customerId, ...body });

  it('S1 AC1: consent_events has channel (whatsapp only) and a nullable evidence_ref beside the EP-17 columns', async () => {
    const cols = await columnsOf(h.pool, 'consent_events');
    expect(cols.channel).toMatchObject({ type: 'text', nullable: false });
    expect(cols.evidence_ref).toMatchObject({ type: 'text', nullable: true });
    for (const name of ['customer_id', 'kind', 'source', 'recorded_by', 'at']) expect(cols[name], name).toBeDefined();
    expect(cols.at).toMatchObject({ type: 'timestamp with time zone' });
    const c = await addCustomer(h, { code: 'CU-101', name: 'Channel Check', phone: '+919800000301' });
    await expectPgError(addEvent(c.id, { kind: 'opt_in', source: 'counter', at: SERVER_NOW.toISOString(), channel: 'sms' }), '23514');
    await addEvent(c.id, { kind: 'opt_in', source: 'counter', at: SERVER_NOW.toISOString() });
    expect(await ledger(c.id)).toMatchObject([{ channel: 'whatsapp', evidence_ref: null }]);
  });

  it('S1: one evidence reference holds one entry per shop', async () => {
    const c = await addCustomer(h, { code: 'CU-102', name: 'Evidence Twice', phone: '+919800000302', optedIn: true });
    await addEvent(c.id, { kind: 'opt_out', source: 'whatsapp_reply', at: SERVER_NOW.toISOString(), evidenceRef: 'wamid.TWICE' });
    await expectPgError(
      addEvent(c.id, { kind: 'opt_out', source: 'whatsapp_reply', at: SERVER_NOW.toISOString(), evidenceRef: 'wamid.TWICE' }),
      '23505',
    );
    expect(await ledger(c.id)).toHaveLength(1);
  });

  it('S1 AC2: rows written before the migration get channel whatsapp and a null evidence_ref, and none is deleted', async () => {
    const db = await createTempDatabase();
    const pool = createPool(db.url, 2);
    const before = mkdtempSync(join(tmpdir(), 'gs-ledger-'));
    try {
      for (const file of readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql') && f < LEDGER_MIGRATION)) {
        copyFileSync(join(MIGRATIONS, file), join(before, file));
      }
      await migrate(pool, before);
      const { shopId } = await newShop(pool);
      const customer = await pool.query<{ id: string }>(
        `insert into customers (shop_id, code, name, phone, customer_group, opted_in) values ($1, 'CU-001', 'Old Entry', null, 'Regular', true) returning id`,
        [shopId],
      );
      await pool.query(
        `insert into consent_events (shop_id, customer_id, kind, source) values ($1, $2, 'opt_in', 'import'), ($1, $2, 'opt_out', 'counter'), ($1, $2, 'opt_in', 'form')`,
        [shopId, customer.rows[0].id],
      );
      await migrate(pool, MIGRATIONS);
      const { rows } = await pool.query('select channel, evidence_ref from consent_events where shop_id = $1', [shopId]);
      expect(rows).toEqual([
        { channel: 'whatsapp', evidence_ref: null },
        { channel: 'whatsapp', evidence_ref: null },
        { channel: 'whatsapp', evidence_ref: null },
      ]);
      await expectPgError(pool.query('delete from consent_events where shop_id = $1', [shopId]), 'P0001');
    } finally {
      await pool.end();
      await db.drop();
      rmSync(before, { recursive: true, force: true });
    }
  });

  it('S1 AC3: Meera Iyer\'s form and WhatsApp reply entries come back newest first with source, recorder, shop time and evidence', async () => {
    const meera = await addCustomer(h, { code: 'CU-103', name: 'Meera Iyer', phone: '+919884021107' });
    await addEvent(meera.id, { kind: 'opt_in', source: 'form', at: '2026-11-20T10:02:00+05:30', recordedBy: h.userId });
    await addEvent(meera.id, { kind: 'opt_out', source: 'whatsapp_reply', at: '2026-11-20T16:40:00+05:30', evidenceRef: 'wamid.MEERA-STOP-1' });
    const res = await history(meera.code);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      ok: true,
      items: [
        {
          kind: 'opt_out',
          source: 'whatsapp_reply',
          channel: 'whatsapp',
          at: '2026-11-20T11:10:00.000Z',
          atLocal: '2026-11-20T16:40:00.000+05:30',
          recordedBy: null,
          evidenceRef: 'wamid.MEERA-STOP-1',
        },
        {
          kind: 'opt_in',
          source: 'form',
          channel: 'whatsapp',
          at: '2026-11-20T04:32:00.000Z',
          atLocal: '2026-11-20T10:02:00.000+05:30',
          recordedBy: 'Rajesh Verma',
          evidenceRef: null,
        },
      ],
      nextCursor: null,
      pageSize: 50,
    });
    const read = await h.asStaff('readCustomer', { customerId: meera.code });
    expect((read.body.customer as { consent: unknown[] }).consent).toEqual((res.body.items as unknown[]));
  });

  it('S1: the history pages by cursor without repeating or skipping an entry', async () => {
    const c = await addCustomer(h, { code: 'CU-104', name: 'Paged History', phone: '+919800000303' });
    for (const [i, at] of ['2026-11-01T10:00:00Z', '2026-11-02T10:00:00Z', '2026-11-02T10:00:00Z'].entries()) {
      await addEvent(c.id, { kind: i % 2 === 0 ? 'opt_in' : 'opt_out', source: 'counter', at });
    }
    const first = await history(c.code, { pageSize: 2 });
    expect((first.body.items as Array<{ kind: string }>).map((e) => e.kind)).toEqual(['opt_in', 'opt_out']);
    const second = await history(c.code, { pageSize: 2, cursor: first.body.nextCursor });
    expect((second.body.items as Array<{ kind: string; at: string }>).map((e) => [e.kind, e.at])).toEqual([
      ['opt_in', '2026-11-01T10:00:00.000Z'],
    ]);
    expect(second.body.nextCursor).toBeNull();
    expect(await history(c.code, { cursor: 'not-a-cursor' })).toMatchObject({ status: 400, body: { code: 'validation', field: 'cursor' } });
  });

  it('S1 AC4: the current consent is the latest entry by time then order, also within one instant, and optedIn matches it', async () => {
    const c = await addCustomer(h, { code: 'CU-105', name: 'Same Second', phone: '+919800000304' });
    await h.asStaff('recordConsent', { customerId: c.code, kind: 'opt_in', source: 'counter' });
    await h.asStaff('recordConsent', { customerId: c.code, kind: 'opt_out', source: 'counter' });
    const rows = await ledger(c.id);
    expect(rows.map((r) => r.at.toISOString())).toEqual([SERVER_NOW.toISOString(), SERVER_NOW.toISOString()]);
    const res = await history(c.code);
    const latest = (res.body.items as Array<{ kind: string }>)[0];
    expect(latest.kind).toBe('opt_out');
    expect((await customerRow(h, c.code))?.opted_in).toBe(latest.kind === 'opt_in');
  });

  it('S1 AC5: a karigar is refused and gets no entries', async () => {
    const c = await addCustomer(h, { code: 'CU-106', name: 'Karigar Refused', phone: '+919800000305' });
    await addEvent(c.id, { kind: 'opt_in', source: 'counter', at: SERVER_NOW.toISOString() });
    const res = await h.call('listConsentHistory', { customerId: c.code }, { session: h.karigar });
    expect(res).toEqual({ status: 403, body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' } });
  });

  it('S1: the owner may read the history; an unknown or erased customer is not_found', async () => {
    const c = await addCustomer(h, { code: 'CU-107', name: 'Owner Reads', phone: '+919800000306' });
    expect((await h.asOwner('listConsentHistory', { customerId: c.code })).body).toMatchObject({ ok: true, items: [] });
    const erased = await addCustomer(h, { code: 'CU-108', name: 'Erased customer', phone: null, status: 'erased' });
    for (const code of ['CU-997', erased.code]) {
      expect((await history(code)).status, code).toBe(404);
      expect((await history(code)).body).toMatchObject({ code: 'not_found' });
    }
  });

  it('S4 AC1: adding a customer with "Send wishes on WhatsApp" on writes one opt_in entry from the form, by Rajesh, on WhatsApp', async () => {
    const res = await h.asStaff('createCustomer', { ...MEERA, phone: '98840 21199', optInSource: 'form' });
    expect(res.status).toBe(200);
    const row = await customerRow(h, res.body.id as string);
    expect(row?.opted_in).toBe(true);
    const rows = await ledger(row?.id as string);
    expect(rows).toEqual([
      { kind: 'opt_in', source: 'form', channel: 'whatsapp', recorded_by: h.userId, evidence_ref: null, at: SERVER_NOW },
    ]);
  });

  it('S4 AC2: with the control off no opt_in entry is written and the customer is not opted in', async () => {
    const res = await h.asStaff('createCustomer', { name: 'Wishes Off', phone: '98840 21198', group: 'Regular' });
    const row = await customerRow(h, res.body.id as string);
    expect(row?.opted_in).toBe(false);
    expect(await ledger(row?.id as string)).toEqual([]);
  });

  it('S4 AC3, AC4: an opt-out at the counter goes on top, a later consent adds an entry and the earlier ones stay', async () => {
    const created = await h.asStaff('createCustomer', { name: 'Meera Counter', phone: '98840 21197', group: 'VIP Bridal', optInSource: 'form' });
    const code = created.body.id as string;
    const out = await h.asStaff('recordConsent', { customerId: code, kind: 'opt_out', source: 'counter' });
    expect(out.body).toEqual({ ok: true, optedIn: false, recorded: true });
    let items = (await history(code)).body.items as Array<{ kind: string; source: string; recordedBy: string | null }>;
    expect(items[0]).toMatchObject({ kind: 'opt_out', source: 'counter', recordedBy: 'Rajesh Verma' });
    expect(await customerAudit(h, 'customer_opted_out', code)).toHaveLength(1);
    const back = await h.asStaff('recordConsent', { customerId: code, kind: 'opt_in', source: 'counter' });
    expect(back.body).toEqual({ ok: true, optedIn: true, recorded: true });
    items = (await history(code)).body.items as typeof items;
    expect(items.map((e) => [e.kind, e.source])).toEqual([
      ['opt_in', 'counter'],
      ['opt_out', 'counter'],
      ['opt_in', 'form'],
    ]);
    expect(await customerAudit(h, 'customer_consent_recorded', code)).toHaveLength(1);
  });

  it('S4 AC5: a karigar recording consent is refused and nothing is written', async () => {
    const c = await addCustomer(h, { code: 'CU-050', name: 'Karigar Consent', phone: '+919800000307' });
    const entries = await auditCount(h);
    const res = await h.call('recordConsent', { customerId: c.code, kind: 'opt_in', source: 'counter' }, { session: h.karigar });
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'forbidden' });
    expect(await ledger(c.id)).toEqual([]);
    expect((await customerRow(h, c.code))?.opted_in).toBe(false);
    expect(await auditCount(h)).toBe(entries);
  });
});
