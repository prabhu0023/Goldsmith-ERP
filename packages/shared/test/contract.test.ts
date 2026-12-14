import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  assertCanMarkLost,
  CONTRACT_VERSION,
  contract,
  DomainError,
  defineOperation,
  ERROR_CODES,
  isNonNegativeWeightG,
  okResult,
  signedWeightG,
  weightG,
} from '../src/index.js';
import type { LeadState } from '../src/index.js';

/** Unwrap optional / nullable wrappers to the schema underneath. */
function unwrap(schema: z.ZodType): z.ZodType {
  let s = schema;
  while (s instanceof z.ZodOptional || s instanceof z.ZodNullable) s = s.unwrap() as z.ZodType;
  return s;
}

/** Every [key, schema] pair in an input, recursing into objects and arrays. */
function walk(schema: z.ZodType, out: Array<[string, z.ZodType]> = []): Array<[string, z.ZodType]> {
  const s = unwrap(schema);
  if (s instanceof z.ZodObject) {
    for (const [key, child] of Object.entries(s.shape as Record<string, z.ZodType>)) {
      out.push([key, child]);
      walk(child, out);
    }
  } else if (s instanceof z.ZodArray) {
    walk(s.element as z.ZodType, out);
  }
  return out;
}

const operations = Object.values(contract);

