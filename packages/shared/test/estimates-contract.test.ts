import { describe, expect, it } from 'vitest';
import { contract, OPERATION_AUDIT_KINDS, roleMay } from '../src/index.js';

const OPERATIONS = ['createEstimate', 'approveEstimate', 'listEstimates', 'readEstimate'] as const;

describe('estimates contract', () => {
  it('the estimate operations are in the contract, for staff and the owner and not for a karigar', () => {
    for (const op of OPERATIONS) {
      expect(Object.hasOwn(contract, op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
    }
  });

  it('createEstimate is strict and trims; an empty list and a blank customer pass validation for the handler to answer', () => {
    const input = contract.createEstimate.input;
    expect(input.parse({ customerId: ' CU-001 ', tagNos: [' TAG-1 '], note: ' Diwali ' })).toEqual({ customerId: 'CU-001', tagNos: ['TAG-1'], note: 'Diwali' });
    expect(input.safeParse({ customerId: '', tagNos: [] }).success).toBe(true);
    for (const extra of [{ price: 1 }, { amountINR: 1 }, { status: 'approved' }, { fineGold: '1.0000' }]) {
      expect(input.safeParse({ customerId: 'CU-001', tagNos: ['TAG-1'], ...extra }).success, JSON.stringify(extra)).toBe(false);
    }
    expect(input.safeParse({ customerId: 'CU-001', tagNos: [''] }).success).toBe(false);
    expect(input.safeParse({ tagNos: ['TAG-1'] }).success).toBe(false);
  });

  it('approveEstimate and readEstimate take one estimate code and nothing else', () => {
    for (const op of ['approveEstimate', 'readEstimate'] as const) {
      expect(contract[op].input.parse({ estimateId: ' EST-2026-001 ' })).toEqual({ estimateId: 'EST-2026-001' });
      expect(contract[op].input.safeParse({}).success).toBe(false);
      expect(contract[op].input.safeParse({ estimateId: 'EST-2026-001', by: 'x' }).success).toBe(false);
      expect(contract[op].input.safeParse({ estimateId: '' }).success).toBe(false);
    }
  });

  it('listEstimates takes a status, a customer and paging, and refuses an unknown status or field', () => {
    const input = contract.listEstimates.input;
    expect(input.safeParse({}).success).toBe(true);
    expect(input.safeParse({ status: 'sold', customerId: 'CU-001', pageSize: 10, cursor: 'abc' }).success).toBe(true);
    expect(input.safeParse({ status: 'rejected' }).success).toBe(false);
    expect(input.safeParse({ shopId: 'x' }).success).toBe(false);
  });

  it('stockOut takes an optional estimate code', () => {
    const base = { tagNos: ['TAG-1'], reference: 'REF-1', invoiceNo: 'INV-1' };
    expect(contract.stockOut.input.parse({ ...base, estimateId: ' EST-2026-001 ' })).toMatchObject({ estimateId: 'EST-2026-001' });
    expect(contract.stockOut.input.safeParse(base).success).toBe(true);
    expect(contract.stockOut.input.safeParse({ ...base, estimateId: '' }).success).toBe(false);
    expect(contract.stockOut.input.safeParse({ ...base, amount: 1 }).success).toBe(false);
  });

  it('only the writes audit; a sale of an estimate also writes estimate_sold, through stockOut and sellSet', () => {
    expect(OPERATION_AUDIT_KINDS.createEstimate).toEqual(['estimate_created']);
    expect(OPERATION_AUDIT_KINDS.approveEstimate).toEqual(['estimate_approved']);
    expect(OPERATION_AUDIT_KINDS.listEstimates).toBeNull();
    expect(OPERATION_AUDIT_KINDS.readEstimate).toBeNull();
    expect(OPERATION_AUDIT_KINDS.stockOut).toContain('estimate_sold');
    expect(OPERATION_AUDIT_KINDS.sellSet).toContain('estimate_sold');
  });
});
