import { describe, expect, it } from 'vitest';
import {
  checkArrivalInput,
  checkTagInput,
  checkWeighingsInput,
  DRAFT_FLAG_DAYS,
  draftAgeLabel,
  KIND_NOT_ON_LIST_HINT,
  kindDifferenceLine,
  kindFilledNotice,
  kindFullMessage,
  parcelFullMessage,
  manifestItemCount,
  nextAction,
  PARCEL_MESSAGES,
  parcelStage,
  reweighText,
  trayLabel,
} from '../src/index.js';
const bench = { scaleId: 'SC-BENCH', grossUnits: 4_855_000, stoneUnits: 382_000 };
const row = { kindId: 'CAT-001', count: 3 };
describe('arrival checks (EP-21-S2, S3)', () => {
  it('S2 AC1: a whole-parcel reading on a scale with a list passes', () => {
    expect(checkArrivalInput({ weighings: [bench], manifest: [row] })).toBeNull();
  });
  it('S2 AC3: answers each sentence in order', () => {
    expect(checkArrivalInput({ weighings: [{ ...bench, stoneUnits: 4_900_000 }], manifest: [row] })).toBe(
      'Stones cannot weigh more than the whole parcel.',
    );
    expect(checkArrivalInput({ weighings: [{ ...bench, scaleId: ' ' }], manifest: [row] })).toBe('Pick the scale this was weighed on.');
    expect(checkArrivalInput({ weighings: [{ ...bench, grossUnits: 0, stoneUnits: 0 }], manifest: [row] })).toBe(
      'Enter what the parcel weighs on the scale.',
    );
    expect(checkArrivalInput({ weighings: [bench], manifest: [] })).toBe('List what is inside the parcel.');
    expect(checkArrivalInput({ weighings: [], manifest: [row] })).toBe(PARCEL_MESSAGES.weighFirst);
  });
  it('S2 AC3: stones equal to gross are allowed', () => {
    expect(checkArrivalInput({ weighings: [{ ...bench, stoneUnits: bench.grossUnits }], manifest: [row] })).toBeNull();
  });
  it('S3 AC3: a tray sentence names its tray', () => {
    const trays = Array.from({ length: 14 }, () => ({ scaleId: 'SC-BENCH', grossUnits: 950_000, stoneUnits: 0 }));
    trays[13] = { scaleId: 'SC-BENCH', grossUnits: 950_000, stoneUnits: 1_200_000 };
    expect(checkArrivalInput({ weighings: trays, manifest: [row] })).toBe(
      'Tray 14: the stones cannot weigh more than everything together.',
    );
  });
});
describe('added trays (EP-21-S3 AC4)', () => {
  it('S3 AC4: numbers an added tray after the ones already weighed', () => {
    expect(checkWeighingsInput([{ scaleId: 'SC-BENCH', grossUnits: 0, stoneUnits: 0 }], { firstTrayNo: 21, trays: true })).toBe(
      'Tray 21: enter what the tray weighs on the scale.',
    );
    expect(checkWeighingsInput([bench], { firstTrayNo: 21, trays: true })).toBeNull();
  });
});
describe('tag checks (EP-21-S5)', () => {
  const tag = { tagNo: 'TAG-9108', name: 'Chettinad Temple Nakshi Long Haram', grossUnits: 845_000, stoneUnits: 61_000, scaleId: 'SC-BENCH' };
  it('S5 AC5: answers each sentence', () => {
    expect(checkTagInput(tag)).toBeNull();
    expect(checkTagInput({ ...tag, grossUnits: 80_000, stoneUnits: 90_000 })).toBe('Stones cannot weigh more than the piece.');
    expect(checkTagInput({ ...tag, grossUnits: 0, stoneUnits: 0 })).toBe('Enter what the piece weighs on the scale.');
    expect(checkTagInput({ ...tag, name: '  ' })).toBe('Name the piece.');
    expect(checkTagInput({ ...tag, tagNo: '' })).toBe('Give the piece a tag number.');
    expect(checkTagInput({ ...tag, scaleId: '' })).toBe('Pick the scale this piece was weighed on.');
  });
  it('S5 AC3 / S11 AC2: the count sentences and hints', () => {
    expect(kindFullMessage(4, 'Polki Kada · pair')).toBe('All 4 Polki Kada · pair on the list are already tagged.');
    expect(kindFilledNotice(4, 'Temple Haram · Chettinad')).toBe(
      'All 4 Temple Haram · Chettinad on the list are already tagged. The owner sees the extra one at the match.',
    );
    expect(KIND_NOT_ON_LIST_HINT).toBe("Not on this parcel's list. The owner sees it at the match.");
    expect(parcelFullMessage(12)).toBe("All 12 items on this parcel's list are already tagged.");
  });
});
describe('the kind difference line', () => {
  const listed = [{ kindId: 'CAT-1', kind: 'Semi Nakas', count: 2 }];
  const tagged = (...rows: Array<[string, string]>) => rows.map(([kindId, kind]) => ({ kindId, kind, count: 1 }));
  it('names the listed and tagged kinds, the listed ones first, when they differ', () => {
    expect(kindDifferenceLine(listed, tagged(['CAT-2', 'Nakas'], ['CAT-1', 'Semi Nakas']))).toBe('Listed: Semi Nakas 2 · Tagged: Semi Nakas 1, Nakas 1');
    expect(kindDifferenceLine(listed, tagged(['CAT-2', 'Nakas'], ['CAT-2', 'Nakas']))).toBe('Listed: Semi Nakas 2 · Tagged: Nakas 2');
  });
  it('is null when the kinds are the same, in any order, and rows of one kind are added up', () => {
    expect(kindDifferenceLine(listed, tagged(['CAT-1', 'Semi Nakas'], ['CAT-1', 'Semi Nakas']))).toBeNull();
    const two = [{ kindId: 'CAT-1', kind: 'Semi Nakas', count: 1 }, { kindId: 'CAT-2', kind: 'Nakas', count: 1 }, { kindId: 'CAT-1', kind: 'Semi Nakas', count: 1 }];
    expect(kindDifferenceLine(two, tagged(['CAT-2', 'Nakas'], ['CAT-1', 'Semi Nakas'], ['CAT-1', 'Semi Nakas']))).toBeNull();
  });
  it('is null while tagging is not finished', () => {
    expect(kindDifferenceLine(listed, tagged(['CAT-1', 'Semi Nakas']))).toBeNull();
    expect(kindDifferenceLine(listed, [])).toBeNull();
  });
});
describe('labels, stage and next action (EP-21-S3, S10)', () => {
  it('S3 AC1: one reading is the whole parcel, more are trays', () => {
    expect(trayLabel(1, 1)).toBe('Whole parcel');
    expect(trayLabel(1, 20)).toBe('Tray 1');
    expect(trayLabel(20, 20)).toBe('Tray 20');
  });
  it('S2 AC4: the manifest total is the sum of the rows', () => {
    expect(manifestItemCount([{ count: 4 }, { count: 3 }, { count: 4 }, { count: 1 }])).toBe(12);
    expect(manifestItemCount([])).toBe(0);
  });
  it('S10 AC1: stage and next action for the three states', () => {
    expect(parcelStage({ weighings: 0, tagged: 0, expected: 0 })).toBe(1);
    expect(parcelStage({ weighings: 1, tagged: 7, expected: 12 })).toBe(2);
    expect(parcelStage({ weighings: 1, tagged: 9, expected: 9 })).toBe(3);
    expect(nextAction(1, 'open')).toBe('Weigh it');
    expect(nextAction(2, 'open')).toBe('Keep tagging');
    expect(nextAction(3, 'open')).toBe('Match and release');
  });
  it('S10 AC4: a stopped parcel says Open', () => {
    expect(nextAction(2, 'stopped')).toBe('Open');
    expect(nextAction(3, 'stopped')).toBe('Open');
  });
  it('S10 AC2: a draft 3 days old is flagged, a younger one is not', () => {
    const day = 24 * 60 * 60 * 1000;
    const now = Date.UTC(2026, 11, 2, 10);
    expect(DRAFT_FLAG_DAYS).toBe(3);
    expect(draftAgeLabel(now - 3 * day, now)).toBe('Draft for 3 days');
    expect(draftAgeLabel(now - 5 * day - 1, now)).toBe('Draft for 5 days');
    expect(draftAgeLabel(now - 3 * day + 1, now)).toBeNull();
    expect(draftAgeLabel(null, now)).toBeNull();
  });
});
describe('re-weigh (EP-21-S8)', () => {
  it('S8 AC1: equal units match, 20 mg apart differs', () => {
    expect(reweighText(148_500, 148_500)).toBe('Matches');
    expect(reweighText(148_500, 148_300)).toBe('Differs by 20 mg. Send the tag back to be weighed again.');
    expect(reweighText(148_500, 148_505)).toBe('Differs by 0.5 mg. Send the tag back to be weighed again.');
  });
  it('S8 AC1: refuses a weight that is not whole units', () => {
    expect(() => reweighText(1.5, 1)).toThrow(RangeError);
  });
});