describe('operation contract (EP-03-S1)', () => {
  it('has a non-empty version', () => {
    expect(typeof CONTRACT_VERSION).toBe('string');
    expect(CONTRACT_VERSION.length).toBeGreaterThan(0);
  });

  it('never lets an input carry by / actor / at / time', () => {
    for (const op of operations) {
      const keys = walk(op.input).map(([k]) => k);
      for (const banned of ['by', 'actor', 'at', 'time']) expect(keys, op.name).not.toContain(banned);
    }
  });

  it('declares every weight field (…G) with weightG (or nonNegativeWeightG), or signedWeightG only for …DeltaG / …GapG', () => {
    for (const op of operations) {
      for (const [key, schema] of walk(op.input)) {
        if (!key.endsWith('G')) continue;
        const expected = /(DeltaG|GapG)$/.test(key) ? signedWeightG : weightG;
        const actual = unwrap(schema);
        if (expected === weightG && isNonNegativeWeightG(actual)) continue;
        expect(actual, `${op.name}.${key}`).toBe(expected);
      }
    }
  });

  it('keeps money (…INR) nullable and unused by EP-03 operations', () => {
    for (const op of operations) {
      for (const [key, schema] of walk(op.input)) {
        if (key.endsWith('INR')) expect(schema.safeParse(null).success, `${op.name}.${key}`).toBe(true);
      }
      expect(walk(op.input).filter(([k]) => k.endsWith('INR')), op.name).toEqual([]);
    }
  });

  it('EP-18: the pool inputs parse grams to units, the adjustment is signed and its reason is 3 to 500 characters', () => {
    expect(contract.createOpeningEntry.input.parse({ amountG: '812.5800' })).toEqual({ amountG: 8125800 });
    expect(contract.createAdjustmentEntry.input.parse({ adjustmentDeltaG: '-0.4000', reason: ' Safe recount 2 Nov ' })).toEqual({
      adjustmentDeltaG: -4000,
      reason: 'Safe recount 2 Nov',
    });
    expect(contract.createOpeningEntry.input.safeParse({ amountG: '-1.0000' }).success).toBe(false);
    for (const reason of ['ok', '   ', 'x'.repeat(501)]) {
      expect(contract.createAdjustmentEntry.input.safeParse({ adjustmentDeltaG: '1.0000', reason }).success, reason).toBe(false);
    }
    expect(contract.listPoolEntries.input.safeParse({}).success).toBe(true);
    expect(contract.readPoolBalance.kind).toBe('read');
  });
  it('EP-14: the scale operations have their kinds and the ceiling takes at most 5000 weighings', () => {
    expect(contract.listScales.kind).toBe('list');
    expect(contract.readMyLastScale.kind).toBe('read');
    expect(contract.setMyLastScale.kind).toBe('command');
    expect(contract.computeCeiling.kind).toBe('read');
    const weighings = (n: number) => Array.from({ length: n }, () => ({ scaleId: 'SC-BENCH' }));
    expect(contract.computeCeiling.input.safeParse({ weighings: weighings(5000) }).success).toBe(true);
    expect(contract.computeCeiling.input.safeParse({ weighings: weighings(5001) }).success).toBe(false);
    expect(contract.setMyLastScale.input.safeParse({ scaleId: '  ' }).success).toBe(false);
  });
  it('EP-14: the owner operations take the typed fields and refuse any the server sets', () => {
    expect(contract.createScale.kind).toBe('create');
    expect(contract.updateScale.kind).toBe('command');
    expect(contract.updateScaleStatus.kind).toBe('command');
    const fields = { name: 'Counter 2 balance', readability: '0.001', capacity: '200' };
    expect(contract.createScale.input.safeParse(fields).success).toBe(true);
    for (const extra of [{ id: 'SC-9' }, { status: 'retired' }, { version: 3 }, { locationId: 'x' }, { shopId: 'x' }]) {
      expect(contract.createScale.input.safeParse({ ...fields, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    expect(contract.createScale.input.safeParse({ ...fields, capacity: 200 }).success).toBe(false);
    expect(contract.updateScale.input.safeParse({ ...fields, scaleId: 'SC-001', version: 1 }).success).toBe(true);
    expect(contract.updateScale.input.safeParse({ ...fields, scaleId: 'SC-001' }).success).toBe(false);
    expect(contract.updateScaleStatus.input.safeParse({ scaleId: 'SC-001', version: 1, status: 'retired' }).success).toBe(true);
    expect(contract.updateScaleStatus.input.safeParse({ scaleId: 'SC-001', version: 1, status: 'sold' }).success).toBe(false);
  });
  it('EP-14-S8: the assignment takes a scale, a version and a counter or null, and nothing else', () => {
    expect(contract.updateScaleAssignment.kind).toBe('command');
    const ok = { scaleId: 'SC-001', version: 1, counterKey: 'Counter 2' };
    expect(contract.updateScaleAssignment.input.safeParse(ok).success).toBe(true);
    expect(contract.updateScaleAssignment.input.safeParse({ ...ok, counterKey: null }).success).toBe(true);
    expect(contract.updateScaleAssignment.input.safeParse({ scaleId: 'SC-001', version: 1 }).success).toBe(false);
    expect(contract.updateScaleAssignment.input.safeParse({ ...ok, branch: 'B1' }).success).toBe(false);
  });
  it('does not expose prototype-only actions such as rememberScale (EP-03-S3)', () => {
    expect('rememberScale' in contract).toBe(false);
  });

  it('lists the ten error codes', () => {
    expect([...ERROR_CODES]).toEqual([
      'validation',
      'unauthenticated',
      'forbidden',
      'not_found',
      'conflict',
      'rule_refused',
      'pool_insufficient',
      'opening_exists',
      'rate_limited',
      'internal',
    ]);
  });

  it('refuses an operation input that declares a server-set key', () => {
    const bad = z.object({ leadId: z.string(), by: z.string() });
    expect(() =>
      // @ts-expect-error by is server-set and refused by the type too
      defineOperation({ name: 'bad', kind: 'command', input: bad, result: okResult, errors: ['validation'] }),
    ).toThrow(/by/);
  });

  it('validates markLeadLost input and strips unknown fields', () => {
    const input = contract.markLeadLost.input;
    expect(input.safeParse({ leadId: '' }).success).toBe(false);
    expect(input.safeParse({}).success).toBe(false);
    expect(input.parse({ leadId: ' LD-2026-214 ', by: 'someone' })).toEqual({ leadId: 'LD-2026-214' });
  });

  it('EP-30: stockOut takes an optional leadId and customerId and is still strict', () => {
    const input = contract.stockOut.input;
    const base = { tagNos: ['TAG-1'], reference: 'BB-1', invoiceNo: 'INV-1' };
    expect(input.safeParse(base).success).toBe(true);
    expect(input.parse({ ...base, leadId: ' LD-2026-1 ', customerId: 'CU-009' })).toMatchObject({ leadId: 'LD-2026-1', customerId: 'CU-009' });
    expect(input.safeParse({ ...base, leadId: '' }).success).toBe(false);
    expect(input.safeParse({ ...base, amount: 5 }).success).toBe(false);
  });

  it('EP-30: unlinkLeadLine takes an optional tagNo', () => {
    const input = contract.unlinkLeadLine.input;
    expect(input.safeParse({ leadId: 'LD-2026-1', lineNo: 0 }).success).toBe(true);
    expect(input.parse({ leadId: 'LD-2026-1', lineNo: 0, tagNo: ' TAG-1 ' })).toMatchObject({ tagNo: 'TAG-1' });
    expect(input.safeParse({ leadId: 'LD-2026-1', lineNo: 0, tagNo: '' }).success).toBe(false);
  });
});

describe('weightG', () => {
  it('parses a four-decimal gram string to integer units', () => {
    expect(weightG.parse('12.3456')).toBe(123456);
  });

  it.each(['12.34567', '12,3a'])('refuses %s without rounding', (text) => {
    const r = weightG.safeParse(text);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Enter grams with up to four decimals, e.g. 12.3456');
  });

  it('refuses a JSON number', () => {
    expect(weightG.safeParse(12.34).success).toBe(false);
  });
  it.each(['0', '0.0000'])('accepts zero (%s)', (text) => {
    expect(weightG.parse(text)).toBe(0);
  });
  it.each(['-12.3456', '-0.0001', '-1'])('refuses the negative weight %s', (text) => {
    const r = weightG.safeParse(text);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Weight cannot be negative');
  });
  it('treats "-0" as zero, not as a negative weight', () => {
    expect(weightG.parse('-0.0000')).toBe(0);
  });
  it('names the field when used in an object', () => {
    const r = z.object({ grossG: weightG }).safeParse({ grossG: '-1.0000' });
    expect(r.error?.issues[0]?.path).toEqual(['grossG']);
  });
});
describe('signedWeightG', () => {
  it.each([
    ['-0.0400', -400],
    ['12.3456', 123456],
    ['0', 0],
  ])('parses %s to %i units', (text, units) => {
    expect(signedWeightG.parse(text)).toBe(units);
  });
  it.each(['-12.34567', '+1', '-', '1,2'])('refuses %s like weightG does', (text) => {
    const r = signedWeightG.safeParse(text);
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toBe('Enter grams with up to four decimals, e.g. 12.3456');
  });
  it('refuses a JSON number', () => {
    expect(signedWeightG.safeParse(-0.04).success).toBe(false);
  });
});

describe('assertCanMarkLost', () => {
  it('refuses a converted lead with a sentence', () => {
    expect(() => assertCanMarkLost('converted')).toThrow(DomainError);
    expect(() => assertCanMarkLost('converted')).toThrow('A converted lead cannot be marked lost.');
  });

  it.each<LeadState>(['opened', 'being_worked', 'needs_glance', 'lost'])('allows %s', (state) => {
    expect(() => assertCanMarkLost(state)).not.toThrow();
  });
});
describe('on approval operations', () => {
  const memo = { customerId: 'CU-101', dueDate: '2026-12-20', tagNos: ['TAG-8841'] };
  it('have their kinds', () => {
    expect(contract.createApproval.kind).toBe('create');
    expect(contract.listApprovals.kind).toBe('list');
    expect(contract.readApproval.kind).toBe('read');
    expect(contract.returnApprovalPiece.kind).toBe('command');
    expect(contract.ownerDecideApprovalReturn.kind).toBe('command');
  });
  it('createApproval takes the typed fields, trims text and refuses keys it does not know (no price or amount)', () => {
    expect(contract.createApproval.input.parse({ ...memo, leadId: ' LD-2026-1 ', note: ' For the wedding ' })).toEqual({
      ...memo,
      leadId: 'LD-2026-1',
      note: 'For the wedding',
    });
    for (const extra of [{ amountINR: 100 }, { price: 1 }, { status: 'closed' }]) {
      expect(contract.createApproval.input.safeParse({ ...memo, ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    expect(contract.createApproval.input.safeParse({ ...memo, note: 'x'.repeat(501) }).success).toBe(false);
    expect(contract.createApproval.input.safeParse({ customerId: 'CU-101', tagNos: [] }).success).toBe(false);
  });
  it('createApproval leaves an empty list and a blank customer to the handler, and the due date is a text of up to 32 characters', () => {
    expect(contract.createApproval.input.safeParse({ ...memo, tagNos: [], customerId: '' }).success).toBe(true);
    expect(contract.createApproval.input.safeParse({ ...memo, dueDate: '' }).success).toBe(true);
    expect(contract.createApproval.input.safeParse({ ...memo, dueDate: 'x'.repeat(33) }).success).toBe(false);
    expect(contract.createApproval.input.safeParse({ ...memo, dueDate: 20261220 }).success).toBe(false);
  });
  it('listApprovals defaults to open memos and takes a status, a lead and a customer', () => {
    expect(contract.listApprovals.input.parse({})).toEqual({ status: 'open' });
    expect(contract.listApprovals.input.parse({ status: 'all', leadId: 'LD-2026-1', customerId: 'CU-101', pageSize: 5 })).toMatchObject({ status: 'all' });
    expect(contract.listApprovals.input.safeParse({ status: 'done' }).success).toBe(false);
    expect(contract.listApprovals.input.safeParse({ extra: 1 }).success).toBe(false);
  });
  it('returnApprovalPiece parses the gross to units and refuses five decimals', () => {
    const base = { approvalId: 'APR-2026-001', tagNo: 'TAG-8841', scaleId: 'SC-BENCH' };
    expect(contract.returnApprovalPiece.input.parse({ ...base, grossG: '48.6500' })).toMatchObject({ grossG: 486500 });
    expect(contract.returnApprovalPiece.input.safeParse({ ...base, grossG: '48.65001' }).success).toBe(false);
    expect(contract.returnApprovalPiece.input.safeParse({ ...base, grossG: 48.65 }).success).toBe(false);
    expect(contract.returnApprovalPiece.input.safeParse({ ...base, grossG: '48.6500', weighedAt: 'now' }).success).toBe(false);
  });
  it('ownerDecideApprovalReturn takes accept or reject and a note, and stockOut takes an optional approvalId', () => {
    const base = { approvalId: 'APR-2026-001', tagNo: 'TAG-8841', note: 'Checked' };
    expect(contract.ownerDecideApprovalReturn.input.safeParse({ ...base, decision: 'accept' }).success).toBe(true);
    expect(contract.ownerDecideApprovalReturn.input.safeParse({ ...base, decision: 'maybe' }).success).toBe(false);
    const sale = { tagNos: ['TAG-8841'], reference: 'R', invoiceNo: 'I' };
    expect(contract.stockOut.input.parse({ ...sale, approvalId: ' APR-2026-001 ' })).toMatchObject({ approvalId: 'APR-2026-001' });
    expect(contract.stockOut.input.safeParse({ ...sale, approvalId: '' }).success).toBe(false);
    expect(contract.stockOut.input.safeParse({ ...sale, approvalId: 'x'.repeat(65) }).success).toBe(false);
  });
});
