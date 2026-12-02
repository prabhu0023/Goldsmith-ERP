/**
 * Access review (EP-39-S12): the owner sees every user who can still sign in with their last
 * sign-in, deactivates from the review (sessions end at once), marks the review done (counts and
 * the next due date, +90 days) and is reminded once when a review is past due. The reminder job's
 * first run opens the first review, due 90 days later. Staff are refused.
 */
import { USER_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { accessReviewReminderJob } from '../../src/users/access-review-reminder.js';
import { describeDb, newShop } from '../db/db-test-helpers.js';
import { makeScheduler, manualClock } from '../jobs/job-test-helpers.js';
import { newUser, newUserWithPassword, SERVER_NOW } from '../support/api-harness.js';
import {
  PASSWORD,
  refused,
  signIn,
  startUsersHarness,
  UNAUTHENTICATED,
  type UsersHarness,
  userRow,
} from './user-test-helpers.js';

const DAY = 24 * 60 * 60 * 1000;
const FORBIDDEN = { code: 'forbidden', message: 'Only the owner can run the access review.' };
/** 09:30 Asia/Kolkata, after the reminder's daily 09:00 occurrence. */
const FIRST_RUN = new Date('2026-11-21T04:00:00.000Z');

describeDb('access review (EP-39-S12)', () => {
  let h: UsersHarness;
  let priya: string;
  let priyaToken: string;
  let mahesh: string;
  const clock = manualClock(FIRST_RUN);
  const reminder = () => makeScheduler(h.pool, clock, h.shop, [accessReviewReminderJob({ intervalDays: 90 })]).tick();

  type Review = {
    dueAt: string | null;
    lastDoneAt: string | null;
    users: Array<{ id: string; name: string; role: string; lastSignInAt: string | null; createdAt: string; version: number }>;
  };
  const read = async () => {
    const res = await h.asOwner('readAccessReview', {});
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as unknown as Review;
  };
  const reviews = async () =>
    (
      await h.pool.query(
        `select code, due_at, done_at, done_by, users_reviewed, users_deactivated, reminded_at
           from access_reviews where shop_id = $1 order by due_at, code`,
        [h.shop.shopId],
      )
    ).rows;
  const dueNotices = async () =>
    (
      await h.pool.query(
        `select recipient_user_id, entity_id from notifications where shop_id = $1 and kind = 'access_review_due'`,
        [h.shop.shopId],
      )
    ).rows;

  beforeAll(async () => {
    h = await startUsersHarness();
    priya = await newUserWithPassword(h.pool, h.shop, {
      name: 'Priya Sharma',
      phone: '+91 98410 55555',
      email: 'priya.sharma@example.com',
      password: PASSWORD,
    });
    mahesh = await newUser(h.pool, h.shop, { name: 'Mahesh Soni', role: 'karigar' });
    await newUser(h.pool, h.shop, { name: 'Anil Shah', status: 'deactivated' });
    // Sanjay (owner) and Priya sign in; Rajesh (staff) and Mahesh (karigar) never have.
    expect((await signIn(h, '+91 98410 33333')).status).toBe(200);
    const signedIn = await signIn(h, '+91 98410 55555');
    expect(signedIn.status).toBe(200);
    priyaToken = signedIn.token ?? '';
  });
  afterAll(async () => {
    await h?.close();
  });

  it('AC1: the owner sees the four users who can sign in, by name, with role, created date and last sign-in', async () => {
    const review = await read();
    expect(review).toMatchObject({ ok: true, dueAt: null, lastDoneAt: null });
    expect(review.users.map((u) => [u.name, u.role, u.lastSignInAt])).toEqual([
      ['Mahesh Soni', 'karigar', null],
      ['Priya Sharma', 'staff', SERVER_NOW.toISOString()],
      ['Rajesh Verma', 'staff', null],
      ['Sanjay Seth', 'owner', SERVER_NOW.toISOString()],
    ]);
    const created = (await userRow(h, priya)).created_at.toISOString();
    expect(review.users.find((u) => u.id === priya)?.createdAt).toBe(created);
  });

  it('AC5: staff are refused both operations', async () => {
    expect(await h.call('readAccessReview', {}, { session: h.session })).toEqual({ status: 403, body: FORBIDDEN });
    expect(await h.call('recordAccessReview', { reviewedUserIds: [h.userId] }, { session: h.session })).toEqual({
      status: 403,
      body: FORBIDDEN,
    });
  });

  it("the reminder job's first run opens the first review, due 90 days later, and notifies nobody", async () => {
    await reminder();
    expect(await reviews()).toEqual([
      expect.objectContaining({ due_at: new Date(FIRST_RUN.getTime() + 90 * DAY), done_at: null, reminded_at: null }),
    ]);
    expect((await read()).dueAt).toBe(new Date(FIRST_RUN.getTime() + 90 * DAY).toISOString());
    expect(await dueNotices()).toEqual([]);
  });

  it('AC4: past the due date the owner is notified once', async () => {
    clock.set(new Date(FIRST_RUN.getTime() + 91 * DAY));
    await reminder();
    const [open] = await reviews();
    expect(await dueNotices()).toEqual(
      expect.arrayContaining([{ recipient_user_id: h.ownerId, entity_id: open.code }]),
    );
    const count = (await dueNotices()).length;
    expect(count).toBeGreaterThan(0);
    expect(open.reminded_at).toEqual(clock.now());
    clock.set(new Date(FIRST_RUN.getTime() + 92 * DAY));
    await reminder();
    expect(await dueNotices()).toHaveLength(count);
    expect((await dueNotices()).every((n) => n.recipient_user_id === h.ownerId)).toBe(true);
  });

  it("AC2: deactivating from the review ends the user's sessions", async () => {
    const version = (await read()).users.find((u) => u.id === priya)?.version;
    expect(await h.asOwner('deactivateUser', { userId: priya, version, reason: 'Access review' })).toEqual({
      status: 200,
      body: { ok: true },
    });
    expect(await h.call('listMyNotifications', {}, { session: priyaToken })).toEqual(UNAUTHENTICATED);
    expect((await read()).users.map((u) => u.name)).not.toContain('Priya Sharma');
  });

  it('AC6: the last owner cannot deactivate themselves', async () => {
    const version = (await userRow(h, h.ownerId)).version;
    expect(await h.asOwner('deactivateUser', { userId: h.ownerId, version })).toEqual(refused(USER_MESSAGES.shopNeedsOwner));
  });

  it('AC3: marking the review done records 4 reviewed, 1 deactivated, and the next review is due +90 days', async () => {
    const res = await h.asOwner('recordAccessReview', { reviewedUserIds: [h.ownerId, h.userId, priya, mahesh] });
    expect(res).toEqual({ status: 200, body: { ok: true } });
    const rows = await reviews();
    expect(rows).toEqual([
      expect.objectContaining({ done_at: SERVER_NOW, done_by: h.ownerId, users_reviewed: 4, users_deactivated: 1 }),
      expect.objectContaining({ due_at: new Date(SERVER_NOW.getTime() + 90 * DAY), done_at: null, reminded_at: null }),
    ]);
    const review = await read();
    expect(review.lastDoneAt).toBe(SERVER_NOW.toISOString());
    expect(review.dueAt).toBe(new Date(SERVER_NOW.getTime() + 90 * DAY).toISOString());
    const { rows: audit } = await h.pool.query(
      `select actor_id, entity_type, entity_id, detail from audit_entries where shop_id = $1 and kind = 'access_review_done'`,
      [h.shop.shopId],
    );
    expect(audit).toEqual([
      expect.objectContaining({ actor_id: h.ownerId, entity_type: 'access_review', entity_id: rows[0].code }),
    ]);
    expect(JSON.parse(audit[0].detail)).toMatchObject({ usersReviewed: 4, usersDeactivated: 1 });
  });

  it('refuses a user id that is not of the shop, and an empty list, as validation on reviewedUserIds', async () => {
    const other = await newShop(h.pool, 'Other shop');
    const stranger = await newUser(h.pool, other, { name: 'Kavya Nair' });
    for (const reviewedUserIds of [[h.ownerId, stranger], ['00000000-0000-4000-8000-000000000000'], []]) {
      const res = await h.asOwner('recordAccessReview', { reviewedUserIds });
      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'validation', field: 'reviewedUserIds' });
    }
    expect(await reviews()).toHaveLength(2);
  });
});
