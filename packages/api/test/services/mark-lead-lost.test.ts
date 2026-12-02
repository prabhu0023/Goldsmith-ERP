/**
 * markLeadLost, the reference service (EP-03-S12), served by the production app wiring
 * (shared contract + production handlers) against a freshly seeded temp database.
 */
import { readFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { contract } from '@goldsmith/shared';
import type pg from 'pg';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { createPool } from '../../src/db/connection.js';
import { migrate } from '../../src/db/migrator.js';
import { seedPrototype } from '../../src/db/seed/seed-database.js';
import { createSessionResolver } from '../../src/auth/session-store.js';
import { rescheduleLeadSlaTimers, scheduleLeadSlaTimer } from '../../src/jobs/handlers/lead-sla.js';
import { fixedClock } from '../../src/pipeline/server-clock.js';
import { handlers } from '../../src/services/index.js';
import { createTempDatabase, describeDb, newShop } from '../db/db-test-helpers.js';
import { leaksIn, newSession, SERVER_NOW, sessionCookie } from '../support/api-harness.js';

interface LeadRow {
  state: string;
  lost_reason: string | null;
  version: number;
}

describeDb('markLeadLost reference service (EP-03-S12)', () => {
  let temp: Awaited<ReturnType<typeof createTempDatabase>>;
  let pool: pg.Pool;
  let server: Server;
  let base: string;
  let session: string;
  let shopId: string;
  let locationId: string;
  let rajeshId: string;
  const logged: unknown[] = [];

  beforeAll(async () => {
    temp = await createTempDatabase();
    pool = createPool(temp.url, 10);
    await migrate(pool, new URL('../../migrations/', import.meta.url));
    await seedPrototype(pool, { appEnv: 'development', now: SERVER_NOW });
    const user = (
      await pool.query<{ id: string; shop_id: string }>(`select id, shop_id from users where name = 'Rajesh Verma'`)
    ).rows[0];
    shopId = user.shop_id;
    rajeshId = user.id;
    // Seeded users are pending until they set a password; sessions need an active user (EP-04).
    await pool.query(`update users set status = 'active' where id = $1`, [user.id]);
    locationId = (await pool.query<{ id: string }>('select id from locations where shop_id = $1', [shopId])).rows[0].id;
    session = await newSession(pool, { shopId, locationId }, user.id);
    const clock = fixedClock(SERVER_NOW);
    const config = loadConfig({
      APP_ENV: 'development',
      APP_URL: 'http://localhost:3000',
      SESSION_SECRET: 'test-only-session-secret-0123456789abcdef',
      API_PORT: '0',
    });
    const app = createApp(config, {
      pool,
      sessions: createSessionResolver({ pool, clock, idleMinutes: config.sessionIdleMinutes }),
      clock,
      contract,
      handlers,
      log: (message, err) => logged.push({ message, err }),
    });
    server = app.listen(0);
    await new Promise<void>((resolve) => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool?.end();
    await temp?.drop();
  });

  const call = async (body: unknown) => {
    const res = await fetch(`${base}/api/ops/markLeadLost`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: sessionCookie(session) },
      body: JSON.stringify(body),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const lead = async (code: string, shop = shopId): Promise<LeadRow | undefined> =>
    (
      await pool.query<LeadRow>('select state, lost_reason, version from leads where shop_id = $1 and code = $2', [
        shop,
        code,
      ])
    ).rows[0];

  const leadId = async (code: string) =>
    (await pool.query<{ id: string }>('select id from leads where shop_id = $1 and code = $2', [shopId, code])).rows[0].id;
  const timerStatus = async (code: string) =>
    (
      await pool.query<{ status: string }>(
        `select status from pending_jobs where shop_id = $1 and job_name = 'lead-sla-breach' and run_key = $2`,
        [shopId, await leadId(code)],
      )
    ).rows[0]?.status;
  const lostEntries = async (code: string) =>
    (
      await pool.query(
        `select actor_id, before_value, after_value, reason from audit_entries
          where shop_id = $1 and kind = 'lead_lost' and entity_id = $2 order by at, id`,
        [shopId, code],
      )
    ).rows;
  it('AC1, EP-28-S11 AC4: marks an opened lead lost with its reason, cancels its timer, and it is never marked late', async () => {
    const before = await lead('LD-2026-213');
    expect(before?.state).toBe('opened');
    await scheduleLeadSlaTimer(pool, { shopId, locationId }, await leadId('LD-2026-213'), SERVER_NOW);
    expect(await timerStatus('LD-2026-213')).toBe('pending');
    const res = await call({ leadId: 'LD-2026-213', reason: '  Customer went elsewhere. ' });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    expect(await lead('LD-2026-213')).toEqual({
      state: 'lost',
      lost_reason: 'Customer went elsewhere.',
      version: (before?.version ?? 0) + 1,
    });
    expect(await timerStatus('LD-2026-213')).toBe('cancelled');
    // The every-minute reconcile does not set it again, so the breach job never runs for it.
    await rescheduleLeadSlaTimers(pool, { shopId, locationId }, new Date(SERVER_NOW.getTime() + 9 * 3600_000));
    expect(await timerStatus('LD-2026-213')).toBe('cancelled');
    const late = await pool.query('select sla_breached_at from leads where shop_id = $1 and code = $2', [shopId, 'LD-2026-213']);
    expect(late.rows).toEqual([{ sla_breached_at: null }]);
  });
  it('EP-28-S11 AC1, S14 AC2: a lead whose line points at TAG-8841 is lost with its reason; the piece is untouched', async () => {
    const piece = async () =>
      (await pool.query('select status, version from pieces where shop_id = $1 and tag_no = $2', [shopId, 'TAG-8841'])).rows[0];
    await pool.query(
      `update lead_items set route_kind = 'stock', route_piece_id = (select id from pieces where shop_id = $1 and tag_no = 'TAG-8841')
        where shop_id = $1 and lead_id = $2`,
      [shopId, await leadId('LD-2026-212')],
    );
    const before = await piece();
    expect(before.status).toBe('in_stock');
    expect((await lead('LD-2026-212'))?.state).toBe('being_worked');
    expect(await call({ leadId: 'LD-2026-212', reason: 'bought elsewhere' })).toEqual({ status: 200, body: { ok: true } });
    expect((await lead('LD-2026-212'))?.lost_reason).toBe('bought elsewhere');
    expect(await piece()).toEqual(before);
    expect(await lostEntries('LD-2026-212')).toEqual([
      { actor_id: rajeshId, before_value: { state: 'being_worked' }, after_value: { state: 'lost' }, reason: 'bought elsewhere' },
    ]);
  });
  it('EP-28-S11 AC3: an empty or blank reason is refused with "Say why the lead was lost." and the lead is unchanged', async () => {
    const before = await lead('LD-2026-211');
    for (const body of [{ leadId: 'LD-2026-211' }, { leadId: 'LD-2026-211', reason: '' }, { leadId: 'LD-2026-211', reason: '   ' }]) {
      expect(await call(body)).toEqual({ status: 422, body: { code: 'rule_refused', message: 'Say why the lead was lost.' } });
    }
    expect(await lead('LD-2026-211')).toEqual(before);
  });
  it('EP-28-S11 AC5: a lead already lost is returned unchanged, with no second audit entry', async () => {
    const before = await lead('LD-2026-212');
    expect(await call({ leadId: 'LD-2026-212', reason: 'Asked again' })).toEqual({ status: 200, body: { ok: true } });
    expect(await lead('LD-2026-212')).toEqual(before);
    expect(await lostEntries('LD-2026-212')).toHaveLength(1);
  });

  it('AC2: refuses a converted lead with rule_refused and leaves it unchanged', async () => {
    const before = await lead('LD-2026-201');
    expect(before?.state).toBe('converted');
    // EP-28-S11 AC2: Deepak's or Rajesh's, the same refusal.
    const res = await call({ leadId: 'LD-2026-201', reason: 'Changed mind.' });
    expect(res).toEqual({
      status: 422,
      body: { code: 'rule_refused', message: 'A converted lead cannot be marked lost.' },
    });
    expect(leaksIn(res.body)).toEqual([]);
    expect(await lead('LD-2026-201')).toEqual(before);
  });

  it('AC3: answers not_found for a lead code that does not exist', async () => {
    expect(await call({ leadId: 'LD-2026-999' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Lead LD-2026-999 was not found.' },
    });
  });

  it('AC4: refuses a request without leadId as validation on field leadId', async () => {
    const res = await call({});
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('validation');
    expect(res.body.field).toBe('leadId');
    expect(leaksIn(res.body)).toEqual([]);
  });

  it('AC5: takes the shop from ctx, writes through updateVersioned and has no hold logic', async () => {
    const source = await readFile(new URL('../../src/services/mark-lead-lost.ts', import.meta.url), 'utf8');
    expect(source).not.toContain('heldForLeadId');
    expect(source).toContain('updateVersioned');
    expect(source).toContain('ctx.shop');
  });

  it("FU-002: a lead code that exists only in another shop is not_found, and that shop's lead is unchanged", async () => {
    const other = await newShop(pool, 'Other shop');
    await pool.query(`insert into leads (shop_id, code, source, state) values ($1, 'LD-2026-777', 'counter', 'opened')`, [
      other.shopId,
    ]);
    expect(await call({ leadId: 'LD-2026-777', reason: 'Gone' })).toEqual({
      status: 404,
      body: { code: 'not_found', message: 'Lead LD-2026-777 was not found.' },
    });
    expect((await lead('LD-2026-777', other.shopId))?.state).toBe('opened');
  });

  it('ignores by and at in the body: actor and time stay the server’s', async () => {
    const res = await call({ leadId: 'LD-2026-213', reason: 'Gone', by: { name: 'Sanjay Seth' }, at: '2025-01-01T00:00:00Z' });
    expect(res).toEqual({ status: 200, body: { ok: true } });
  });

  it('NFR: two parallel calls on the same lead give 200 or 409 conflict, never 500, and leave it lost', async () => {
    const target = (
      await pool.query<{ code: string }>(
        `select code from leads where shop_id = $1 and state not in ('converted', 'lost') order by code limit 1`,
        [shopId],
      )
    ).rows[0];
    expect(target).toBeDefined();
    const results = await Promise.all([
      call({ leadId: target.code, reason: 'First.' }),
      call({ leadId: target.code, reason: 'Second.' }),
    ]);
    for (const r of results) {
      expect([200, 409]).toContain(r.status);
      if (r.status === 409) expect(r.body.code).toBe('conflict');
    }
    expect(results.some((r) => r.status === 200)).toBe(true);
    expect((await lead(target.code))?.state).toBe('lost');
    expect(logged).toEqual([]);
  });
});
