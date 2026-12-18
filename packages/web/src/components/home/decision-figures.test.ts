import { describe, expect, it } from 'vitest';
import { dayLabel, goldShares, initials, jobStrip, leadOutcomes, lossBar, openLeads, queueSplit, salesThisWeek, shopWeek, stockSplit } from './decision-figures';

/** 10:00 shop time on a shop date. */
const at10 = (date: string) => Date.parse(`${date}T10:00:00+05:30`);
describe('decision figures', () => {
  it('queueSplit names the state from the two counts', () => {
    expect(queueSplit({ blockingCount: 0, lateCount: 0 })).toEqual({ blocking: 0, late: 0, total: 0, state: 'clear' });
    expect(queueSplit({ blockingCount: 0, lateCount: 2 }).state).toBe('late');
    expect(queueSplit({ blockingCount: 2, lateCount: 1 })).toEqual({ blocking: 2, late: 1, total: 3, state: 'stopped' });
    expect(queueSplit({ blockingCount: -1, lateCount: Number.NaN })).toEqual({ blocking: 0, late: 0, total: 0, state: 'clear' });
  });
  it('goldShares splits by integer units and leaves the pool out when it is off', () => {
    const three = goldShares({ floorG: '50.0000', karigarsG: '25.0000', poolG: '25.0000' });
    expect(three.map((s) => [s.key, s.pct])).toEqual([['floor', 50], ['karigars', 25], ['pool', 25]]);
    const two = goldShares({ floorG: '1847.2000', karigarsG: '612.0000', poolG: null });
    expect(two.map((s) => s.key)).toEqual(['floor', 'karigars']);
    expect(two[0].pct + two[1].pct).toBeCloseTo(100, 6);
  });
  it('goldShares with a single segment, zeros or bad text never divides by zero', () => {
    expect(goldShares({ floorG: '10.0000', karigarsG: '0.0000', poolG: null }).map((s) => s.pct)).toEqual([100, 0]);
    expect(goldShares({ floorG: '0.0000', karigarsG: '0.0000', poolG: '0.0000' }).every((s) => s.pct === 0)).toBe(true);
    expect(goldShares({ floorG: 'abc', karigarsG: '', poolG: '-5.0000' }).every((s) => s.units === 0 && s.pct === 0)).toBe(true);
    expect(goldShares({ floorG: 'abc', karigarsG: '5.0000', poolG: null })[1].pct).toBe(100);
  });
  it('lossBar puts the loss and the allowance tick on one scale', () => {
    const b = lossBar({ metalLossBp: 142, wastageBp: 80 });
    expect(b.fillPct).toBeCloseTo(80, 6);
    expect(b.markPct).toBeCloseTo((80 / 177.5) * 100, 6);
    expect(lossBar({ metalLossBp: 0, wastageBp: 0 })).toEqual({ fillPct: 0, markPct: 0 });
    expect(lossBar({ metalLossBp: Number.NaN, wastageBp: -3 })).toEqual({ fillPct: 0, markPct: 0 });
  });
  it('initials takes at most two words', () => {
    expect(initials('Mahesh Soni')).toBe('MS');
    expect(initials('  lakshmi   devi  kumari ')).toBe('LD');
    expect(initials('Vijay')).toBe('V');
    expect(initials('')).toBe('');
  });
  it('shopWeek runs Monday to Sunday and flags today', () => {
    const wed = shopWeek(at10('2026-10-07'));
    expect(wed.start).toBe('2026-10-05');
    expect(wed.end).toBe('2026-10-11');
    expect(wed.today).toBe('2026-10-07');
    expect(wed.days).toHaveLength(7);
    expect(wed.days[2]).toBe('2026-10-07');
    expect(wed.startMs).toBe(Date.parse('2026-10-05T00:00:00+05:30'));
  });
  it('shopWeek on a Sunday looks six days back, and on a Monday starts today', () => {
    expect(shopWeek(at10('2026-10-11')).start).toBe('2026-10-05');
    expect(shopWeek(at10('2026-10-05')).start).toBe('2026-10-05');
    expect(shopWeek(at10('2026-10-12')).start).toBe('2026-10-12');
  });
  it('shopWeek follows the shop date across the UTC boundary', () => {
    // 18:40 UTC on Saturday is 00:10 on Sunday in Kolkata.
    const w = shopWeek(Date.parse('2026-10-10T18:40:00.000Z'));
    expect(w.today).toBe('2026-10-11');
    expect(w.start).toBe('2026-10-05');
    expect(shopWeek(Date.parse('2026-10-10T18:20:00.000Z')).today).toBe('2026-10-10');
    expect(shopWeek(Date.parse('2026-10-10T18:20:00.000Z'), 0).start).toBe('2026-10-04');
  });
  it('dayLabel gives the weekday letter and the day number', () => {
    expect(dayLabel('2026-10-07')).toEqual({ weekday: 'W', dayNum: '7' });
    expect(dayLabel('2026-10-11')).toEqual({ weekday: 'S', dayNum: '11' });
  });
  it('stockSplit divides the floor into showroom and aged, and adds the karigars', () => {
    const s = stockSplit({ floorG: '1847.2000', agedG: '196.4000', karigarsG: '612.0000' });
    expect(s.totalG).toBe('2459.2000');
    expect(s.parts.map((p) => [p.key, p.g])).toEqual([['showroom', '1650.8000'], ['aged', '196.4000'], ['karigars', '612.0000']]);
    expect(s.parts.reduce((sum, p) => sum + p.pct, 0)).toBeCloseTo(100, 6);
  });
  it('stockSplit with no aged gold leaves the aged part at zero', () => {
    const s = stockSplit({ floorG: '50.0000', agedG: '0.0000', karigarsG: '50.0000' });
    expect(s.parts.map((p) => p.pct)).toEqual([50, 0, 50]);
  });
  it('stockSplit keeps aged inside the floor, and bad text or an empty shop never divides by zero', () => {
    const s = stockSplit({ floorG: '10.0000', agedG: '99.0000', karigarsG: '0.0000' });
    expect(s.parts.map((p) => p.g)).toEqual(['0.0000', '10.0000', '0.0000']);
    const bad = stockSplit({ floorG: 'abc', agedG: '', karigarsG: '-5.0000' });
    expect(bad.totalG).toBe('0.0000');
    expect(bad.parts.every((p) => p.pct === 0 && p.units === 0)).toBe(true);
  });
  describe('jobStrip', () => {
    const week = shopWeek(at10('2026-10-07'));
    const job = (id: string, agreedDate: string | null, overdueDays = 0) => ({ id, agreedDate, overdueDays });
    const none = { sent: [], accepted: [], on_bench: [], ready: [] };
    it('counts a late job once even though it sits in a lane and in overdue', () => {
      const late = job('J1', '2026-10-06', 1);
      const strip = jobStrip({ lanes: { ...none, on_bench: [late] }, overdue: [late] }, week);
      expect(strip.days[1]).toEqual({ date: '2026-10-06', count: 1, overdue: 1, today: false });
      expect(strip.dueThisWeek).toBe(1);
      expect(strip.overdue).toBe(1);
    });
    it('puts a late job dated before Monday in the earlier cell, not in the week', () => {
      const old = job('J2', '2026-10-01', 6);
      const strip = jobStrip({ lanes: { ...none, sent: [old] }, overdue: [old] }, week);
      expect(strip.earlier.count).toBe(1);
      expect(strip.dueThisWeek).toBe(0);
      expect(strip.overdue).toBe(1);
    });
    it('shows an open job due later this week, and ignores next week and a missing date', () => {
      const strip = jobStrip(
        { lanes: { ...none, accepted: [job('J3', '2026-10-09'), job('J4', '2026-10-12'), job('J5', null), job('J6', '2026-10-07')] }, overdue: [] },
        week,
      );
      expect(strip.days.map((d) => d.count)).toEqual([0, 0, 1, 0, 1, 0, 0]);
      expect(strip.days[2].today).toBe(true);
      expect(strip.dueThisWeek).toBe(2);
      expect(strip.earlier.count).toBe(0);
      expect(strip.overdue).toBe(0);
    });
  });
  it('salesThisWeek sums the pieces sold since Monday 00:00 shop time', () => {
    const week = shopWeek(at10('2026-10-07'));
    const items = [
      { at: '2026-10-06T10:00:00.000Z', pieceCount: 2 },
      { at: '2026-10-04T18:30:00.000Z', pieceCount: 3 },
      { at: '2026-10-04T18:29:59.000Z', pieceCount: 9 },
    ];
    expect(salesThisWeek(items, null, week)).toEqual({ pieces: 5, capped: false });
    expect(salesThisWeek([], null, week)).toEqual({ pieces: 0, capped: false });
  });
  it('salesThisWeek is capped when a full page still ends inside the week', () => {
    const week = shopWeek(at10('2026-10-07'));
    const inside = [{ at: '2026-10-06T10:00:00.000Z', pieceCount: 1 }];
    expect(salesThisWeek(inside, 'next', week).capped).toBe(true);
    const reachedBack = [...inside, { at: '2026-10-01T10:00:00.000Z', pieceCount: 1 }];
    expect(salesThisWeek(reachedBack, 'next', week)).toEqual({ pieces: 1, capped: false });
  });
  it('openLeads adds the not-yet-opened count to the opened rows of the worked page', () => {
    const rows = [{ state: 'opened' }, { state: 'being_worked' }, { state: 'opened' }];
    expect(openLeads({ glance: 3, rows, nextCursor: null })).toEqual({ waiting: 5, capped: false });
    expect(openLeads({ glance: 0, rows: [{ state: 'being_worked' }], nextCursor: 'x' })).toEqual({ waiting: 0, capped: true });
    expect(openLeads({ glance: -2, rows: [], nextCursor: null }).waiting).toBe(0);
  });
  describe('leadOutcomes', () => {
    const e = (kind: string, entityId: string | null) => ({ kind, entityId });
    it('counts a lead once, by its newest outcome entry', () => {
      // Newest first: LD-1 was sold, then lost; LD-2 was sent to a karigar.
      const r = leadOutcomes([e('lead_lost', 'LD-1'), e('lead_sold_from_stock', 'LD-1'), e('line_routed_make', 'LD-2')], null);
      expect(r).toEqual({ won: 1, lost: 1, decided: 2, winPct: 50, capped: false });
    });
    it('ignores not-an-order, created and entries without a lead code', () => {
      const r = leadOutcomes([e('lead_not_an_order', 'LD-3'), e('lead_created', 'LD-3'), e('lead_lost', null), e('lead_sold_from_stock', 'LD-4')], null);
      expect(r).toEqual({ won: 1, lost: 0, decided: 1, winPct: 100, capped: false });
    });
    it('has no share when nothing was decided or the read is capped', () => {
      expect(leadOutcomes([], null)).toEqual({ won: 0, lost: 0, decided: 0, winPct: null, capped: false });
      expect(leadOutcomes([e('lead_lost', 'LD-1'), e('lead_sold_from_stock', 'LD-2')], 'more')).toEqual({ won: 1, lost: 1, decided: 2, winPct: null, capped: true });
    });
  });
});
