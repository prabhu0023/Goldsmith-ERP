/**
 * A billed piece is frozen at the database (EP-26-S10 AC4): a direct update of its weights,
 * stone count, purity, HUID, name, tag number or status is refused with SQLSTATE 23514, whoever
 * writes it. Other columns stay writable. The service guards (EP-22 assertPieceWritable, the tag
 * save) refuse first and are tested in freeze.test.ts and here for the tag save.
 */
import { notInParcelMessage } from '@goldsmith/shared';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb, expectPgError } from '../db/db-test-helpers.js';
import { addDraftPieces, KINDS, newParcelShop, pieceVersion, refused, TAG_9108, weighedParcel } from '../parcels/parcel-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { seedPiece } from './stock-test-helpers.js';
describeDb('billed piece freeze (EP-26-S10)', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true });
  });
  afterAll(async () => {
    await h?.close();
  });
  const update = (tag: string, set: string, value: unknown) =>
    h.pool.query(`update pieces set ${set} = $3 where shop_id = $1 and tag_no = $2`, [h.shop.shopId, tag, value]);
  const FROZEN: Array<[column: string, value: unknown]> = [
    ['gross_units', 1],
    ['stone_units', 1],
    ['stone_count', 3],
    ['purity', '18K'],
    ['purity_id', randomUUID()],
    ['huid', 'ZZ9999'],
    ['name', 'Renamed'],
    ['tag_no', 'TAG-0001'],
    ['status', 'in_stock'],
  ];
  it('S10 AC4: a direct update of each frozen column on a billed piece fails with 23514', async () => {
    await seedPiece(h, 'TAG-8841', { status: 'billed' });
    for (const [column, value] of FROZEN) await expectPgError(update('TAG-8841', column, value), '23514');
    const { rows } = await h.pool.query('select gross_units, status, name, tag_no from pieces where shop_id = $1 and tag_no = $2', [
      h.shop.shopId,
      'TAG-8841',
    ]);
    expect(rows).toEqual([{ gross_units: 486500, status: 'billed', name: 'Test piece', tag_no: 'TAG-8841' }]);
  });

  it('refuses a statement that changes a frozen column together with an allowed one, and changes nothing', async () => {
    await seedPiece(h, 'TAG-8842', { status: 'billed' });
    await expectPgError(
      h.pool.query(`update pieces set note = 'x', gross_units = 1 where shop_id = $1 and tag_no = 'TAG-8842'`, [h.shop.shopId]),
      '23514',
    );
    const { rows } = await h.pool.query('select note, gross_units from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-8842']);
    expect(rows).toEqual([{ note: null, gross_units: 486500 }]);
  });

  it('allows a write that leaves the frozen columns as they are, and the other columns', async () => {
    await seedPiece(h, 'TAG-8843', { status: 'billed' });
    await h.pool.query(`update pieces set note = 'Sold at the counter', gross_units = 486500, status = 'billed' where shop_id = $1 and tag_no = 'TAG-8843'`, [
      h.shop.shopId,
    ]);
    const { rows } = await h.pool.query('select note, version from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-8843']);
    expect(rows[0].note).toBe('Sold at the counter');
    expect(rows[0].version).toBeGreaterThan(1);
  });

  it('leaves pieces that are not billed writable, and lets a piece become billed', async () => {
    await seedPiece(h, 'TAG-8844');
    await update('TAG-8844', 'gross_units', 400000);
    await update('TAG-8844', 'status', 'billed');
    await expectPgError(update('TAG-8844', 'gross_units', 1), '23514');
    await seedPiece(h, 'TAG-8845', { status: 'stopped' });
    await update('TAG-8845', 'name', 'Stopped but writable here');
  });

  it('refuses a tag save on a billed piece with the not-in-this-parcel sentence, before the trigger', async () => {
    const s = await newParcelShop(h);
    const parcelId = await weighedParcel(h, s);
    await addDraftPieces(h, s, parcelId, [KINDS.haram.code], 9108);
    await h.pool.query(`update pieces set status = 'billed', sold_at = now() where shop_id = $1 and tag_no = 'TAG-9108'`, [s.shop.shopId]);
    const res = await h.call(
      'updateTag',
      { ...TAG_9108, tagNo: 'TAG-9108', version: await pieceVersion(h, s, 'TAG-9108'), grossG: '84.4000' },
      { session: s.staff },
    );
    expect(res).toEqual(refused(notInParcelMessage('TAG-9108')));
    const { rows } = await h.pool.query('select gross_units, status from pieces where shop_id = $1 and tag_no = $2', [s.shop.shopId, 'TAG-9108']);
    expect(rows[0].status).toBe('billed');
    expect(rows[0].gross_units).not.toBe(844000);
  });
});
