/**
 * Reopen a broadcast (EP-34-S10 AC1, AC4, S11 AC5, S7 AC5): `readLatestBroadcast` answers the code of
 * the shop's newest broadcast that is not a draft, and `readBroadcastDraft` answers the scheduled
 * time while it is scheduled, so the screen can show the time and Cancel, or the counts, after a reload.
 */
import { expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addGroup, type BroadcastClockHarness, startBroadcastClockHarness, storeBroadcastTemplates } from './broadcast-test-helpers.js';
const SIX_PM = '2026-03-14T12:30:00.000Z';
async function withShop(fn: (h: BroadcastClockHarness) => Promise<void>): Promise<void> {
  const h = await startBroadcastClockHarness();
  try {
    await storeBroadcastTemplates(h, 'approved', h.fake);
    await fn(h);
  } finally {
    await h.close();
  }
}
const draftOf = async (h: BroadcastClockHarness) => (await h.asStaff('createBroadcastDraft', { audience: 'VIP Bridal', templateId: 'new' })).body.id as string;
describeDb('Reopen the latest broadcast (EP-34-S10, S11)', () => {
  it('answers null with no broadcast, and skips a draft', () =>
    withShop(async (h) => {
      expect(await h.asStaff('readLatestBroadcast', {})).toEqual({ status: 200, body: { ok: true, id: null } });
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      await draftOf(h);
      expect((await h.asStaff('readLatestBroadcast', {})).body).toEqual({ ok: true, id: null });
    }));
  it('answers the newest scheduled broadcast with its time, and the schedule is gone once cancelled', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      const first = await draftOf(h);
      expect((await h.asStaff('scheduleBroadcast', { broadcastId: first, version: 1, sendAt: '2026-03-14T18:00' })).status).toBe(200);
      const second = await draftOf(h);
      expect((await h.asStaff('scheduleBroadcast', { broadcastId: second, version: 1, sendAt: '2026-03-14T18:00' })).status).toBe(200);
      expect((await h.asStaff('readLatestBroadcast', {})).body).toEqual({ ok: true, id: second });
      expect((await h.asStaff('readBroadcastDraft', { broadcastId: second })).body).toMatchObject({ status: 'scheduled', scheduledFor: SIX_PM });
      expect((await h.asStaff('cancelScheduledBroadcast', { broadcastId: second })).status).toBe(200);
      expect((await h.asStaff('readBroadcastDraft', { broadcastId: second })).body).toMatchObject({ status: 'draft', scheduledFor: null });
      expect((await h.asStaff('readLatestBroadcast', {})).body).toEqual({ ok: true, id: first });
    }));
  it('a draft answers a null scheduledFor', () =>
    withShop(async (h) => {
      await addGroup(h, 'VIP Bridal', { optedIn: 3, notOptedIn: 0 });
      const id = await draftOf(h);
      expect((await h.asStaff('readBroadcastDraft', { broadcastId: id })).body).toMatchObject({ status: 'draft', scheduledFor: null });
    }));
});
