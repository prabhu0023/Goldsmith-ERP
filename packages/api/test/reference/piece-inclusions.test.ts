/**
 * Itemised inclusions of a piece in grams or carats (EP-15-S9). The tag save of EP-21 calls the
 * store inside its own transaction; here the store runs directly, with rows parsed by the shared
 * contract schema as the operation would receive them. No conversion between carats and grams
 * exists: both figures are typed.
 */
import { formatInclusion, inclusionRowInput } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ValidationError } from '../../src/pipeline/api-errors.js';
import { type InclusionRowUnits, readPieceInclusions, replacePieceInclusions } from '../../src/reference/piece-inclusions.js';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { runDirect } from './direct.js';
import { addInclusionType } from './reference-test-helpers.js';
describeDb('piece inclusions (EP-15-S9)', () => {
  let h: UsersHarness;
  let piece: string;
  beforeAll(async () => {
    h = await startUsersHarness();
    await addInclusionType(h.pool, h.shop, { code: 'INC-001', name: 'stones', unit: 'ct', sortOrder: 1 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-002', name: 'lac', unit: 'g', sortOrder: 2 });
    await addInclusionType(h.pool, h.shop, { code: 'INC-003', name: 'pearls', unit: 'g', sortOrder: 3 });
    piece = await addPiece(h.pool, h.shop, 'TAG-9110');
  });
  afterAll(async () => {
    await h?.close();
  });
  const at = new Date('2026-11-21T10:00:00Z');
  const row = (over: Record<string, unknown>): InclusionRowUnits =>
    inclusionRowInput.parse({ inclusionTypeId: 'INC-002', label: 'Lac and foil', weightG: '1.1500', ...over });
  const save = (rows: InclusionRowUnits[], pieceId = piece) => runDirect(h.pool, h.shop, at, (tx) => replacePieceInclusions(tx, h.shop, pieceId, rows));
  const refusal = async (promise: Promise<unknown>) => {
    const err = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err, 'expected a refusal').toBeInstanceOf(ValidationError);
    return err as ValidationError;
  };
  const stored = async (pieceId = piece) =>
    (await h.pool.query('select position, label, weight_units, carat_units from piece_inclusions where piece_id = $1 order by position', [pieceId])).rows;
  it('AC1: "Emerald 3.100 cts" with a gram figure of 0.6200 g stores carats 3100 and weight 6200, and reads back as both', async () => {
    await save([row({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '0.6200', carats: '3.100' })]);
    expect(await stored()).toEqual([{ position: 0, label: 'Emerald', weight_units: 6200, carat_units: 3100 }]);
    const [read] = await readPieceInclusions(h.pool, piece);
    expect(read).toEqual({
      position: 0,
      inclusionTypeId: 'INC-001',
      inclusionType: 'stones',
      unit: 'ct',
      label: 'Emerald',
      weightUnits: 6200,
      caratUnits: 3100,
    });
    expect(formatInclusion(read)).toBe('Emerald 3.100 cts · 0.6200 g');
  });
  it('AC2: "Lac and foil 1.150 g" for a gram type stores weight 11500 and no carat figure', async () => {
    await save([row({})]);
    expect(await stored()).toEqual([{ position: 0, label: 'Lac and foil', weight_units: 11500, carat_units: null }]);
    expect(formatInclusion((await readPieceInclusions(h.pool, piece))[0])).toBe('Lac and foil 1.1500 g');
  });
  it('AC3: a carat figure on a gram type, or none on a carat type, is refused as validation and nothing is stored', async () => {
    await save([row({})]);
    const withCarats = await refusal(save([row({ carats: '1.000' })]));
    expect(withCarats).toMatchObject({ field: 'inclusions.0.carats', message: 'Lac and foil is weighed in grams; leave the carats empty.' });
    const without = await refusal(save([row({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '0.6200' })]));
    expect(without).toMatchObject({ field: 'inclusions.0.carats', message: 'Give the carats for Emerald; stones are weighed in carats.' });
    // A later row's refusal leaves the earlier rows and the stored ones as they were.
    await refusal(save([row({ label: 'Fine' }), row({ inclusionTypeId: 'INC-001', label: 'Bad' })]));
    expect(await stored()).toEqual([{ position: 0, label: 'Lac and foil', weight_units: 11500, carat_units: null }]);
  });
  it('AC4: a gram figure with more than four decimals is refused by the contract, never rounded', () => {
    const parsed = inclusionRowInput.safeParse({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '0.62005', carats: '3.100' });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0].path).toEqual(['weightG']);
    expect(inclusionRowInput.safeParse({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '0.6200', carats: '3.1005' }).success).toBe(false);
    expect(inclusionRowInput.safeParse({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: 0.62, carats: '3.100' }).success).toBe(false);
    expect(inclusionRowInput.safeParse({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '-0.6200', carats: '3.100' }).success).toBe(false);
    expect(inclusionRowInput.safeParse({ inclusionTypeId: 'Emerald', label: 'Emerald', weightG: '0.6200', carats: '3.100' }).success).toBe(false);
  });
  it('AC5: five inclusion rows come back in stored position order', async () => {
    const pieceId = await addPiece(h.pool, h.shop, 'TAG-9111');
    const labels = ['Ruby', 'Emerald', 'Kemp', 'Pearl drop', 'Lac'];
    await save(
      [
        row({ inclusionTypeId: 'INC-001', label: 'Ruby', weightG: '0.2000', carats: '1.000' }),
        row({ inclusionTypeId: 'INC-001', label: 'Emerald', weightG: '0.6200', carats: '3.100' }),
        row({ inclusionTypeId: 'INC-002', label: 'Kemp', weightG: '0.3000' }),
        row({ inclusionTypeId: 'INC-003', label: 'Pearl drop', weightG: '0.4000' }),
        row({ label: 'Lac' }),
      ],
      pieceId,
    );
    const rows = await readPieceInclusions(h.pool, pieceId);
    expect(rows.map((r) => [r.position, r.label])).toEqual(labels.map((l, i) => [i, l]));
    expect(rows).toHaveLength(5);
    // A second save replaces the rows, in the new order.
    await save([row({ label: 'Lac' }), row({ inclusionTypeId: 'INC-003', label: 'Pearl drop', weightG: '0.4000' })], pieceId);
    expect((await readPieceInclusions(h.pool, pieceId)).map((r) => r.label)).toEqual(['Lac', 'Pearl drop']);
  });
  it('an unknown inclusion type, a retired one and an empty label are refused; a retired type the piece already holds stays valid', async () => {
    const pieceId = await addPiece(h.pool, h.shop, 'TAG-9112');
    expect(await refusal(save([row({ inclusionTypeId: 'INC-404' })], pieceId))).toMatchObject({
      field: 'inclusions.0.inclusionTypeId',
      message: 'Pick a inclusion type from the list.',
    });
    expect(await refusal(save([row({ label: '  ' })], pieceId))).toMatchObject({ field: 'inclusions.0.label', message: 'Say what the inclusion is.' });
    await save([row({ inclusionTypeId: 'INC-003', label: 'Pearl' })], pieceId);
    await h.pool.query(`update inclusion_types set status = 'retired' where shop_id = $1 and code = 'INC-003'`, [h.shop.shopId]);
    expect(await refusal(save([row({ inclusionTypeId: 'INC-003', label: 'Pearl' }), row({ inclusionTypeId: 'INC-003', label: 'Another' })], await addPiece(h.pool, h.shop, 'TAG-9113')))).toMatchObject({
      message: 'pearls is no longer on the inclusion type list.',
    });
    await save([row({ inclusionTypeId: 'INC-003', label: 'Pearl', weightG: '0.5000' })], pieceId);
    expect((await readPieceInclusions(h.pool, pieceId)).map((r) => [r.label, r.weightUnits])).toEqual([['Pearl', 5000]]);
  });
  it('the table refuses a negative weight and holds no conversion: the gram and carat figures are independent', async () => {
    const pieceId = await addPiece(h.pool, h.shop, 'TAG-9114');
    await expect(
      h.pool.query(
        `insert into piece_inclusions (shop_id, piece_id, position, inclusion_type_id, label, weight_units)
         select $1, $2, 0, id, 'x', -1 from inclusion_types where shop_id = $1 and code = 'INC-002'`,
        [h.shop.shopId, pieceId],
      ),
    ).rejects.toThrow();
    // The same carat figure may carry any gram figure.
    await save([row({ inclusionTypeId: 'INC-001', label: 'A', weightG: '0.2000', carats: '1.000' }), row({ inclusionTypeId: 'INC-001', label: 'B', weightG: '0.9000', carats: '1.000' })], pieceId);
    expect((await readPieceInclusions(h.pool, pieceId)).map((r) => [r.caratUnits, r.weightUnits])).toEqual([[1000, 2000], [1000, 9000]]);
  });
});
