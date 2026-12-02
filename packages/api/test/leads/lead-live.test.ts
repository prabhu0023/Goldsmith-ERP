/**
 * Live lead events (EP-28-S13 AC1, AC5 karigar half): each lead change writes one
 * "Lead arrived / passed its SLA" outbox row for staff and owner, with no phone, and a karigar
 * receiver gets none. Delivery, reconnect and catch-up by sequence number are the EP-07 / EP-08
 * channel (test/live/live-bridge.test.ts and the live tests there).
 */
import { roleChannel, userChannel } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { LiveRow } from '../../src/live/publisher.js';
import { prepareFilter } from '../../src/live/receiver-filter.js';
import { describeDb } from '../db/db-test-helpers.js';
import { newUser, SERVER_NOW } from '../support/api-harness.js';
import { type LeadsHarness, leadAlerts, leadRow, startLeadsHarness } from './lead-test-helpers.js';
describeDb('live lead events (EP-28-S13)', () => {
  let h: LeadsHarness;
  beforeAll(async () => {
    h = await startLeadsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  it('S13 AC1: creating a lead writes one lead.alert for staff and owner, phase arrived, with no phone or name', async () => {
    const res = await h.asStaff('createLead', {
      customerName: 'Mrs Nair',
      phone: '+91 98401 55505',
      items: [{ name: 'Polki Choker', qty: 1 }],
    });
    const code = res.body.id as string;
    const alerts = await leadAlerts(h, code);
    expect(alerts).toEqual([
      {
        topic: 'lead.alert',
        payload: { phase: 'arrived', state: 'opened', source: 'counter', slaPhase: 'running' },
        entity_type: 'lead',
        entity_id: code,
        entity_version: (await leadRow(h, code))?.version,
        audience: { channels: [roleChannel('staff'), roleChannel('owner')] },
        created_at: SERVER_NOW,
      },
    ]);
    const text = JSON.stringify(alerts);
    for (const personal of ['98401', '9840155505', 'Mrs Nair']) expect(text).not.toContain(personal);
  });
  it('S13 AC1, S10, S11: start and lost each write one more lead.alert carrying the new version', async () => {
    const code = (await h.asStaff('createLead', { customerName: 'Walk-in', items: [{ name: 'Ring', qty: 1 }] })).body.id as string;
    await h.asStaff('startWorkingLead', { leadId: code });
    await h.asStaff('markLeadLost', { leadId: code, reason: 'bought elsewhere' });
    const alerts = await leadAlerts(h, code);
    expect(alerts.map((a) => [a.entity_version, a.payload])).toEqual([
      [1, { phase: 'arrived', state: 'opened', source: 'counter', slaPhase: 'running' }],
      [2, { state: 'being_worked', source: 'counter', slaPhase: 'met' }],
      [3, { state: 'lost', source: 'counter', slaPhase: 'met' }],
    ]);
  });
  it('S13 AC5: a karigar receiver gets no lead event, even on a staff channel; staff and owner do', async () => {
    const code = (await h.asStaff('createLead', { customerName: 'Walk-in', items: [{ name: 'Ring', qty: 1 }] })).body.id as string;
    const [alert] = await h.pool.query<{ id: string; entity_version: number }>(
      `select id, entity_version from outbox_events where shop_id = $1 and topic = 'lead.alert' and entity_id = $2`,
      [h.shop.shopId, code],
    ).then((r) => r.rows);
    const row: LiveRow = {
      id: alert.id,
      shopId: h.shop.shopId,
      topic: 'lead.alert',
      seq: 1,
      entityType: 'lead',
      entityId: code,
      entityVersion: alert.entity_version,
      audience: { channels: [roleChannel('staff'), roleChannel('owner')] },
      createdAt: SERVER_NOW,
      publishedAt: SERVER_NOW,
    };
    const vijay = await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' });
    const karigar = { userId: vijay, channels: new Set([roleChannel('karigar'), roleChannel('staff'), userChannel(vijay)]) };
    const staff = { userId: h.deepakId, channels: new Set([roleChannel('staff'), userChannel(h.deepakId)]) };
    const owner = { userId: h.ownerId, channels: new Set([roleChannel('owner'), userChannel(h.ownerId)]) };
    const filter = await prepareFilter(h.pool, h.shop.shopId, [row], [karigar, staff, owner]);
    expect(filter.may(karigar, row)).toBe(false);
    expect(filter.may(staff, row)).toBe(true);
    expect(filter.may(owner, row)).toBe(true);
  });
});
