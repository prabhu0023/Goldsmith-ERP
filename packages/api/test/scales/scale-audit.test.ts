/** Every scale change is audited in its own transaction, and the owner reads the entries (EP-14-S12). */
import { AUDIT_ACTIONS } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { SERVER_NOW } from '../support/api-harness.js';
import { scaleAudit, scaleCount, scaleRow, type ScaleHarness, startScaleHarness } from './scale-test-helpers.js';
const AUDIT_OWNER_ONLY = { status: 403, body: { code: 'forbidden', message: 'Only the owner can read the security log.' } };
describeDb('scale audit entries (EP-14-S12)', () => {
  let h: ScaleHarness;
  let ticks = 0;
  beforeAll(async () => {
    // Each call is a minute later, so the log has an order to sort by.
    h = await startScaleHarness({ clock: { now: () => new Date(SERVER_NOW.getTime() + ++ticks * 60_000) } });
  });
  afterAll(async () => {
    await h?.close();
  });
  const failAuditOf = async (kind: string, fn: () => Promise<void>) => {
    await h.pool.query(
      `create or replace function ep14_test_fail_audit() returns trigger language plpgsql as $$
       begin
         if new.shop_id = '${h.shop.shopId}' and new.kind = '${kind}' then raise exception 'audit write failed'; end if;
         return new;
       end; $$`,
    );
    await h.pool.query('create trigger ep14_test_fail_audit before insert on audit_entries for each row execute function ep14_test_fail_audit()');
    try {
      await fn();
    } finally {
      await h.pool.query('drop trigger ep14_test_fail_audit on audit_entries');
      await h.pool.query('drop function ep14_test_fail_audit()');
    }
  };
  it('the five kinds are audit actions (the database check holds the same list: db/audit.test.ts)', () => {
    for (const kind of ['scale_added', 'scale_edited', 'scale_retired', 'scale_reactivated', 'scale_assigned']) {
      expect(AUDIT_ACTIONS).toContain(kind);
    }
  });
  it('AC3: add, edit, retire and reactivate each write one entry of their kind', async () => {
    const code = (await h.asOwner('createScale', { name: 'Trail balance', readability: '0.001', capacity: '200' })).body.id as string;
    await h.asOwner('updateScale', { scaleId: code, version: 1, name: 'Trail balance', readability: '0.01', capacity: '200' });
    await h.asOwner('updateScaleStatus', { scaleId: code, version: 2, status: 'retired' });
    await h.asOwner('updateScaleStatus', { scaleId: code, version: 3, status: 'active' });
    expect((await scaleAudit(h, code)).map((e) => e.kind).sort()).toEqual(['scale_added', 'scale_edited', 'scale_reactivated', 'scale_retired']);
  });
  it('AC4: when the audit write fails the scale is not created and nothing is stored', async () => {
    const before = await scaleCount(h);
    await failAuditOf('scale_added', async () => {
      const res = await h.asOwner('createScale', { name: 'Rollback balance', readability: '0.001', capacity: '200' });
      expect(res.status).toBe(500);
    });
    expect(await scaleCount(h)).toBe(before);
  });
  it('AC4: when the audit write fails an edit and a retire are not saved either', async () => {
    const code = (await h.asOwner('createScale', { name: 'Rollback edit', readability: '0.001', capacity: '200' })).body.id as string;
    await failAuditOf('scale_edited', async () => {
      const res = await h.asOwner('updateScale', { scaleId: code, version: 1, name: 'Changed', readability: '0.001', capacity: '200' });
      expect(res.status).toBe(500);
    });
    await failAuditOf('scale_retired', async () => {
      expect((await h.asOwner('updateScaleStatus', { scaleId: code, version: 1, status: 'retired' })).status).toBe(500);
    });
    expect(await scaleRow(h, code)).toMatchObject({ name: 'Rollback edit', status: 'active', version: 1, retired_at: null });
    expect((await scaleAudit(h, code)).map((e) => e.kind)).toEqual(['scale_added']);
  });
  it('AC6: the owner filters the security log by the scale and sees its entries newest first; staff get forbidden', async () => {
    const code = (await h.asOwner('createScale', { name: 'Log balance', readability: '0.001', capacity: '200' })).body.id as string;
    await h.asOwner('updateScale', { scaleId: code, version: 1, name: 'Log balance 2', readability: '0.001', capacity: '200' });
    await h.asOwner('updateScaleStatus', { scaleId: code, version: 2, status: 'retired' });
    const res = await h.asOwner('listAuditEntries', { entity: code });
    expect(res.status).toBe(200);
    const items = res.body.items as Array<{ kind: string; entityType: string; entityId: string; actorName: string }>;
    expect(items.map((i) => i.kind)).toEqual(['scale_retired', 'scale_edited', 'scale_added']);
    expect(items.every((i) => i.entityType === 'scale' && i.entityId === code && i.actorName === 'Sanjay Seth')).toBe(true);
    expect(await h.call('listAuditEntries', { entity: code }, { session: h.session })).toEqual(AUDIT_OWNER_ONLY);
    expect(await h.call('readAuditEntry', { id: '00000000-0000-4000-8000-000000000000' }, { session: h.session })).toEqual(AUDIT_OWNER_ONLY);
  });
});
