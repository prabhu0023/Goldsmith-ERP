import { describe, expect, it } from 'vitest';
import {
  allowedLossUnits,
  assertHandOver,
  assertTransition,
  contract,
  DomainError,
  JOB_MESSAGES,
  type JobStatus,
  karigarDueLabel,
  nextJobStatus,
  settlementFigures,
  suggestedGoldUnits,
} from '../src/index.js';

describe('suggested gold (EP-19-S4)', () => {
  it('AC1: 2 pieces at 80.0000 g with 0.7% is 1,611,200 units (161.1200 g)', () => {
    expect(suggestedGoldUnits(2, 800_000, 70)).toBe(1_611_200);
    expect(suggestedGoldUnits(1, 1_600_000, 70)).toBe(1_611_200);
  });
  it('rounds half up to one unit', () => {
    // 1 × 5 × 10,070 / 10,000 = 5.035 → 5
    expect(suggestedGoldUnits(1, 5, 70)).toBe(5);
    // 1 × 50 × 10,100 / 10,000 = 50.5 → 51
    expect(suggestedGoldUnits(1, 50, 100)).toBe(51);
    expect(suggestedGoldUnits(1, 49, 100)).toBe(49);
  });
  it('throws on a figure that is not a whole number', () => {
    expect(() => suggestedGoldUnits(1.5, 800_000, 70)).toThrow(RangeError);
    expect(() => suggestedGoldUnits(1, 0.5, 70)).toThrow(RangeError);
  });
});

describe('settlement figures (EP-19-S12)', () => {
  it('AC1: 162.4000 g issued, 160.9000 g back at 70 bp is a loss of 1.5000 g over the 1.1368 g allowed, flagged', () => {
    expect(settlementFigures({ issuedUnits: 1_624_000, returnedUnits: 0, netReturnedUnits: 1_609_000, allowanceBp: 70 })).toEqual({
      lossUnits: 15_000,
      allowedLossUnits: 11_368,
      flagged: true,
    });
  });
  it('AC2: 161.5000 g back is a loss of 0.9000 g, within the allowance, not flagged', () => {
    expect(settlementFigures({ issuedUnits: 1_624_000, returnedUnits: 0, netReturnedUnits: 1_615_000, allowanceBp: 70 })).toEqual({
      lossUnits: 9_000,
      allowedLossUnits: 11_368,
      flagged: false,
    });
  });
  it('AC3: earlier returns come off the issued gold before the loss and the allowance', () => {
    expect(settlementFigures({ issuedUnits: 1_624_000, returnedUnits: 20_000, netReturnedUnits: 1_589_000, allowanceBp: 70 })).toEqual({
      lossUnits: 15_000,
      allowedLossUnits: 11_228,
      flagged: true,
    });
  });
  it('stores a negative loss and never flags it', () => {
    expect(settlementFigures({ issuedUnits: 1_000_000, returnedUnits: 0, netReturnedUnits: 1_000_500, allowanceBp: 70 })).toEqual({
      lossUnits: -500,
      allowedLossUnits: 7_000,
      flagged: false,
    });
  });
  it('rounds the allowed loss down to one unit', () => {
    expect(allowedLossUnits(1_624_001, 70)).toBe(11_368);
    expect(allowedLossUnits(14_285, 70)).toBe(99);
    expect(allowedLossUnits(0, 70)).toBe(0);
  });
});

