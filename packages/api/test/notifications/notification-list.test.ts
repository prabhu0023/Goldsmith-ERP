/**
 * The in-app list (EP-11-S10, S11) and the owner's delivery status read (S13 AC5), over HTTP with
 * the production contract, handlers and permission check: listMyNotifications,
 * markNotificationRead and readNotificationDelivery.
 */
import type { TemplateVariables } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadShopContext, type ShopContext } from '../../src/db/shop-context.js';
import { createNotifications } from '../../src/notifications/notification-store.js';
import { describeDb } from '../db/db-test-helpers.js';
import { startLiveHarness } from '../live/live-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { inTx } from './notify-test-helpers.js';

const LATE = { leadTitle: 'Sharma wedding enquiry', leadId: 'LD-2026-213', slaHours: 8 };
const VARS: Record<string, TemplateVariables> = {
  parcel_mismatch: { batchId: 'BATCH-2026-044', karigarName: 'Mahesh Soni', shortMg: 1380, actualG: 4471620, expectedG: 4473000 },
  edit_proposed: { proposerName: 'Rajesh Verma', field: 'gross weight', tagNo: 'TAG-8841', before: '48.6500 g', after: '48.6100 g' },
  scrap_requested: { requestedByName: 'Deepak Rao', tagNo: 'TAG-7001' },
  job_stopped: { karigarName: 'Vijay Kumar', jobId: 'MO-2026-118', note: 'Stone setting cracked' },
  lead_late: LATE,
  job_overdue: { karigarName: 'Mahesh Soni', jobId: 'MO-2026-120', overdueDays: 3 },
  lead_new: { leadTitle: 'Gold chain enquiry', leadId: 'LD-2026-220' },
  job_status_changed: { jobId: 'MO-2026-119', pieceName: 'Gold bangle', status: 'ready' },
};
const ENTITY: Record<string, string> = {
  parcel_mismatch: 'parcel',
  edit_proposed: 'piece_edit',
  scrap_requested: 'piece',
  job_stopped: 'karigar_job',
  lead_late: 'lead',
  job_overdue: 'karigar_job',
  lead_new: 'lead',
  job_status_changed: 'karigar_job',
};

