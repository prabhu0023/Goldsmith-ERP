/**
 * Two-browser set-up for the live tagging tests (EP-21-S9, S11, S12, S13), after
 * test/live/two-clients.test.ts: each "browser" is the shared LiveClient (the code the web app
 * runs) on a Node Server-Sent Events stream, signed in through the real POST /api/auth/signIn
 * against the real app with the production handlers. The parcel kit is BATCH-2026-044 from Mahesh
 * Soni (KG-02), weighed on the Bench balance with the 12-item list.
 */
import { createLiveClient, type LiveClient, type LiveEnvelope, type LivePresenceOther, type LiveTimers } from '@goldsmith/shared';
import { expect } from 'vitest';
import { insertScoped } from '../../src/db/shop-context.js';
import { addKarigar } from '../db/db-test-helpers.js';
import { type LiveHarness, sleep } from '../live/live-test-helpers.js';
import { type NodeLiveStream, nodeLiveStream } from '../live/node-live-stream.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { sessionCookie, tokenFrom } from '../support/api-harness.js';
import { KINDS, MANIFEST_12, WHOLE_PARCEL } from './parcel-test-helpers.js';
export const PARCEL = 'BATCH-2026-044';
/** Before the harness clock (SERVER_NOW), so seeded pieces come before the ones a test saves. */
const EARLIER = new Date('2026-11-21T09:00:00.000Z');
const PASSWORD = 'counter-2026!';
const timers: LiveTimers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (t) => clearTimeout(t as NodeJS.Timeout),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: (t) => clearInterval(t as NodeJS.Timeout),
};
export interface Browser {
  name: string;
  userId: string;
  token: string;
  stream: NodeLiveStream;
  client: LiveClient;
  events: LiveEnvelope[];
  /** The latest presence list per parcel. */
  presence: Map<string, LivePresenceOther[]>;
}
/** Poll until `check` holds; returns the time it took. */
export async function until(check: () => boolean | Promise<boolean>, ms: number, what: string): Promise<number> {
  const t0 = Date.now();
  while (!(await check())) {
    if (Date.now() - t0 > ms) throw new Error(`${what} did not happen within ${ms} ms`);
    await sleep(5);
  }
  return Date.now() - t0;
}
/** A real sign-in over HTTP; the session token comes from the Set-Cookie header. */
async function signIn(h: LiveHarness, userId: string): Promise<string> {
  const { rows } = await h.pool.query<{ phone: string }>('select phone from users where id = $1', [userId]);
  const res = await fetch(`${h.base}/api/auth/signIn`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ phone: rows[0].phone, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  const token = tokenFrom(res.headers.get('set-cookie'));
  if (!token) throw new Error('signIn set no session cookie');
  return token;
}
/** A signed-in browser with its live connection open; `sameUserAs` signs that browser's user in again (a second device). */
export async function openBrowser(
  h: LiveHarness,
  name: string,
  role: 'owner' | 'staff' | 'karigar' = 'staff',
  sameUserAs?: Browser,
): Promise<Browser> {
  const user = sameUserAs ? { id: sameUserAs.userId } : await h.user(name, role, { password: PASSWORD });
  const token = await signIn(h, user.id);
  const stream = nodeLiveStream({ base: h.base, cookie: sessionCookie(token) });
  const client = createLiveClient({
    source: stream.source,
    timers,
    ops: {
      call: async (op, input) => {
        const res = await h.call(op, input, token);
        if (res.status !== 200) return { ok: false };
        const others = res.body.others as LivePresenceOther[] | undefined;
        return others ? { ok: true, others } : { ok: true };
      },
    },
    checkSession: async () => {
      if (stream.isCut()) throw new Error('network is cut');
      const res = await fetch(`${h.base}/api/auth/readCurrentSession`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: sessionCookie(token) },
        body: '{}',
      });
      await res.body?.cancel();
      return res.status === 200;
    },
    backoff: { initialMs: 50, factor: 2, maxMs: 400 },
    presenceHeartbeatMs: 100,
  });
  const b: Browser = { name, userId: user.id, token, stream, client, events: [], presence: new Map() };
  client.onEvent((e) => b.events.push(e));
  client.onPresence((parcelId, others) => b.presence.set(parcelId, others));
  client.start();
  await until(() => client.status() === 'open', 2_000, `${name}'s connection`);
  return b;
}
/** BATCH-2026-044 weighed in by `token` with the 12-item list; returns the parcel uuid. */
export async function seedWeighedParcel(h: LiveHarness, token: string): Promise<string> {
  const karigarId = await addKarigar(h.pool, h.shop, 'KG-02');
  await insertScoped(h.pool, h.shop, 'scales', {
    code: 'SC-BENCH',
    name: 'Bench balance',
    readability_units: 1,
    capacity_units: 6_000_000,
    status: 'active',
  });
  for (const kind of Object.values(KINDS)) await addEntry(h.pool, h.shop, 'categories', kind);
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into parcels (shop_id, location_id, code, karigar_id, arrived_at) values ($1, $2, $3, $4, $5) returning id`,
    [h.shop.shopId, h.shop.locationId, PARCEL, karigarId, EARLIER],
  );
  const res = await h.call('recordParcelArrival', { parcelId: PARCEL, version: 1, weighings: WHOLE_PARCEL, manifest: MANIFEST_12 }, token);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return rows[0].id;
}
/** Draft pieces on the parcel by kind, TAG-<first> on, as earlier saves by `taggedByName` leave them. */
export async function seedDraftPieces(h: LiveHarness, parcelId: string, kinds: readonly string[], first = 9101, taggedByName = 'Rajesh Verma'): Promise<void> {
  for (const [i, code] of kinds.entries()) {
    await h.pool.query(
      `insert into pieces (shop_id, location_id, tag_no, name, kind, category_id, gross_units, stone_units, status, parcel_id, tagged_by_name, tagged_at)
       select $1, $2, $3, 'Test piece', c.name, c.id, 845000, 61000, 'draft', $5, $6, $7
         from categories c where c.shop_id = $1 and c.code = $4`,
      [h.shop.shopId, h.shop.locationId, `TAG-${first + i}`, code, parcelId, taggedByName, EARLIER],
    );
  }
}
/** Deepak's tag of item 8 (S11 AC1): the last Temple Haram, TAG-9108. */
export const ITEM_8 = {
  parcelId: PARCEL,
  tagNo: 'TAG-9108',
  kindId: KINDS.haram.code,
  name: 'Chettinad Temple Nakshi Long Haram',
  grossG: '84.5000',
  stoneG: '6.1000',
  scaleId: 'SC-BENCH',
};