describe('job state order (EP-19-S6)', () => {
  const job = (status: JobStatus, extra: { stopped?: boolean; cancelledAt?: Date | null } = {}) => ({
    status,
    stopped: extra.stopped ?? false,
    cancelledAt: extra.cancelledAt ?? null,
  });
  const refusal = (fn: () => void): string => {
    try {
      fn();
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      return (err as Error).message;
    }
    throw new Error('expected a refusal');
  };
  it('follows sent → accepted → on_bench → ready → handed_over', () => {
    expect(nextJobStatus('sent')).toBe('accepted');
    expect(nextJobStatus('accepted')).toBe('on_bench');
    expect(nextJobStatus('on_bench')).toBe('ready');
    expect(nextJobStatus('ready')).toBe('handed_over');
    expect(nextJobStatus('handed_over')).toBeNull();
    expect(() => assertTransition(job('sent'), 'accepted')).not.toThrow();
    expect(() => assertTransition(job('accepted'), 'on_bench')).not.toThrow();
    expect(() => assertTransition(job('on_bench'), 'ready')).not.toThrow();
    expect(() => assertTransition(job('ready'), 'handed_over')).not.toThrow();
  });
  it('AC1, AC2: refuses each move out of order with its sentence', () => {
    expect(refusal(() => assertTransition(job('accepted'), 'accepted'))).toBe(JOB_MESSAGES.alreadyAccepted);
    expect(refusal(() => assertTransition(job('sent'), 'on_bench'))).toBe('Accept the job first.');
    expect(refusal(() => assertTransition(job('accepted'), 'ready'))).toBe('Mark it as being worked on first.');
    expect(refusal(() => assertTransition(job('on_bench'), 'handed_over'))).toBe('Mark the job ready before handing it over.');
    expect(refusal(() => assertTransition(job('handed_over'), 'ready'))).toBe('Mark it as being worked on first.');
  });
  it('AC3: a stopped job cannot move', () => {
    expect(refusal(() => assertTransition(job('accepted', { stopped: true }), 'on_bench'))).toBe(
      'This job is stopped. Only the owner can start it again.',
    );
    expect(refusal(() => assertTransition(job('on_bench', { stopped: true }), 'ready'))).toBe(JOB_MESSAGES.stopped);
    expect(refusal(() => assertTransition(job('ready', { stopped: true }), 'handed_over'))).toBe(JOB_MESSAGES.stopped);
  });
  it('a cancelled job cannot move', () => {
    expect(refusal(() => assertTransition(job('sent', { cancelledAt: new Date() }), 'accepted'))).toBe('This job was cancelled.');
  });
  it('no move leads back to sent', () => {
    expect(() => assertTransition(job('accepted'), 'sent')).toThrow(Error);
  });
});

