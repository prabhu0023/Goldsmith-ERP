import { describe, expect, it } from 'vitest';
import {
  APPROVAL_LINE_STATUSES,
  APPROVAL_LINE_WORDS,
  APPROVAL_MESSAGES,
  APPROVAL_RETURN_REMINDER_MINUTES,
  type ApprovalLineStatus,
  approvalCodePrefix,
  approvalMemoSteps,
  approvalState,
  compareReturnWeight,
  memoTotals,
} from '../src/index.js';

const state = (dueDate: string, today: string, lines: ApprovalLineStatus[]) => approvalState({ dueDate, today, lines });

describe('on approval rules', () => {
  it('names the four line statuses and the reminder delay', () => {
    expect(APPROVAL_LINE_STATUSES).toEqual(['out', 'held', 'returned', 'sold']);
    expect(APPROVAL_LINE_WORDS).toEqual({
      out: 'Out with the customer',
      held: 'Weight differs · waiting for the owner',
      returned: 'Returned to the store',
      sold: 'Sold',
    });
    expect(APPROVAL_RETURN_REMINDER_MINUTES).toBe(60);
  });

  it('builds the memo code prefix from the shop date and refuses a bad date', () => {
    expect(approvalCodePrefix('2026-12-14')).toBe('APR-2026');
    expect(approvalCodePrefix('2027-01-01')).toBe('APR-2027');
    expect(() => approvalCodePrefix('14-12-2026')).toThrow();
  });

  it('says the sentences the screens and the api share', () => {
    expect(APPROVAL_MESSAGES.noPieces).toBe('Add the pieces that are going out.');
    expect(APPROVAL_MESSAGES.onApproval('TAG-1', 'APR-2026-001')).toBe('TAG-1 is on approval (APR-2026-001). Sell it from the memo.');
    expect(APPROVAL_MESSAGES.alreadyOnApproval('TAG-1', 'APR-2026-001')).toBe('TAG-1 is already on approval (APR-2026-001).');
    expect(APPROVAL_MESSAGES.decisionNote).toBe('Say why, in at least 3 characters.');
  });

  describe('compareReturnWeight', () => {
    const base = { tagGrossUnits: 123_450, returnReadabilityUnits: 1, tagReadabilityUnits: 1 };
    it('an exact match has a gap of 0', () => {
      expect(compareReturnWeight({ ...base, weighedGrossUnits: 123_450 })).toEqual({ matches: true, gapUnits: 0, halfSteps: 2 });
    });
    it('a one-step gap is within the ceiling when both scales count, either way round', () => {
      expect(compareReturnWeight({ ...base, weighedGrossUnits: 123_451 })).toEqual({ matches: true, gapUnits: 1, halfSteps: 2 });
      expect(compareReturnWeight({ ...base, weighedGrossUnits: 123_449 })).toEqual({ matches: true, gapUnits: -1, halfSteps: 2 });
    });
    it('a gap beyond the ceiling does not match and keeps its sign', () => {
      expect(compareReturnWeight({ ...base, weighedGrossUnits: 123_452 })).toEqual({ matches: false, gapUnits: 2, halfSteps: 2 });
      expect(compareReturnWeight({ ...base, weighedGrossUnits: 123_300 })).toMatchObject({ matches: false, gapUnits: -150 });
    });
    it('a tag without a scale counts only the weighing scale, so a one-step gap is beyond half a step', () => {
      expect(compareReturnWeight({ ...base, tagReadabilityUnits: null, weighedGrossUnits: 123_451 })).toEqual({
        matches: false,
        gapUnits: 1,
        halfSteps: 1,
      });
      expect(compareReturnWeight({ ...base, tagReadabilityUnits: null, weighedGrossUnits: 123_450 }).matches).toBe(true);
    });
    it('a coarser scale widens the ceiling', () => {
      expect(compareReturnWeight({ ...base, returnReadabilityUnits: 10, weighedGrossUnits: 123_455 })).toEqual({
        matches: true,
        gapUnits: 5,
        halfSteps: 11,
      });
    });
  });

  describe('approvalState', () => {
    it('counts days to the due date, across a month end', () => {
      expect(state('2026-12-05', '2026-11-30', ['out'])).toMatchObject({ state: 'out', daysLeft: 5, label: 'Out · 5 days left' });
      expect(state('2027-03-01', '2027-02-28', ['out'])).toMatchObject({ daysLeft: 1, label: 'Out · 1 day left' });
      expect(state('2028-03-01', '2028-02-28', ['out']).daysLeft).toBe(2);
    });
    it('is due today on the due date', () => {
      expect(state('2026-12-14', '2026-12-14', ['out'])).toMatchObject({ state: 'out', daysLeft: 0, label: 'Out · due today' });
    });
    it('is partly settled while some lines are settled and some are open', () => {
      expect(state('2026-12-15', '2026-12-14', ['returned', 'out'])).toEqual({
        state: 'partly_settled',
        daysLeft: 1,
        partly: true,
        label: 'Partly settled · 1 day left',
      });
      expect(state('2026-12-15', '2026-12-14', ['sold', 'held']).state).toBe('partly_settled');
    });
    it('is overdue only while a line is out or held, and overdue wins over partly settled', () => {
      expect(state('2026-12-12', '2026-12-14', ['out'])).toEqual({ state: 'overdue', daysLeft: -2, partly: false, label: 'OVERDUE · 2 days over' });
      expect(state('2026-12-13', '2026-12-14', ['returned', 'held'])).toMatchObject({ state: 'overdue', partly: true, label: 'OVERDUE · 1 day over' });
    });
    it('is closed when no line is out or held, even past the due date', () => {
      expect(state('2026-12-01', '2026-12-14', ['returned', 'sold'])).toEqual({ state: 'closed', daysLeft: -13, partly: false, label: 'Closed' });
    });
  });

  it('memoTotals sums gross, stone and net as integers', () => {
    expect(memoTotals([])).toEqual({ grossUnits: 0, stoneUnits: 0, netUnits: 0 });
    expect(
      memoTotals([
        { grossUnits: 123_450, stoneUnits: 3_450 },
        { grossUnits: 80_001, stoneUnits: 0 },
      ]),
    ).toEqual({ grossUnits: 203_451, stoneUnits: 3_450, netUnits: 200_001 });
  });

  describe('approvalMemoSteps', () => {
    const at = '2026-12-14T10:00:00.000+05:30';
    it('marks the pieces coming back step as now while lines are open', () => {
      const steps = approvalMemoSteps({ code: 'APR-2026-001', createdAt: at, lines: { total: 3, settled: 1 }, closedAt: null });
      expect(steps.map((s) => [s.label, s.state])).toEqual([
        ['Sent on approval', 'done'],
        ['Pieces coming back (1 of 3 settled)', 'now'],
        ['Closed', 'todo'],
      ]);
      expect(steps[0]).toMatchObject({ at, note: 'APR-2026-001' });
    });
    it('is all done once the memo is closed', () => {
      const closedAt = '2026-12-16T11:00:00.000+05:30';
      const steps = approvalMemoSteps({ code: 'APR-2026-001', createdAt: at, lines: { total: 3, settled: 3 }, closedAt });
      expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done']);
      expect(steps[2].at).toBe(closedAt);
    });
  });
});
