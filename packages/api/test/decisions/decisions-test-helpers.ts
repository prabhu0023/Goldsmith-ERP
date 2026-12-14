/**
 * Set-up for the EP-32 Decisions tests: the production app and one shop per test, from the parcel
 * helpers (Sanjay Seth owner, Rajesh Verma staff, Mahesh Soni KG-02 with a user), plus Deepak Rao
 * (staff). Parcels, problems, edits, leads, jobs and scrap rows are composed from the helpers of
 * the epics that own them (match-gate, parcels, stock, leads) or inserted directly. The server
 * clock is SERVER_NOW: 2026-11-21T10:00Z, which is 15:30 on 21 November in Asia/Kolkata.
 */
import type { ProblemTargetKind } from '@goldsmith/shared';
import { insertScoped } from '../../src/db/shop-context.js';
import { addKarigar } from '../db/db-test-helpers.js';
import { addFinishedJob, seedKarigar } from '../karigars/karigar-test-helpers.js';
import type { UsersHarness } from '../users/user-test-helpers.js';
import { addLeadRow } from '../leads/lead-test-helpers.js';
import { addReleasedParcel } from '../match-gate/match-gate-helpers.js';
import { addLedgerEntry } from '../pool/pool-api-helpers.js';
import { addHandedParcel, addStaff, newParcelShop, type ParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { raise } from '../problems/problem-test-helpers.js';
import { addStockPiece, type StockPiece } from '../stock/stock-test-helpers.js';

export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export interface DecisionsShop extends ParcelShop {
  /** Deepak Rao (staff). */
  deepak: string;
  deepakId: string;
}

export const startDecisionsHarness = (): Promise<Harness> => startHarness({ production: true, poolSize: 20 });

export async function newDecisionsShop(h: Harness, name = 'Decisions shop'): Promise<DecisionsShop> {
  const s = await newParcelShop(h, name);
  const deepak = await addStaff(h, s);
  return { ...s, deepak: deepak.session, deepakId: deepak.id };
}

type Queue = Awaited<ReturnType<Harness['call']>>;
export const readQueue = (h: Harness, s: ParcelShop, session = s.owner): Promise<Queue> => h.call('readOwnerQueue', {}, { session });
/** The queue as the owner reads it; throws unless it answers 200. */
export async function queueOf(h: Harness, s: ParcelShop) {
  const res = await readQueue(h, s);
  if (res.status !== 200) throw new Error(`readOwnerQueue answered ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as unknown as {
    ok: true;
    cards: Array<{
      key: string;
      kind: string;
      block: string;
      title: string;
      detail: string;
      note: string | null;
      action: { label: string; route: string; params: Record<string, string> };
      problemId: string | null;
    }>;
    blockingCount: number;
    lateCount: number;
    total: number;
  };
}
export const badgesOf = async (h: Harness, s: ParcelShop, session = s.owner): Promise<Record<string, number>> =>
  (await h.call('readRailBadges', {}, { session })).body.badges as Record<string, number>;

/** Asia/Kolkata midnight of a shop date, as a job stores its due and confirmed dates. */
export const shopMidnight = (date: string): Date => new Date(`${date}T00:00:00+05:30`);

/** An open job written straight to the table (status `sent`), due on a shop date. */
export async function addJob(
  h: Harness,
  s: ParcelShop,
  values: { code: string; dueDate: string; confirmedDate?: string; karigarId?: string; remindedAt?: Date; status?: string; goldIssuedUnits?: number },
): Promise<string> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into karigar_jobs (shop_id, code, karigar_id, title, qty, status, sent_at, due_date, confirmed_date, last_reminder_at,
                               target_gross_units, target_net_units, tolerance_units, gold_issued_units)
     values ($1, $2, $3, $4, 1, $5, $6, $7, $8, $9, 100000, 90000, 500, $10) returning id`,
    [
      s.shop.shopId,
      values.code,
      values.karigarId ?? s.karigarId,
      `Job ${values.code}`,
      values.status ?? 'sent',
      new Date('2026-11-10T05:00:00Z'),
      shopMidnight(values.dueDate),
      values.confirmedDate ? shopMidnight(values.confirmedDate) : null,
      values.remindedAt ?? null,
      values.goldIssuedUnits ?? 100_000,
    ],
  );
  return rows[0].id;
}

/** Lakshmi Devi, KG-01, with the 0.7% allowance karigars start with; returns her uuid. */
export async function addLakshmi(h: Harness, s: ParcelShop): Promise<string> {
  const id = await addKarigar(h.pool, s.shop, 'KG-01');
  await h.pool.query(`update karigars set name = 'Lakshmi Devi' where id = $1`, [id]);
  return id;
}

/** A lead nobody has opened, that arrived `hoursAgo` before the server clock. */
export const addLateLead = (h: Harness, s: ParcelShop, code: string, title: string, hoursAgo: number, state = 'needs_glance') =>
  addLeadRow({ pool: h.pool, shop: s.shop }, { code, title, state, arrivedAt: new Date(SERVER_NOW.getTime() - hoursAgo * HOUR_MS) });

/**
 * A parcel stopped on a mismatch, written as the stop leaves it: one weighing of `expectedNet` units
 * (stone 0), `pieces` pieces holding `measuredNet` units between them, `gapUnits` as the stored net gap.
 */
export async function addStoppedParcel(
  h: Harness,
  s: ParcelShop,
  code: string,
  values: { stoppedAt: Date; gapUnits?: number; pieces?: number; measuredNet?: number; expectedNet?: number; karigarId?: string },
): Promise<string> {
  const { gapUnits = -300, pieces = 2, expectedNet = 1_000_000, karigarId = s.karigarId } = values;
  const measuredNet = values.measuredNet ?? expectedNet + gapUnits;
  const id = await addHandedParcel(h, s, code, { karigarId, status: 'stopped' });
  await h.pool.query(
    `update parcels set verdict = 'mismatch', stage = 3, gap_net_units = $2, stopped_at = $3 where id = $1`,
    [id, gapUnits, values.stoppedAt],
  );
  await insertScoped(h.pool, s.shop, 'parcel_weighings', {
    parcel_id: id,
    position: 1,
    label: 'Whole parcel',
    gross_units: expectedNet,
    stone_units: 0,
  });
  const each = Math.floor(measuredNet / pieces);
  for (let i = 0; i < pieces; i++) {
    const net = i === pieces - 1 ? measuredNet - each * (pieces - 1) : each;
    await addStockPiece(h.pool, s.shop, { tagNo: `${code.slice(-3)}-${i + 1}`, status: 'with_owner', grossUnits: net, stoneUnits: 0, parcelId: id });
  }
  return id;
}

/** Seven earlier gaps of the karigar: released parcels with these absolute gaps, newest first. */
export async function addReleasedGaps(h: Harness, s: ParcelShop, prefix: string, gaps: number[], karigarId = s.karigarId): Promise<void> {
  for (const [i, gap] of gaps.entries()) {
    await addReleasedParcel(h, s, `${prefix}-${String(i + 1).padStart(3, '0')}`, -gap, new Date(SERVER_NOW.getTime() - (i + 1) * DAY_MS), karigarId);
  }
}

/** A piece in stock; `inStockDaysAgo` sets when it entered stock. */
export const addInStock = (h: Harness, s: ParcelShop, tagNo: string, values: Omit<StockPiece, 'tagNo'> & { inStockDaysAgo?: number } = {}) => {
  const { inStockDaysAgo, ...rest } = values;
  return addStockPiece(h.pool, s.shop, {
    tagNo,
    ...rest,
    ...(inStockDaysAgo === undefined ? {} : { inStockAt: new Date(SERVER_NOW.getTime() - inStockDaysAgo * DAY_MS) }),
  });
};

/** A scrap request on a piece, written directly as `pending`; a decided one is then closed the way EP-27's decision does (decided at and by). */
export async function addScrapRequest(
  h: Harness,
  s: ParcelShop,
  pieceId: string,
  values: { code?: string; requestedBy?: string | null; requestedAt?: Date; status?: 'pending' | 'scrapped' | 'declined' } = {},
): Promise<void> {
  const code = values.code ?? `SR-${pieceId.slice(0, 8)}`;
  await insertScoped(h.pool, s.shop, 'scrap_requests', {
    code,
    piece_id: pieceId,
    reason: 'Slow mover',
    requested_by_name: values.requestedBy === undefined ? 'Rajesh Verma' : values.requestedBy,
    requested_at: values.requestedAt ?? SERVER_NOW,
    status: 'pending',
  });
  if (values.status !== undefined && values.status !== 'pending') await decideScrapRequest(h, s, code, values.status);
}
/** Close a pending request, with the decision columns EP-27's `scrap_requests_decision_matches_status` check needs. */
export async function decideScrapRequest(h: Harness, s: ParcelShop, code: string, status: 'scrapped' | 'declined'): Promise<void> {
  await h.pool.query(
    `update scrap_requests set status = $3, decided_at = now(), decided_by_id = (select id from users where shop_id = $1 order by id limit 1)
      where shop_id = $1 and code = $2`,
    [s.shop.shopId, code, status],
  );
}

/** Propose an edit through the real operation as `session`; returns the ED code. */
export async function proposeEdit(h: Harness, session: string, tagNo: string, field: string, to: string): Promise<string> {
  const res = await h.call(
    'proposeEdit',
    { tagNo, field, to, reason: 'Re-weighed on the calibrated balance this morning.' },
    { session },
  );
  if (res.status !== 200) throw new Error(`proposeEdit answered ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** Raise a problem through the real operation (problems/problem-test-helpers.ts); returns its code. */
export async function raised(h: Harness, session: string, targetKind: ProblemTargetKind, targetId: string, text?: string): Promise<string> {
  const res = await raise(h, session, targetKind, targetId, text);
  if (res.status !== 200) throw new Error(`raiseProblem answered ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.id as string;
}

/** An open problem written directly on a parcel (it may already be stopped), raised by `byName`. */
export async function addParcelProblem(
  h: Harness,
  s: ParcelShop,
  parcelId: string,
  values: { code: string; text?: string; byName?: string; byRole?: 'owner' | 'staff' | 'karigar'; raisedAt?: Date },
): Promise<void> {
  await insertScoped(h.pool, s.shop, 'problems', {
    code: values.code,
    target_kind: 'parcel',
    parcel_id: parcelId,
    text: values.text ?? 'Two kemp stones are loose.',
    raised_by_name: values.byName ?? 'Deepak Rao',
    raised_by_role: values.byRole ?? 'staff',
    raised_at: values.raisedAt ?? SERVER_NOW,
    status: 'open',
  });
}

export const hoursBefore = (hours: number): Date => new Date(SERVER_NOW.getTime() - hours * HOUR_MS);

/** The karigar helpers of EP-16 take a harness; they only use its pool and shop. */
const handle = (h: Harness, s: ParcelShop): UsersHarness => ({ pool: h.pool, shop: s.shop }) as unknown as UsersHarness;

/** A karigar with this code, name, allowance (basis points) and specialties; returns the uuid. */
export const addKarigarNamed = (
  h: Harness,
  s: ParcelShop,
  values: { code: string; name: string; wastageBp?: number; specialties?: string[]; status?: 'active' | 'deactivated' },
): Promise<string> =>
  seedKarigar(
    handle(h, s),
    values.code,
    values.name,
    `+9198400${values.code.replace(/\D/g, '').padStart(5, '0')}`,
    values.wastageBp ?? 80,
    values.specialties ?? [],
    null,
    values.status ?? 'active',
  );

/**
 * A finished job of the karigar with a released parcel: `lossUnits` over `issuedUnits` give the
 * metal loss in basis points; handed over `daysLate` Kolkata days after its due date.
 */
export function addFinished(
  h: Harness,
  s: ParcelShop,
  values: { code: string; karigarId: string; issuedUnits: number; lossUnits: number; daysLate?: number },
): Promise<string> {
  const dueOn = new Date('2026-11-10T12:00:00+05:30');
  return addFinishedJob(handle(h, s), {
    code: values.code,
    karigarId: values.karigarId,
    issuedUnits: values.issuedUnits,
    lossUnits: values.lossUnits,
    dueDate: dueOn.toISOString(),
    settledAt: new Date(dueOn.getTime() + (values.daysLate ?? 0) * DAY_MS).toISOString(),
  });
}

/** Opening balance of the metal pool, in units. */
export const openPool = (h: Harness, s: ParcelShop, units: number) => addLedgerEntry(h.pool, s.shop, { kind: 'opening', deltaUnits: units });

/** A parcel released at `releasedAt` with `pieces` in-stock pieces of `netUnits` between them; `resolution` as the owner left it. */
export async function addReleasedWithPieces(
  h: Harness,
  s: ParcelShop,
  code: string,
  releasedAt: Date,
  values: { pieces: number; netUnits: number; resolution?: 'loss_accepted' | null; status?: 'in_stock' | 'billed' },
): Promise<string> {
  const id = await addReleasedParcel(h, s, code, 0, releasedAt);
  if (values.resolution) await h.pool.query("update parcels set resolution = $2, loss_units = 63000, loss_reason = 'kemp stones lost' where id = $1", [id, values.resolution]);
  const each = Math.floor(values.netUnits / values.pieces);
  for (let i = 0; i < values.pieces; i++) {
    const net = i === values.pieces - 1 ? values.netUnits - each * (values.pieces - 1) : each;
    await addStockPiece(h.pool, s.shop, { tagNo: `${code.slice(-3)}-R${i + 1}`, status: values.status ?? 'in_stock', grossUnits: net, stoneUnits: 0, parcelId: id });
  }
  return id;
}

/** A sale (stock-out) at `at` holding these pieces, recorded by Rajesh Verma. */
export async function addStockOut(h: Harness, s: DecisionsShop | ParcelShop, code: string, pieceIds: string[], at: Date): Promise<void> {
  const { rows } = await h.pool.query<{ id: string }>(
    `insert into stock_outs (shop_id, code, seller_user_id, actor_user_id, billing_ref, invoice_no, at)
     values ($1, $2, $3, $3, 'REF-1', 'INV-1', $4) returning id`,
    [s.shop.shopId, code, s.staffId, at],
  );
  for (const [position, pieceId] of pieceIds.entries()) {
    await h.pool.query('insert into stock_out_pieces (shop_id, stock_out_id, piece_id, position) values ($1, $2, $3, $4)', [
      s.shop.shopId,
      rows[0].id,
      pieceId,
      position,
    ]);
  }
}

/** `count` wishes sent at `sentAt` (to customers made for them). */
export async function addSentWishes(h: Harness, s: ParcelShop, count: number, sentAt: Date, prefix = 'W'): Promise<void> {
  for (let i = 1; i <= count; i++) {
    const customer = await h.pool.query<{ id: string }>(
      `insert into customers (shop_id, code, name, phone, customer_group) values ($1, $2, $3, $4, 'Regular') returning id`,
      [s.shop.shopId, `CU-${prefix}${i}`, `Customer ${prefix}${i}`, `+91 98400 ${prefix === 'W' ? '1' : '2'}${String(i).padStart(4, '0')}`],
    );
    await h.pool.query(
      `insert into wishes (shop_id, code, at, customer_id, kind, occasion_year, queued_at, sent_at, delivery_status)
       values ($1, $2, $3, $4, 'birthday', 2026, $3, $3, 'sent')`,
      [s.shop.shopId, `WS-2026-${prefix}${String(i).padStart(4, '0')}`, sentAt, customer.rows[0].id],
    );
  }
}

/** Set a shop rule as the owner (version read from the settings row). */
export async function setRule(h: Harness, s: ParcelShop, key: string, value: unknown) {
  const { rows } = await h.pool.query<{ version: number }>('select version from settings where shop_id = $1', [s.shop.shopId]);
  const res = await h.call('setSetting', { key, value, version: rows[0].version }, { session: s.owner });
  if (res.status !== 200) throw new Error(`setSetting ${key} answered ${res.status} ${JSON.stringify(res.body)}`);
}

/** Every key of a JSON value, at any depth. */
export function keysOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(keysOf);
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([key, child]) => [key, ...keysOf(child)]);
  return [];
}
/** Keys no Decisions read may carry: a rating or any money figure. */
export const FORBIDDEN_KEY = /rating|price|rate|amount|inr|rupee|money|cost/i;
/**
 * A memo on approval written directly: `tags` (in-stock pieces of the shop) go on approval as lines out,
 * those in `heldTags` as lines held for a weight difference; the shop's one customer is made on first use.
 */
