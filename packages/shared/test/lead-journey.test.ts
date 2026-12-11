import { describe, expect, it } from 'vitest';
import { type StockLineFacts, stockLineSteps, type WorkOrderFacts, workOrderSteps } from '../src/index.js';

const T = (d: number) => `2026-12-${String(d).padStart(2, '0')}T10:00:00.000Z`;
const base = (over: Partial<WorkOrderFacts> = {}): WorkOrderFacts => ({
  status: 'sent',
  stopped: false,
  cancelledAt: null,
  sentAt: T(1),
  acceptedAt: null,
  agreedDate: null,
  onBenchAt: null,
  readyAt: null,
  handedOverAt: null,
  parcel: null,
  pieces: { total: 0, inStock: 0, sold: 0, firstInStockAt: null, lastSoldAt: null },
  ...over,
});
const states = (steps: { key: string; state: string }[]) => steps.map((s) => `${s.key}:${s.state}`);

describe('workOrderSteps', () => {
  it('a job just sent: sent is done and accepted is now', () => {
    expect(states(workOrderSteps(base()))).toEqual([
      'sent:done',
      'accepted:now',
      'on_bench:todo',
      'ready:todo',
      'handed_over:todo',
      'parcel:todo',
      'in_stock:todo',
      'sold:todo',
    ]);
  });

  it('accepted: the agreed date is the note and the bench is now', () => {
    const steps = workOrderSteps(base({ status: 'accepted', acceptedAt: T(2), agreedDate: '2026-11-28' }));
    expect(steps[1]).toMatchObject({ key: 'accepted', state: 'done', at: T(2), note: 'Agreed 28 Nov 2026' });
    expect(steps[2].state).toBe('now');
  });

  it('handed over with an open parcel at tagging: the parcel step is now and names the stage', () => {
    const steps = workOrderSteps(
      base({ status: 'handed_over', acceptedAt: T(2), onBenchAt: T(3), readyAt: T(4), handedOverAt: T(5), parcel: { code: 'PR-0042', stage: 2, status: 'open', releasedAt: null } }),
    );
    expect(states(steps).slice(0, 6)).toEqual(['sent:done', 'accepted:done', 'on_bench:done', 'ready:done', 'handed_over:done', 'parcel:now']);
    expect(steps[4].note).toBe('Parcel PR-0042');
    expect(steps[5].note).toBe('PR-0042 · Tagging');
  });

  it('released with pieces in stock and one of two sold: in stock is done, sold is now with the count', () => {
    const steps = workOrderSteps(
      base({
        status: 'handed_over',
        handedOverAt: T(5),
        parcel: { code: 'PR-0042', stage: 3, status: 'released', releasedAt: T(7) },
        pieces: { total: 2, inStock: 1, sold: 1, firstInStockAt: T(7), lastSoldAt: T(9) },
      }),
    );
    expect(steps.find((s) => s.key === 'parcel')).toMatchObject({ state: 'done', at: T(7) });
    expect(steps.find((s) => s.key === 'in_stock')).toMatchObject({ state: 'done', note: '2 of 2 pieces' });
    expect(steps.find((s) => s.key === 'sold')).toMatchObject({ state: 'now', note: '1 of 2 pieces' });
  });

  it('every piece sold: nothing is left now', () => {
    const steps = workOrderSteps(
      base({
        status: 'handed_over',
        handedOverAt: T(5),
        parcel: { code: 'PR-0042', stage: 3, status: 'released', releasedAt: T(7) },
        pieces: { total: 2, inStock: 0, sold: 2, firstInStockAt: T(7), lastSoldAt: T(9) },
      }),
    );
    expect(steps.every((s) => s.state === 'done')).toBe(true);
  });

  it('a cancelled job ends at Cancelled and nothing is now', () => {
    const steps = workOrderSteps(base({ cancelledAt: T(2) }));
    expect(states(steps)).toEqual(['sent:done', 'cancelled:stopped']);
  });

  it('a stopped job stops at the step it is on, with the owner sentence', () => {
    const steps = workOrderSteps(base({ status: 'on_bench', stopped: true, acceptedAt: T(2), onBenchAt: T(3) }));
    expect(steps.find((s) => s.state === 'stopped')).toMatchObject({ key: 'ready', note: 'Stopped. Only the owner can start it again.' });
    expect(steps.some((s) => s.state === 'now')).toBe(false);
  });

  it('a stopped parcel stops at the parcel step and says Stopped', () => {
    const steps = workOrderSteps(base({ status: 'handed_over', handedOverAt: T(5), parcel: { code: 'PR-0042', stage: 3, status: 'stopped', releasedAt: null } }));
    expect(steps.find((s) => s.state === 'stopped')).toMatchObject({ key: 'parcel', note: 'PR-0042 · Stopped' });
  });
});

describe('stockLineSteps', () => {
  const piece = (status: StockLineFacts['status'], over: Partial<StockLineFacts> = {}): StockLineFacts => ({ routedAt: T(1), tagNo: 'TAG-7701', status, soldAt: null, ...over });

  it('an in-stock piece: linked and in stock are done, sold is now', () => {
    expect(states(stockLineSteps(piece('in_stock')))).toEqual(['linked:done', 'in_stock:done', 'sold:now']);
  });
  it('a piece still being tagged: in stock is now', () => {
    expect(states(stockLineSteps(piece('draft')))).toEqual(['linked:done', 'in_stock:now', 'sold:todo']);
  });
  it('a sold piece: all done', () => {
    expect(stockLineSteps(piece('billed', { soldAt: T(4) })).every((s) => s.state === 'done')).toBe(true);
  });
  it('a scrapped piece stops the run', () => {
    expect(states(stockLineSteps(piece('scrapped')))).toEqual(['linked:done', 'scrapped:stopped']);
  });
});
