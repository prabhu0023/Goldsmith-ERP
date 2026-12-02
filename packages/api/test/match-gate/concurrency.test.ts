/**
 * EP-23-S12 (epic AC6): release, tag saves and the owner's ways out take the parcel row lock first
 * and carry the parcel version, so they run one at a time and each sees what the one before left.
 * Two releases at once give one release; a release racing a tag save gives one winner and a
 * refusal that names the winner's state, never both and never a 500; 50 saves and a release fired
 * at random leave a released parcel only when its stored pieces weigh up.
 */
import { MATCH_MESSAGES, PARCEL_MESSAGES, unitsToGrams } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { lockParcel } from '../../src/parcels/parcel-store.js';
import { evaluateLocked } from '../../src/parcels/parcel-verdict.js';
import { describeDb } from '../db/db-test-helpers.js';
import { inTx, newParcelShop, type ParcelShop, pieceVersion, refused } from '../parcels/parcel-test-helpers.js';
import { type Answer, expectExactlyOne, releaseTogether } from '../support/concurrency.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { checkAll, linkJob, PARCEL, pieceStatuses, releaseRow, storedParcel, TWELVE, twelveTagged } from './match-gate-helpers.js';
/** The seeded weights of TAG-9101 to TAG-9111 and of the pendant, TAG-9112 (units). */
const BASE = (i: number) => (i === 11 ? { gross: 455_000, stone: 52_000 } : { gross: 400_000, stone: 30_000 });
const tagNoOf = (i: number) => `TAG-${9101 + i}`;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
describeDb('EP-23-S12 release is serialised against tag saves on the parcel lock', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 12 });
  });
  afterAll(async () => {
    await h?.close();
  });
  /** BATCH-2026-044 exact with every piece checked, for job MO-2026-118 when `job`. */
  const ready = async (job = false) => {
    const s = await newParcelShop(h);
    const parcelId = await twelveTagged(h, s);
    if (job) await linkJob(h, s, parcelId);
    await checkAll(h, s, parcelId);
    return { s, parcelId, version: (await storedParcel(h, s)).version };
  };
  /** Update Tag of piece `i` with its gross moved by `delta` units, at `version`. */
  const retag = (s: ParcelShop, i: number, delta: number, version: number) =>
    h.call(
      'updateTag',
      {
        parcelId: PARCEL,
        tagNo: tagNoOf(i),
        kindId: TWELVE[i],
        name: `Piece ${i + 1}`,
        grossG: unitsToGrams(BASE(i).gross + delta),
        stoneG: unitsToGrams(BASE(i).stone),
        scaleId: 'SC-BENCH',
        version,
      },
      { session: s.staff },
    );
  const release = (s: ParcelShop, version: number) => h.call('releaseParcel', { parcelId: PARCEL, version }, { session: s.staff });
  const noServerError = (answers: Answer[]) => {
    for (const a of answers) expect([200, 409, 422], JSON.stringify(a.body)).toContain(a.status);
  };
  /** The stored snapshot equals the verdict worked out again from the stored rows. */
  const snapshotHolds = async (s: ParcelShop) => {
    const { evaluation } = await inTx(h, s, async (tx, ctx) => evaluateLocked(tx, ctx, await lockParcel(tx, ctx, PARCEL)));
    const stored = await storedParcel(h, s);
    expect({
      verdict: stored.verdict,
      gross: stored.gap_gross_units,
      stone: stored.gap_stone_units,
      net: stored.gap_net_units,
      worst: stored.worst_gap_units,
      tagged: stored.tagged_count,
    }).toEqual({
      verdict: evaluation.verdict,
      gross: evaluation.gap?.gross ?? null,
      stone: evaluation.gap?.stone ?? null,
      net: evaluation.gap?.net ?? null,
      worst: evaluation.worst,
      tagged: evaluation.tagged,
    });
    return evaluation;
  };
  it('two releases of one parcel at once: one success, one "This parcel has already been released.", 12 pieces in stock, one settlement', async () => {
    const { s, parcelId, version } = await ready(true);
    const results = await releaseTogether([() => release(s, version), () => release(s, version)]);
    const { winner, losers } = expectExactlyOne(results);
    expect(winner.body).toEqual({ ok: true, id: PARCEL });
    expect(losers).toEqual([refused(MATCH_MESSAGES.alreadyReleased)]);
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    const { rows } = await h.pool.query<{ n: number }>('select count(*)::int as n from job_settlements where shop_id = $1', [s.shop.shopId]);
    expect(rows[0].n).toBe(1);
    const moves = await h.pool.query<{ n: number }>(
      `select count(*)::int as n from audit_entries where shop_id = $1 and kind = 'piece_state_changed'
         and case when detail like '{%' then detail::jsonb ->> 'operation' end = 'parcel_release'`,
      [s.shop.shopId],
    );
    expect(moves.rows[0].n).toBe(12);
  });
  it('S12 AC1, AC2: a release and a save of TAG-9105 that opens a mismatch at once: one runs first and the other sees its state', async () => {
    for (let round = 0; round < 3; round++) {
      const { s, parcelId, version } = await ready();
      const tagVersion = await pieceVersion(h, s, 'TAG-9105');
      const [rel, tag] = await releaseTogether([() => release(s, version), () => retag(s, 4, -10_000, tagVersion)]);
      noServerError([rel, tag]);
      expect([rel.status, tag.status].filter((st) => st === 200)).toHaveLength(1);
      if (tag.status === 200) {
        expect(rel).toEqual(refused('The weights do not agree. Only the owner can clear this.'));
        expect(await releaseRow(h, s)).toMatchObject({ status: 'stopped', released_at: null });
        expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('with_owner'));
      } else {
        expect(tag).toEqual(refused(PARCEL_MESSAGES.released));
        expect(await releaseRow(h, s)).toMatchObject({ status: 'released' });
        expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
        const { rows } = await h.pool.query<{ gross_units: number }>(`select gross_units from pieces where parcel_id = $1 and tag_no = 'TAG-9105'`, [
          parcelId,
        ]);
        expect(Number(rows[0].gross_units)).toBe(400_000);
      }
      await snapshotHolds(s);
    }
  });
  it('S12 AC3: after the release a tag save is refused with "This parcel has been released." and no released piece changes', async () => {
    const { s, parcelId, version } = await ready();
    expect((await release(s, version)).status).toBe(200);
    expect(await retag(s, 4, -10_000, await pieceVersion(h, s, 'TAG-9105'))).toEqual(refused('This parcel has been released.'));
    const save = await h.call(
      'saveTag',
      { parcelId: PARCEL, tagNo: 'TAG-9199', kindId: TWELVE[0], name: 'Late haram', grossG: '1.0000', stoneG: '0', scaleId: 'SC-BENCH' },
      { session: s.staff },
    );
    expect(save).toEqual(refused(PARCEL_MESSAGES.released));
    expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
  });
  it('S12 AC4: a release carrying an old parcel version is refused with conflict, and the verdict read shows the new version', async () => {
    const { s, version } = await ready();
    const res = await release(s, version - 1);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'conflict' });
    const read = await h.call('readParcelVerdict', { parcelId: PARCEL }, { session: s.staff });
    expect(read.body.verdict).toMatchObject({ verdict: 'exact', status: 'open', version });
  });
  it('S12 AC5: 50 tag saves and one release fired at random leave a released parcel only when its stored pieces weigh up', async () => {
    const { s, parcelId, version } = await ready();
    const versions = await Promise.all(Array.from({ length: 12 }, (_, i) => pieceVersion(h, s, tagNoOf(i))));
    const deltas = [0, 0, 0, 0, 0, 2, -3, 5, -1380];
    const calls: Array<() => Promise<Answer>> = Array.from({ length: 50 }, (_, n) => {
      const i = n % 12;
      const delta = deltas[Math.floor(Math.random() * deltas.length)];
      return async () => {
        await sleep(Math.random() * 25);
        return retag(s, i, delta, versions[i]);
      };
    });
    const at = Math.floor(Math.random() * (calls.length + 1));
    calls.splice(at, 0, async () => {
      await sleep(Math.random() * 25);
      return release(s, version);
    });
    const answers = await releaseTogether(calls);
    noServerError(answers);
    const evaluation = await snapshotHolds(s);
    const row = await releaseRow(h, s);
    if (row.status === 'released') {
      expect(answers[at].status).toBe(200);
      expect(evaluation.verdict).not.toBe('mismatch');
      expect(evaluation.verdict).not.toBe('incomplete');
      expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(12).fill('in_stock'));
    } else {
      expect(answers[at].status).not.toBe(200);
      expect(row.status).toBe(evaluation.verdict === 'mismatch' ? 'stopped' : 'open');
    }
  });
});
