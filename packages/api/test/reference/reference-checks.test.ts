/**
 * The shared server checks (EP-15-S4, S7, S8) that the tag, manifest and order-copy saves of
 * EP-19 and EP-21 call inside their transactions, and the Check HUID operation.
 */
import { contract, DomainError } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/pipeline/api-errors.js';
import type { Tx } from '../../src/pipeline/operation-transaction.js';
import { assertActiveReferences, assertStyleForMake } from '../../src/reference/reference-store.js';
import {
  assertHuidFree,
  assertTagNumberFree,
  withHuidUniqueViolations,
  withTagUniqueViolations,
} from '../../src/reference/tag-checks.js';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { newSession, newUser } from '../support/api-harness.js';
import { startUsersHarness, type UsersHarness } from '../users/user-test-helpers.js';
import { runDirect } from './direct.js';
import { addEntry, addPurity } from './reference-test-helpers.js';
describeDb('shared reference, tag and HUID checks (EP-15-S4, S7, S8)', () => {
  let h: UsersHarness;
  let karigar: string;
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    h = await startUsersHarness();
    karigar = await newSession(h.pool, h.shop, await newUser(h.pool, h.shop, { name: 'Vijay Kumar', role: 'karigar' }));
    ids.haram = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-001', name: 'Temple Haram' });
    ids.kasu = await addEntry(h.pool, h.shop, 'categories', { code: 'CAT-006', name: 'Kasu Mala', status: 'retired' });
    ids.kundan = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-003', name: 'Kundan' });
    ids.antique = await addEntry(h.pool, h.shop, 'styles', { code: 'STY-005', name: 'Antique', status: 'retired' });
    ids.p22 = await addPurity(h.pool, h.shop, { code: 'PUR-002', label: '22K', fineness: 916 });
    await addPiece(h.pool, h.shop, 'TAG-8841', { huid: '4T71M9' });
    await addPiece(h.pool, h.shop, 'TAG-2026-8841', { huid: '9X82K1' });
    const billed = await addPiece(h.pool, h.shop, 'TAG-7914');
    const scrapped = await addPiece(h.pool, h.shop, 'TAG-7915');
    await h.pool.query(`update pieces set status = 'billed' where id = $1`, [billed]);
    await h.pool.query(`update pieces set status = 'scrapped' where id = $1`, [scrapped]);
  });
  afterAll(async () => {
    await h?.close();
  });
  const at = new Date('2026-11-21T10:00:00Z');
  const direct = <T>(fn: (tx: Tx) => Promise<T>) => runDirect(h.pool, h.shop, at, (tx) => fn(tx));
  const refusal = async (promise: Promise<unknown>) => {
    const err = await promise.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err, 'expected a refusal').toBeInstanceOf(Error);
    const { field, message, code } = err as ValidationError;
    return { code, field, message };
  };
  describe('S4: a stored value must be an active list entry', () => {
    it('AC1: a purity code that names no purity is a validation refusal naming the field', async () => {
      expect(await refusal(direct((tx) => assertActiveReferences(tx, h.shop, { purityId: 'PUR-999' })))).toEqual({
        code: 'validation',
        field: 'purityId',
        message: 'Pick a purity from the list.',
      });
    });
    it('resolves active codes to the entries, keyed like the input', async () => {
      expect(await direct((tx) => assertActiveReferences(tx, h.shop, { categoryId: 'CAT-001', styleId: 'STY-003', purityId: 'PUR-002' }))).toEqual({
        categoryId: ids.haram,
        styleId: ids.kundan,
        purityId: ids.p22,
      });
    });
    it('AC2: a retired style on a new tag or order copy is refused, saying it is no longer on the list', async () => {
      expect(await refusal(direct((tx) => assertActiveReferences(tx, h.shop, { styleId: 'STY-005' })))).toEqual({
        code: 'validation',
        field: 'styleId',
        message: 'Antique is no longer on the style list.',
      });
    });
    it('AC3: a retired category already on the record (the manifest row) is accepted', async () => {
      expect(await direct((tx) => assertActiveReferences(tx, h.shop, { categoryId: 'CAT-006' }, { categoryId: ids.kasu }))).toEqual({
        categoryId: ids.kasu,
      });
      // A different record that does not hold it yet is refused.
      expect((await refusal(direct((tx) => assertActiveReferences(tx, h.shop, { categoryId: 'CAT-006' }, { categoryId: ids.haram })))).message).toBe(
        'Kasu Mala is no longer on the category list.',
      );
    });
    it('AC4: a lead item with free-text style and no style entry may be saved, but not routed to make', () => {
      expect(() => assertStyleForMake(null)).toThrow(DomainError);
      expect(() => assertStyleForMake(null)).toThrow('Pick a style from the list before this item is made.');
      expect(() => assertStyleForMake(ids.kundan)).not.toThrow();
    });
    it('AC5: the words "Temple Haram" in place of a category id are refused by the contract', () => {
      const parsed = contract.createDesign.input.safeParse({ name: 'Haram', categoryId: 'Temple Haram', styleId: 'STY-003' });
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0]?.path).toEqual(['categoryId']);
    });
  });
  describe('S7: a tag number used on another piece is refused', () => {
    const used = { code: 'validation', field: 'tagNo', message: 'TAG-8841 is already used on another piece.' };
    it('AC1: TAG-8841 is refused', async () => {
      expect(await refusal(direct((tx) => assertTagNumberFree(tx, h.shop, 'TAG-8841')))).toEqual(used);
    });
    it('AC2: " tag-8841 " is trimmed and upper-cased first, and refused the same way', async () => {
      expect(await refusal(direct((tx) => assertTagNumberFree(tx, h.shop, ' tag-8841 ')))).toEqual(used);
    });
    it('AC3: an empty tag number is refused', async () => {
      expect(await refusal(direct((tx) => assertTagNumberFree(tx, h.shop, '  ')))).toEqual({
        code: 'validation',
        field: 'tagNo',
        message: 'Give the piece a tag number.',
      });
    });
    it('AC4: a number on a billed or scrapped piece is never reused', async () => {
      for (const tag of ['TAG-7914', 'TAG-7915']) {
        expect((await refusal(direct((tx) => assertTagNumberFree(tx, h.shop, tag)))).message).toBe(`${tag} is already used on another piece.`);
      }
    });
    it('passes a free number, normalised, and the piece being saved itself', async () => {
      expect(await direct((tx) => assertTagNumberFree(tx, h.shop, ' tag-1126-9405 '))).toBe('TAG-1126-9405');
      const { rows } = await h.pool.query('select id from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-8841']);
      expect(await direct((tx) => assertTagNumberFree(tx, h.shop, 'TAG-8841', rows[0].id))).toBe('TAG-8841');
    });
    it('AC5: two saves of one new number at the same moment: the index lets one through, the other gets the sentence', async () => {
      const save = () =>
        direct(async (tx) => {
          const tag = await assertTagNumberFree(tx, h.shop, 'TAG-1126-9600');
          await withTagUniqueViolations(tag, () =>
            tx.client.query(
              `insert into pieces (shop_id, location_id, tag_no, name, gross_units, stone_units, status)
               values ($1, $2, $3, 'Race', 1, 0, 'draft')`,
              [h.shop.shopId, h.shop.locationId, tag],
            ),
          );
          return tag;
        });
      const results = await Promise.allSettled([save(), save()]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(ValidationError);
      expect(lost.reason.message).toBe('TAG-1126-9600 is already used on another piece.');
      const { rows } = await h.pool.query('select count(*)::int as n from pieces where shop_id = $1 and tag_no = $2', [h.shop.shopId, 'TAG-1126-9600']);
      expect(rows[0].n).toBe(1);
    });
  });
  describe('S8: HUID format and uniqueness', () => {
    const check = (body: Record<string, unknown>, session = h.session) => h.call('checkHuid', body, { session });
    const formatRefusal = { status: 400, body: { code: 'validation', field: 'huid', message: 'A HUID is 6 letters and digits, like 9X82K1.' } };
    it('AC1: "9X82K" (5 characters) is refused with the rule', async () => {
      expect(await check({ huid: '9X82K' })).toEqual(formatRefusal);
    });
    it('AC2: "4t71m9 " is trimmed and upper-cased and accepted when no other piece holds it', async () => {
      expect(await check({ huid: '4t71m9 ', tagNo: 'TAG-8841' })).toEqual({ status: 200, body: { ok: true, huid: '4T71M9' } });
      expect(await check({ huid: '7k2p0a' }, h.owner)).toEqual({ status: 200, body: { ok: true, huid: '7K2P0A' } });
    });
    it('AC3: "4T71-M9" and "4T71M9X" are refused for the wrong characters or length', async () => {
      expect(await check({ huid: '4T71-M9' })).toEqual(formatRefusal);
      expect(await check({ huid: '4T71M9X' })).toEqual(formatRefusal);
    });
    it('AC4: a HUID already on TAG-2026-8841 is refused naming that piece (Q3: unique across the shop)', async () => {
      expect(await check({ huid: '9x82k1', tagNo: 'TAG-1126-9405' })).toEqual({
        status: 400,
        body: { code: 'validation', field: 'huid', message: '9X82K1 is already on TAG-2026-8841.' },
      });
      expect((await refusal(direct((tx) => assertHuidFree(tx, h.shop, '9X82K1')))).message).toBe('9X82K1 is already on TAG-2026-8841.');
    });
    it('an empty HUID passes as none, and two pieces may both have no HUID (Q3)', async () => {
      expect(await check({ huid: '' })).toEqual({ status: 200, body: { ok: true, huid: null } });
      expect(await direct((tx) => assertHuidFree(tx, h.shop, null))).toBeNull();
      await addPiece(h.pool, h.shop, 'TAG-NULL-1');
      await addPiece(h.pool, h.shop, 'TAG-NULL-2');
    });
    it('two saves of one HUID at the same moment: the index lets one through, the other gets the sentence', async () => {
      const save = (tag: string) =>
        direct(async (tx) => {
          const huid = (await assertHuidFree(tx, h.shop, '5M3Q8Z')) as string;
          await withHuidUniqueViolations(tx, h.shop, huid, () =>
            tx.client.query(
              `insert into pieces (shop_id, location_id, tag_no, name, huid, gross_units, stone_units, status)
               values ($1, $2, $3, 'Race', $4, 1, 0, 'draft')`,
              [h.shop.shopId, h.shop.locationId, tag, huid],
            ),
          );
        });
      const results = await Promise.allSettled([save('TAG-1126-9701'), save('TAG-1126-9702')]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      const lost = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
      expect(lost.reason).toBeInstanceOf(ValidationError);
      expect(lost.reason.message).toMatch(/^5M3Q8Z is already on TAG-1126-970[12]\.$/);
    });
    it('a karigar is refused', async () => {
      expect(await check({ huid: '4T71M9' }, karigar)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    });
  });
});