describeDb('EP-11-S10, S11, S13 AC5 the in-app list', () => {
  let h: UsersHarness;
  let ctx: ShopContext;
  let n = 0;
  let karigar: string;
  let at = Date.parse('2026-11-21T08:00:00Z');
  /** One second after the last notice. */
  const nextAt = (): Date => {
    at += 1000;
    return new Date(at);
  };

  beforeAll(async () => {
    h = await startUsersHarness();
    ctx = await loadShopContext(h.pool, h.shop.shopId);
    karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' }));
  });
  afterAll(async () => {
    await h?.close();
  });

  /** One notice of `kind` for `userId`, a second later than the last. */
  const notify = (userId: string, kind: string) =>
    inTx(h.pool, (tx) =>
      createNotifications(tx, ctx, {
        sourceKey: `evt-list-${++n}`,
        sourceEventName: 'test',
        kind,
        entityType: ENTITY[kind],
        entityId: String(VARS[kind].batchId ?? VARS[kind].tagNo ?? VARS[kind].jobId ?? VARS[kind].leadId),
        variables: VARS[kind],
        recipients: [userId],
        at: nextAt(),
      }),
    );
  const list = (session: string, body: Record<string, unknown> = {}) => h.call('listMyNotifications', body, { session });

  describe('S10', () => {
    it('AC1: Rajesh gets only his own rows, newest first, 50 a page with a cursor, unread count 3', async () => {
      for (let i = 0; i < 3; i++) await notify(h.userId, 'lead_late');
      await notify(h.ownerId, 'lead_late');
      const res = await list(h.session);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ ok: true, pageSize: 50, nextCursor: null, unreadCount: 3, groups: null });
      const items = res.body.items as Array<{ id: string; text: string; createdAt: string; route: string | null; readAt: null }>;
      expect(items).toHaveLength(3);
      expect(items.map((i) => i.createdAt)).toEqual([...items.map((i) => i.createdAt)].sort().reverse());
      expect(items[0]).toMatchObject({
        text: 'Sharma wedding enquiry (LD-2026-213) passed its 8-hour timer',
        group: 'late',
        entityType: 'lead',
        route: 'leads',
        readAt: null,
      });
      const first = await list(h.session, { pageSize: 2 });
      expect((first.body.items as unknown[]).length).toBe(2);
      const second = await list(h.session, { pageSize: 2, cursor: first.body.nextCursor });
      expect((second.body.items as Array<{ id: string }>).map((i) => i.id)).toEqual([items[2].id]);
    });

    it('a notice about a memo on approval opens the approval-memo route, for staff and for the owner', async () => {
      for (const [userId, session] of [
        [h.userId, h.session],
        [h.ownerId, h.owner],
      ] as const) {
        await inTx(h.pool, (tx) =>
          createNotifications(tx, ctx, {
            sourceKey: `evt-approval-${++n}`,
            sourceEventName: 'test',
            kind: 'approval_overdue',
            entityType: 'approval',
            entityId: 'APR-2026-001',
            variables: { memoId: 'APR-2026-001', pieceCount: 2, dueDate: '20 Nov 2026' },
            recipients: [userId],
            at: nextAt(),
          }),
        );
        const res = await list(session);
        const item = (res.body.items as Array<{ kind: string; route: string | null; entityType: string | null }>).find((i) => i.kind === 'approval_overdue');
        expect(item).toMatchObject({ entityType: 'approval', route: 'approval-memo' });
      }
    });
    it('validation: a page size of 0 or a bad cursor is refused', async () => {
      expect((await list(h.session, { pageSize: 0 })).status).toBe(400);
      const bad = await list(h.session, { cursor: 'not-a-cursor' });
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('validation');
    });

    it('AC3 (one device) and the one-way rule: marking read sets status read and read at; marking again changes nothing', async () => {
      const [mine] = await notify(h.userId, 'lead_late');
      const res = await h.call('markNotificationRead', { id: mine.code }, { session: h.session });
      expect(res).toEqual({ status: 200, body: { ok: true } });
      const row = async () =>
        (await h.pool.query('select status, read_at, version from notifications where id = $1', [mine.id])).rows[0];
      const after = await row();
      expect(after.status).toBe('read');
      expect(after.read_at).not.toBeNull();
      expect((await h.call('markNotificationRead', { id: mine.code }, { session: h.session })).status).toBe(200);
      expect(await row()).toEqual(after);
    });

    it("AC4: marking Sanjay Seth's notice answers not_found and changes nothing", async () => {
      const [his] = await notify(h.ownerId, 'lead_late');
      const res = await h.call('markNotificationRead', { id: his.code }, { session: h.session });
      expect(res.status).toBe(404);
      expect(res.body.code).toBe('not_found');
      const { rows } = await h.pool.query('select status, read_at from notifications where id = $1', [his.id]);
      expect(rows[0]).toEqual({ status: 'queued', read_at: null });
    });
  });

  describe('S11', () => {
    it('AC1 to AC4: the owner sees four groups with counts; late is told by the clock; info has no actions', async () => {
      const owner = await startUsersHarness();
      const octx = await loadShopContext(owner.pool, owner.shop.shopId);
      try {
        const kinds = [
          'parcel_mismatch',
          'edit_proposed',
          'edit_proposed',
          'scrap_requested',
          'job_stopped',
          'lead_late',
          'lead_late',
          'job_overdue',
          'job_overdue',
          'lead_new',
          'job_status_changed',
        ];
        for (const kind of kinds) {
          await inTx(owner.pool, (tx) =>
            createNotifications(tx, octx, {
              sourceKey: `evt-group-${++n}`,
              sourceEventName: 'test',
              kind,
              entityType: ENTITY[kind],
              entityId: 'X',
              variables: VARS[kind],
              recipients: [owner.ownerId],
              at: nextAt(),
            }),
          );
        }
        const res = await owner.asOwner('listMyNotifications', { grouped: true });
        expect(res.status).toBe(200);
        const groups = res.body.groups as Array<{ group: string; count: number; unreadCount: number; toldBy: string | null; actions: boolean; items: Array<{ kind: string }> }>;
        expect(groups.map((g) => [g.group, g.count, g.unreadCount, g.toldBy, g.actions])).toEqual([
          ['signature', 4, 4, 'person', true],
          ['stopped', 1, 1, 'person', true],
          ['late', 4, 4, 'clock', true],
          ['info', 2, 2, null, false],
        ]);
        expect(groups[0].items.map((i) => i.kind).sort()).toEqual(['edit_proposed', 'edit_proposed', 'parcel_mismatch', 'scrap_requested']);
        expect(groups[1].items.map((i) => i.kind)).toEqual(['job_stopped']);
        // S5 AC4: an edit notice links to the edit on edit-apply.
        const edit = (res.body.items as Array<{ kind: string; route: string | null }>).find((i) => i.kind === 'edit_proposed');
        expect(edit?.route).toBe('edit-apply');
      } finally {
        await owner.close();
      }
    });

    it('AC5: a staff user asking for groups gets a flat list', async () => {
      const res = await list(h.session, { grouped: true });
      expect(res.status).toBe(200);
      expect(res.body.groups).toBeNull();
    });

    it('performance: 200 notices grouped return in under 200 ms', async () => {
      const owner = await startUsersHarness();
      const octx = await loadShopContext(owner.pool, owner.shop.shopId);
      try {
        const kinds = Object.keys(VARS);
        await inTx(owner.pool, async (tx) => {
          for (let i = 0; i < 200; i++) {
            const kind = kinds[i % kinds.length];
            await createNotifications(tx, octx, {
              sourceKey: `evt-perf-${i}`,
              sourceEventName: 'test',
              kind,
              entityType: ENTITY[kind],
              entityId: 'X',
              variables: VARS[kind],
              recipients: [owner.ownerId],
              at: new Date(Date.parse('2026-11-21T08:00:00Z') + i * 1000),
            });
          }
        });
        await owner.asOwner('listMyNotifications', { grouped: true, pageSize: 200 });
        const started = performance.now();
        const res = await owner.asOwner('listMyNotifications', { grouped: true, pageSize: 200 });
        const ms = performance.now() - started;
        expect(res.status).toBe(200);
        expect((res.body.items as unknown[]).length).toBe(200);
        expect(ms).toBeLessThan(200);
      } finally {
        await owner.close();
      }
    });
  });

  describe('S13 AC5', () => {
    it("the owner sees each channel's status of a notice; staff and karigar callers are forbidden", async () => {
      const rows = await notify(h.ownerId, 'parcel_mismatch');
      const app = rows.find((r) => r.channel === 'app');
      const res = await h.asOwner('readNotificationDelivery', { id: app?.code });
      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        ok: true,
        deliveries: [
          { channel: 'app', status: 'queued', sentAt: null, readAt: null, attempts: 0 },
          { channel: 'whatsapp', status: 'queued', sentAt: null, readAt: null, attempts: 0 },
        ],
      });
      for (const session of [h.session, karigar]) {
        const refused = await h.call('readNotificationDelivery', { id: app?.code }, { session });
        expect(refused.status).toBe(403);
        expect(refused.body).toEqual({ code: 'forbidden', message: 'Only the owner can see whether a message was delivered.' });
      }
      expect((await h.asOwner('readNotificationDelivery', { id: 'NT-2026-99999' })).body.code).toBe('not_found');
    });
  });

  it('a karigar lists only their own notices', async () => {
    const res = await list(karigar);
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });
});