describe('jobs contract (EP-19)', () => {
  const input = {
    title: 'Chettinad long haram',
    brief: 'Goddess Lakshmi centre',
    qty: 2,
    purityId: 'PUR-001',
    targetGrossG: '80.0000',
    targetNetG: '72.0000',
    toleranceG: '0.5000',
    karigarId: 'KG-01',
    dueDate: '2026-11-28',
    goldIssuedG: '162.4000',
  };
  it('S2 AC3: a negative gold issued is refused with its own sentence', () => {
    const r = contract.createOrderCopyAndJob.input.safeParse({ ...input, goldIssuedG: '-1.0000' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]).toMatchObject({ path: ['goldIssuedG'], message: 'Gold issued cannot be negative.' });
  });
  it('S1 AC2: weights reach the handler as integer units', () => {
    const r = contract.createOrderCopyAndJob.input.parse(input);
    expect(r).toMatchObject({ targetGrossG: 800_000, toleranceG: 5_000, goldIssuedG: 1_624_000 });
  });
  it('S4 AC2: an empty gold issued is a validation refusal on its field', () => {
    const r = contract.createOrderCopyAndJob.input.safeParse({ ...input, goldIssuedG: '' });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['goldIssuedG']);
  });
});
describe('hand-over rules (EP-20-S6, S7)', () => {
  const job = (status: JobStatus, extra: { stopped?: boolean; cancelledAt?: Date | null } = {}) => ({
    status,
    stopped: extra.stopped ?? false,
    cancelledAt: extra.cancelledAt ?? null,
  });
  const refusal = (fn: () => void): string => {
    try {
      fn();
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      return (err as Error).message;
    }
    throw new Error('expected a refusal');
  };
  it('S6 AC1: a ready job makes a new parcel', () => {
    expect(assertHandOver(job('ready'), null)).toBe('new_parcel');
  });
  it('S7 AC1: an on_bench job whose parcel was sent back goes back in the same parcel', () => {
    expect(assertHandOver(job('on_bench'), 'sent_back')).toBe('reset');
  });
  it('S7 AC1, AC2: a sent-back job the karigar marked ready again also goes back in the same parcel', () => {
    expect(assertHandOver(job('ready'), 'sent_back')).toBe('reset');
    expect(assertHandOver(job('ready'), 'rechecking')).toBe('new_parcel');
  });
  it('S6 AC3, S7 AC3: anything else is told to mark the job ready first', () => {
    expect(refusal(() => assertHandOver(job('on_bench'), null))).toBe('Mark the job ready before handing it over.');
    expect(refusal(() => assertHandOver(job('on_bench'), 'rechecking'))).toBe(JOB_MESSAGES.readyFirst);
    expect(refusal(() => assertHandOver(job('accepted'), 'sent_back'))).toBe(JOB_MESSAGES.readyFirst);
    expect(refusal(() => assertHandOver(job('sent'), null))).toBe(JOB_MESSAGES.readyFirst);
    expect(refusal(() => assertHandOver(job('handed_over'), null))).toBe(JOB_MESSAGES.readyFirst);
  });
  it('S6 AC4: a stopped job cannot be handed over, nor a cancelled one', () => {
    expect(refusal(() => assertHandOver(job('ready', { stopped: true }), null))).toBe(
      'This job is stopped. Only the owner can start it again.',
    );
    expect(refusal(() => assertHandOver(job('on_bench', { stopped: true }), 'sent_back'))).toBe(JOB_MESSAGES.stopped);
    expect(refusal(() => assertHandOver(job('ready', { cancelledAt: new Date() }), null))).toBe('This job was cancelled.');
  });
  it('has the EP-20 sentences', () => {
    expect(JOB_MESSAGES.handedOver).toBe('This job has already been handed over.');
    expect(JOB_MESSAGES.parcelHasTaggedPieces).toBe('This parcel has pieces past tagging, so it cannot be weighed again.');
  });
});
describe('karigar due label (EP-20-S3, S11)', () => {
  it('S3 AC1: due today, due in N days', () => {
    expect(karigarDueLabel('2026-11-17', '2026-11-17')).toEqual({ text: 'Due today', late: false, days: 0 });
    expect(karigarDueLabel('2026-11-26', '2026-11-17')).toEqual({ text: 'Due in 9 days', late: false, days: 9 });
    expect(karigarDueLabel('2026-11-18', '2026-11-17')).toEqual({ text: 'Due in 1 day', late: false, days: 1 });
  });
  it('S11 AC4: a late job shows the days over', () => {
    expect(karigarDueLabel('2026-11-14', '2026-11-17')).toEqual({ text: '3 days late', late: true, days: -3 });
    expect(karigarDueLabel('2026-11-16', '2026-11-17')).toEqual({ text: '1 day late', late: true, days: -1 });
  });
  it('counts calendar days across a month and year end', () => {
    expect(karigarDueLabel('2027-01-02', '2026-12-30')?.text).toBe('Due in 3 days');
  });
  it('a job without an agreed date has no label', () => {
    expect(karigarDueLabel(null, '2026-11-17')).toBeNull();
  });
});
describe('karigar portal contract (EP-20)', () => {
  it('S6: handOver is a create (Idempotency-Key applies) taking the job code and version', () => {
    expect(contract.handOver.kind).toBe('create');
    expect(contract.handOver.input.parse({ jobId: ' MO-2026-119 ', version: 4 })).toEqual({ jobId: 'MO-2026-119', version: 4 });
    expect(contract.handOver.input.safeParse({ jobId: 'MO-2026-119', version: 0 }).success).toBe(false);
  });
  it('S3: readMyBench is a read with no input', () => {
    expect(contract.readMyBench.kind).toBe('read');
    expect(contract.readMyBench.input.parse({})).toEqual({});
  });
});
