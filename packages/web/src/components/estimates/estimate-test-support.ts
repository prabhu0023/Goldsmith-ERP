/**
 * Fixtures for the Estimates screen tests: list rows and sheets as the server answers them. Tests only.
 */
import type { EstimateLine, EstimateRecord, EstimateRow } from './estimate-queries';
export const CUSTOMER = { id: 'CU-001', name: 'Meera Nair', phone: '9876500011' };
export function row(id: string, over: Partial<EstimateRow> = {}): EstimateRow {
  return {
    id,
    status: 'pending',
    customer: CUSTOMER,
    createdAt: '2026-10-01T05:00:00.000Z',
    createdByName: 'Rajesh Verma',
    pieceCount: 2,
    fineGold: '120.2236',
    stockOutId: null,
    ...over,
  };
}
export function line(position: number, over: Partial<EstimateLine> = {}): EstimateLine {
  return {
    position,
    tagNo: `TAG-${8840 + position}`,
    name: position === 1 ? 'Antique Kundan Choker' : 'Floral Polki Bangles',
    categoryName: 'Nakas',
    huid: position === 1 ? '9X82K1' : null,
    purity: '22K',
    grossG: '75.0000',
    stoneG: '4.1800',
    netG: '70.8200',
    touch: '91.6',
    addOn: '7.4',
    addOnSource: 'customer',
    chargedTouch: '99',
    fineGold: '70.1118',
    stones: [
      { type: 'Pearl', weightG: '3.0000', rate: '1000.00', amount: '3000.00' },
      { type: 'Ruby', weightG: '1.1800', rate: '2000.00', amount: '2360.00' },
    ],
    stoneAmount: '5360.00',
    hallmarkCharge: '25.00',
    ...over,
  };
}
export function record(over: Partial<EstimateRecord> = {}): EstimateRecord {
  return {
    id: 'EST-2026-001',
    status: 'pending',
    customer: CUSTOMER,
    note: null,
    createdByName: 'Rajesh Verma',
    createdAt: '2026-10-01T05:00:00.000Z',
    approval: null,
    stockOut: null,
    lines: [line(1), line(2, { tagNo: 'TAG-9040', huid: null, stones: [], stoneG: '0.0000', stoneAmount: '0.00', netG: '75.0000', fineGold: '50.1118', addOnSource: 'none', addOn: '0', touch: '75', chargedTouch: '75', grossG: '75.0000', hallmarkCharge: '0.00' })],
    totals: { count: 2, grossG: '150.0000', stoneG: '4.1800', netG: '145.8200', fineGold: '120.2236', stoneAmount: '5360.00', hallmarkPieces: 1, hallmarkCharge: '25.00' },
    ...over,
  };
}
export const APPROVED = {
  approval: { code: 'EA-2026-001', by: 'Deepak Rao', at: '2026-10-01T06:00:00.000Z' },
  status: 'approved' as const,
};