export async function addApproval(
  h: Harness,
  s: ParcelShop,
  code: string,
  values: { tags: string[]; dueDate: string; heldTags?: string[] },
): Promise<void> {
  const shopId = s.shop.shopId;
  let customer = (await h.pool.query<{ id: string }>('select id from customers where shop_id = $1 order by code limit 1', [shopId])).rows[0];
  if (!customer) {
    customer = (
      await h.pool.query<{ id: string }>(
        `insert into customers (shop_id, code, name, phone, customer_group, opted_in) values ($1, 'CU-APR', 'Meera Iyer', '+91 98840 21107', 'Regular', false) returning id`,
        [shopId],
      )
    ).rows[0];
  }
  const memo = (
    await h.pool.query<{ id: string }>(
      `insert into approvals (shop_id, code, customer_id, due_date, created_by, created_at) values ($1, $2, $3, $4, $5, $6) returning id`,
      [shopId, code, customer.id, values.dueDate, s.staffId, SERVER_NOW],
    )
  ).rows[0];
  for (const [position, tag] of values.tags.entries()) {
    const held = values.heldTags?.includes(tag) ?? false;
    const piece = (await h.pool.query<{ id: string; gross_units: string; stone_units: string }>(
      `update pieces set status = 'on_approval' where shop_id = $1 and tag_no = $2 returning id, gross_units::text, stone_units::text`,
      [shopId, tag],
    )).rows[0];
    await h.pool.query(
      `insert into approval_pieces (shop_id, approval_id, piece_id, position, status, gross_units, stone_units, held_at, held_gross_units, held_gap_units)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        shopId,
        memo.id,
        piece.id,
        position,
        held ? 'held' : 'out',
        piece.gross_units,
        piece.stone_units,
        held ? SERVER_NOW : null,
        held ? Number(piece.gross_units) - 500 : null,
        held ? -500 : null,
      ],
    );
  }
}
