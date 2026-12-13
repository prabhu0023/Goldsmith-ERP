/**
 * EP-23-S2 and the S3 read rules: every tag save stores the server's verdict on the parcel in the
 * same transaction (incomplete with the counts, exact, last digit, mismatch, a stones-only gap),
 * and readParcelVerdict answers it to staff and owner. A parcel never evaluated gets the verdict
 * worked out, not stored.
 */
import { OPERATION_AUDIT_KINDS } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { addDraftPiece, KINDS, newParcelShop, type ParcelShop, weighedParcel } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { outboxOf, PARCEL, pendant, pieceStatuses, seedTags, storedParcel } from './match-gate-helpers.js';

interface Verdict {
  verdict: string;
  said: { grossG: string; stoneG: string; netG: string };
  tags: { grossG: string; stoneG: string; netG: string };
  gap: { grossG: string; stoneG: string; netG: string } | null;
  gapUnits: { gross: number; stone: number; net: number } | null;
  worstG: string | null;
  worstMg: string | null;
  expected: number;
  tagged: number;
  status: string;
  openProblem: boolean;
  karigar: { id: string; name: string };
}

describeDb('EP-23-S2 the verdict on every tag save', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const read = async (s: ParcelShop, session = s.staff): Promise<Verdict> => {
    const res = await h.call('readParcelVerdict', { parcelId: PARCEL }, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body.verdict as Verdict;
  };
  /** The parcel weighed, 11 tags seeded and the pendant saved with this gap. */
  const twelfth = async (grossGap: number, stoneGap = 0) => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    const res = await h.call('saveTag', pendant(grossGap, stoneGap), { session: s.staff });
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true, id: 'TAG-9112' } });
    return { s, parcelId };
  };

  it('S2 AC1: with 9 of 12 tagged the verdict is incomplete, the counts are stored and there are no gaps', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId, 8);
    const ninth = { ...pendant(), tagNo: 'TAG-9109', kindId: KINDS.kada.code, name: 'Polki Kada' };
    expect((await h.call('saveTag', ninth, { session: s.staff })).status).toBe(200);
    expect(await storedParcel(h, s)).toMatchObject({
      status: 'open',
      verdict: 'incomplete',
      tagged_count: 9,
      expected_count: 12,
      weighing_count: 10,
      gap_gross_units: null,
      gap_stone_units: null,
      gap_net_units: null,
      worst_gap_units: null,
      evaluated_at: SERVER_NOW,
    });
    expect(await read(s)).toMatchObject({ verdict: 'incomplete', tagged: 9, expected: 12, gap: null, gapUnits: null, worstG: null });
  });

  it('S2 AC2: tags equal to the weighing are exact with every gap 0', async () => {
    const { s } = await twelfth(0);
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'exact', gap_gross_units: 0, gap_stone_units: 0, gap_net_units: 0, worst_gap_units: 0 });
    expect(await read(s)).toMatchObject({
      verdict: 'exact',
      said: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
      tags: { grossG: '485.5000', stoneG: '38.2000', netG: '447.3000' },
      gap: { grossG: '0.0000', stoneG: '0.0000', netG: '0.0000' },
      status: 'open',
      tagged: 12,
    });
  });

  it('S2 rule: a kind that differs from the list does not stop the parcel or change the weight match, and the read shows both kinds', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    await addEntry(h.pool, s.shop, 'categories', { code: 'CAT-005', name: 'Nakas' });
    // The 12th is a kind the list does not name, weighed to make the parcel exact.
    const res = await h.call('saveTag', { ...pendant(0), kindId: 'CAT-005', name: 'Nakas' }, { session: s.staff });
    expect(res, JSON.stringify(res.body)).toEqual({ status: 200, body: { ok: true, id: 'TAG-9112' } });
    expect(await storedParcel(h, s)).toMatchObject({ status: 'open', verdict: 'exact', gap_net_units: 0, stopped_at: null });
    expect(await outboxOf(h, s, 'parcel.stopped')).toEqual([]);
    expect(await read(s)).toMatchObject({ verdict: 'exact', status: 'open', tagged: 12 });
    const parcel = (await h.call('readParcel', { parcelId: PARCEL }, { session: s.staff })).body.parcel as {
      manifest: Array<{ kindId: string; kind: string; count: number }>;
      pieces: Array<{ kindId: string; kind: string }>;
    };
    expect(parcel.manifest.find((m) => m.kindId === KINDS.pendant.code)).toMatchObject({ count: 1 });
    expect(parcel.pieces.find((p) => p.kindId === 'CAT-005')).toMatchObject({ kind: 'Nakas' });
    expect(parcel.pieces.filter((p) => p.kindId === KINDS.pendant.code)).toHaveLength(0);
  });
  it('S2 AC3: tags of 485.4996 g against 485.5000 g are −4/0/−4, last digit, and the parcel stays open', async () => {
    const { s } = await twelfth(-4);
    expect(await storedParcel(h, s)).toMatchObject({ status: 'open', verdict: 'last_digit', gap_gross_units: -4, gap_stone_units: 0, gap_net_units: -4 });
    expect(await read(s)).toMatchObject({ verdict: 'last_digit', gapUnits: { gross: -4, stone: 0, net: -4 }, worstG: '0.0004', worstMg: '0.4 mg' });
  });

  it('S2 AC4: BATCH-2026-044 at 485.3620 g is −1380/0/−1380, a mismatch', async () => {
    const { s } = await twelfth(-1380);
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'mismatch', gap_gross_units: -1380, gap_stone_units: 0, gap_net_units: -1380, worst_gap_units: 1380 });
    expect(await read(s)).toMatchObject({
      verdict: 'mismatch',
      gap: { grossG: '-0.1380', stoneG: '0.0000', netG: '-0.1380' },
      worstMg: '138 mg',
    });
  });

  it('S2 AC5: a gap in stones only, above the ceiling, is a mismatch', async () => {
    const { s } = await twelfth(0, 20);
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'mismatch', gap_gross_units: 0, gap_stone_units: 20, gap_net_units: -20, worst_gap_units: 20 });
  });

  it('S3 rule: staff and owner read the verdict, a karigar is forbidden and an unknown parcel is not_found', async () => {
    const { s } = await twelfth(0);
    expect(await read(s, s.owner)).toMatchObject({ verdict: 'exact', karigar: { name: 'Mahesh Soni' }, openProblem: false });
    expect(await h.call('readParcelVerdict', { parcelId: PARCEL }, { session: s.karigar })).toMatchObject({
      status: 403,
      body: { code: 'forbidden' },
    });
    expect(await h.call('readParcelVerdict', { parcelId: 'BATCH-2026-999' }, { session: s.staff })).toMatchObject({
      status: 404,
      body: { code: 'not_found' },
    });
  });

  it('S3 rule: a parcel never evaluated (seeded rows) answers the worked-out verdict and stores nothing', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await seedTags(h, s, parcelId);
    await addDraftPiece(h, s, parcelId, 'TAG-9112', { categoryCode: KINDS.pendant.code, grossUnits: 455_000, stoneUnits: 52_000 });
    expect(await read(s)).toMatchObject({ verdict: 'exact', tagged: 12, expected: 12 });
    expect(await storedParcel(h, s)).toMatchObject({ verdict: 'incomplete', evaluated_at: null });
  });
});

describe('EP-23-S2 the snapshot is part of the tag save', () => {
  describeDb('a stopping tag save whose audit write fails', () => {
    let h: Harness;
    beforeAll(async () => {
      // saveTag does not declare parcel_stopped here, so the stop's entry is refused.
      h = await startHarness({ production: true, auditKinds: { ...OPERATION_AUDIT_KINDS, saveTag: ['tag_saved', 'file_attached'] } });
    });
    afterAll(async () => {
      await h?.close();
    });
    it('S2 rule: the whole save rolls back, so no snapshot, no stop, no piece moved and no event', async () => {
      const s = await newParcelShop(h);
      const parcelId = await weighedParcel(h, s);
      await seedTags(h, s, parcelId);
      expect(await h.call('saveTag', pendant(-1380), { session: s.staff })).toMatchObject({ status: 500, body: { code: 'internal' } });
      expect(await storedParcel(h, s)).toMatchObject({ status: 'open', verdict: 'incomplete', evaluated_at: null, stopped_at: null });
      expect(await pieceStatuses(h, s, parcelId)).toEqual(Array(11).fill('draft'));
      expect(await outboxOf(h, s, 'parcel.stopped')).toEqual([]);
    });
  });
});