describeDb('EP-11-S10 AC2, AC3 live on two devices', () => {
  it('a new notice and a read reach both of Rajesh\'s streams within about 1 second; the unread count follows', async () => {
    const h = await startLiveHarness();
    try {
      const rajesh = await h.user('Rajesh Verma', 'staff');
      const phone = await h.connect(rajesh.token);
      const desk = await h.connect(rajesh.token);
      const ctx = await loadShopContext(h.pool, h.shop.shopId);
      const add = (i: number) =>
        inTx(h.pool, (tx) =>
          createNotifications(tx, ctx, {
            sourceKey: `evt-live-${i}`,
            sourceEventName: 'test',
            kind: 'lead_late',
            entityType: 'lead',
            entityId: 'LD-2026-213',
            variables: LATE,
            recipients: [rajesh.id],
            at: h.clock.now(),
          }),
        );
      for (let i = 0; i < 3; i++) await add(i);
      const count = async () => (await h.call('listMyNotifications', {}, rajesh.token)).body.unreadCount;
      expect(await count()).toBe(3);
      const changes = (c: typeof phone) => c.events().filter((e) => e.name === 'Notification changed').length;
      await phone.waitFor(() => changes(phone) === 3, 1_000);
      const started = Date.now();
      const [fourth] = await add(3);
      await phone.waitFor(() => changes(phone) === 4, 1_000);
      expect(Date.now() - started).toBeLessThan(1_000);
      expect(await count()).toBe(4);
      expect((await h.call('markNotificationRead', { id: fourth.code }, rajesh.token)).status).toBe(200);
      await phone.waitFor(() => changes(phone) === 5, 1_000);
      await desk.waitFor(() => changes(desk) === 5, 1_000);
      expect(await count()).toBe(3);
    } finally {
      await h.close();
    }
  });
});
