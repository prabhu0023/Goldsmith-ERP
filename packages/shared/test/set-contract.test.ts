import { describe, expect, it } from 'vitest';
import {
  AUDIT_ACTION_ENTITY,
  contract,
  ENTITY_READ_PERMISSIONS,
  OPERATION_AUDIT_KINDS,
  REFERENCE_CODE_PREFIX,
  REFERENCE_LISTS,
  roleMay,
} from '../src/index.js';

const SET_OPERATIONS = ['createSet', 'listSets', 'readSet', 'addPieceToSet', 'removePieceFromSet', 'swapSetPiece', 'sellSet'] as const;

describe('piece sets contract', () => {
  it('the set operations are in the contract, for staff and the owner and not for a karigar', () => {
    for (const op of SET_OPERATIONS) {
      expect(Object.hasOwn(contract, op), op).toBe(true);
      expect(roleMay('staff', op), op).toBe(true);
      expect(roleMay('owner', op), op).toBe(true);
      expect(roleMay('karigar', op), op).toBe(false);
    }
  });
  it('a set type is an owner list with its own SET-T code, which is not the SET code of a set', () => {
    expect(REFERENCE_LISTS).toContain('setTypes');
    expect(REFERENCE_CODE_PREFIX.setTypes).toBe('SET-T');
    expect(contract.createSet.input.safeParse({ name: 'Bridal', setTypeId: 'SET-T-001' }).success).toBe(true);
    for (const bad of ['Bridal', 'SET-001', 'SET-T-', 'set-t-001']) {
      expect(contract.createSet.input.safeParse({ name: 'Bridal', setTypeId: bad }).success, bad).toBe(false);
    }
    expect(roleMay('staff', 'createReferenceEntry')).toBe(false);
    expect(roleMay('owner', 'createReferenceEntry')).toBe(true);
  });
  it('only the writes audit; a sale also writes what the stock-out writes', () => {
    for (const op of ['listSets', 'readSet'] as const) expect(OPERATION_AUDIT_KINDS[op]).toBeNull();
    expect(OPERATION_AUDIT_KINDS.createSet).toEqual(['set_created']);
    expect(OPERATION_AUDIT_KINDS.sellSet).toEqual(expect.arrayContaining(['set_sold', ...OPERATION_AUDIT_KINDS.stockOut]));
    for (const kind of ['set_created', 'set_piece_added', 'set_piece_removed', 'set_piece_swapped', 'set_sold'] as const) {
      expect(AUDIT_ACTION_ENTITY[kind]).toBe('piece_set');
    }
  });
  it('sellSet is strict, so a price or amount is refused, and a lead and a customer are optional', () => {
    const base = { setId: 'SET-001', reference: 'REF-1', invoiceNo: 'INV-1' };
    expect(contract.sellSet.input.safeParse(base).success).toBe(true);
    expect(contract.sellSet.input.safeParse({ ...base, leadId: 'LD-2026-001', customerId: 'CU-001', sellerId: 'u-1' }).success).toBe(true);
    expect(contract.sellSet.input.safeParse({ ...base, amount: 100 }).success).toBe(false);
    expect(contract.sellSet.input.safeParse({ reference: 'REF-1', invoiceNo: 'INV-1' }).success).toBe(false);
  });
  it('set events are read by whoever may read a set', () => {
    expect(ENTITY_READ_PERMISSIONS.piece_set).toEqual(['readSet']);
  });
});
