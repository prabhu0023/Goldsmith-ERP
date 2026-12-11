/**
 * The stone slip on a tag: itemised stones and wax must add up to the stone weight, so wax is
 * taken off the gross, and reads and the audit carry the lines.
 */
import { PARCEL_MESSAGES } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { auditOf, newParcelShop, type ParcelShop, saveTag, weighedParcel } from './parcel-test-helpers.js';

describeDb('tag stone slip', () => {
  let h: Harness;
  let s: ParcelShop;
  let types: Record<string, string>;
  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newParcelShop(h);
    await weighedParcel(h, s);
    const { rows } = await h.pool.query<{ code: string; name: string }>(
      `insert into inclusion_types (shop_id, code, name, unit, sort_order, kundan_only)
       values ($1,'INC-901','Stones','g',1,false), ($1,'INC-902','Pearls','g',2,false), ($1,'INC-903','Real ruby','g',3,true)
       returning code, name`,
      [s.shop.shopId],
    );
    types = Object.fromEntries(rows.map((r) => [r.name, r.code]));
  });
  afterAll(async () => {
    await h?.close();
  });
  const line = (name: string, weightG: string) => ({ inclusionTypeId: types[name], label: name, weightG });

  it('saves the lines, reads them back, takes wax off the gross and audits them', async () => {
    const res = await saveTag(h, s, { inclusions: [line('Stones', '4.1000'), line('Pearls', '2.0000')], waxG: '1.2500', stoneG: '7.3500' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    const read = await h.call('readParcel', { parcelId: 'BATCH-2026-044' }, { session: s.staff });
    const piece = (read.body.parcel as { pieces: Array<Record<string, unknown>> }).pieces[0];
    expect(piece.stones).toEqual([
      expect.objectContaining({ type: 'Stones', weightG: '4.1000' }),
      expect.objectContaining({ type: 'Pearls', weightG: '2.0000' }),
    ]);
    expect(piece.waxG).toBe('1.2500');
    expect(piece.netG).toBe('77.1500');
    const audit = await auditOf(h, s, 'TAG-9108');
    expect(JSON.stringify(audit[0].after)).toContain('INC-902 20000');
  });

  it('refuses lines that do not add up to the stone weight', async () => {
    const res = await saveTag(h, s, { tagNo: 'TAG-9109', inclusions: [line('Stones', '4.0000')] });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(PARCEL_MESSAGES.stonesTotalMismatch);
  });

  it('refuses lines whose total leaves the wax out of the stone weight', async () => {
    const res = await saveTag(h, s, { tagNo: 'TAG-9111', inclusions: [line('Stones', '4.1000'), line('Pearls', '2.0000')], waxG: '1.2500' });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(PARCEL_MESSAGES.stonesTotalMismatch);
  });
  it('refuses one stone type listed twice', async () => {
    const res = await saveTag(h, s, { tagNo: 'TAG-9110', inclusions: [line('Stones', '3.0000'), line('Stones', '3.1000')] });
    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).toContain(PARCEL_MESSAGES.stoneTypeTwice);
  });

  it('listReference carries kundanOnly', async () => {
    const res = await h.call('listReference', { list: 'inclusionTypes' }, { session: s.staff });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(JSON.stringify(res.body)).toContain('"kundanOnly":true');
  });
});
