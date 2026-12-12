import { describe, expect, it } from 'vitest';
import { createQueryClient } from '../../../query/query-client';
import { fail, fakeApi, fakeTimers, ok } from '../../../query/test-support';
import type { TagLabelData } from './TagLabel';
import { buildTagJob, loadTagLabels, MAX_COPIES, PRINT_WORDS, startPrint } from './useTagPrint';

const label = (tagNo: string): TagLabelData => ({
  tagNo,
  name: 'Choker',
  purity: '22K',
  huid: null,
  grossG: '10.0000',
  stoneG: '1.0000',
  netG: '9.0000',
  stoneCount: null,
  size: null,
});

describe('buildTagJob', () => {
  const a = label('TAG-1');
  const b = label('TAG-2');
  it('repeats each label in order', () => {
    expect(buildTagJob([a, b], 1)).toEqual([a, b]);
    expect(buildTagJob([a, b])).toEqual([a, b]);
    expect(buildTagJob([a, b], 3)).toEqual([a, a, a, b, b, b]);
  });
  it('treats a copies value that is not a whole number of 1 or more as 1', () => {
    for (const copies of [0, -2, 2.5, Number.NaN]) expect(buildTagJob([a], copies)).toEqual([a]);
  });
  it('caps copies at MAX_COPIES', () => {
    expect(MAX_COPIES).toBe(99);
    expect(buildTagJob([a], 500)).toHaveLength(MAX_COPIES);
  });
  it('keeps an empty list empty', () => {
    expect(buildTagJob([], 4)).toEqual([]);
  });
});

function fakeEnv(order: 'afterprint-first' | 'return-first' | 'both') {
  const log = { prints: 0, closed: 0, removed: 0 };
  let listener: (() => void) | null = null;
  const env = {
    print() {
      log.prints += 1;
      if (order === 'afterprint-first' || order === 'both') listener?.();
    },
    onAfterPrint(cb: () => void) {
      listener = cb;
      return () => {
        log.removed += 1;
      };
    },
  };
  return { env, log, fireAfterPrint: () => listener?.() };
}

describe('startPrint', () => {
  it('prints once and closes once when afterprint fires first', () => {
    const { env, log } = fakeEnv('afterprint-first');
    startPrint(env, () => {
      log.closed += 1;
    });
    expect(log).toMatchObject({ prints: 1, closed: 1 });
  });
  it('closes once when print() returns first and afterprint comes later', () => {
    const { env, log, fireAfterPrint } = fakeEnv('return-first');
    startPrint(env, () => {
      log.closed += 1;
    });
    fireAfterPrint();
    expect(log).toMatchObject({ prints: 1, closed: 1, removed: 1 });
  });
  it('closes once when both happen', () => {
    const { env, log, fireAfterPrint } = fakeEnv('both');
    startPrint(env, () => {
      log.closed += 1;
    });
    fireAfterPrint();
    expect(log).toMatchObject({ prints: 1, closed: 1 });
  });
});

describe('PRINT_WORDS', () => {
  it('never claims the label printed', () => {
    const words = [PRINT_WORDS.preparing, PRINT_WORDS.dialog, PRINT_WORDS.closed, PRINT_WORDS.failed(['TAG-1'])];
    for (const w of words) expect(w).not.toMatch(/\b(done|success|successfully|printed successfully)\b/i);
    expect(PRINT_WORDS.dialog).toContain('Nothing has printed yet');
    expect(PRINT_WORDS.failed(['TAG-1', 'TAG-2'])).toBe('Could not read TAG-1, TAG-2 so nothing was sent to print.');
  });
});

const pieceAnswer = (tagNo: string, over: Record<string, unknown> = {}) =>
  ok({
    ok: true,
    piece: {
      tagNo,
      name: `Piece ${tagNo}`,
      purity: '22K',
      huid: '9X82K1',
      grossG: '48.6500',
      stoneG: '7.0600',
      pureGoldG: '41.5900',
      stoneCount: 5,
      size: null,
      version: 1,
      ...over,
    },
  });

function cache() {
  const fake = fakeApi();
  const clock = fakeTimers();
  return { fake, client: createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers }) };
}

describe('loadTagLabels', () => {
  it('reads each tag afresh and keeps the input order', async () => {
    const { fake, client } = cache();
    fake.on('readPiece', (input) => pieceAnswer((input as { tagNo: string }).tagNo));
    const first = await loadTagLabels(client, ['TAG-2', 'TAG-1']);
    expect(first.failed).toEqual([]);
    expect(first.labels.map((l) => l.tagNo)).toEqual(['TAG-2', 'TAG-1']);
    expect(fake.callsOf('readPiece')).toHaveLength(2);
    await loadTagLabels(client, ['TAG-2', 'TAG-1']);
    expect(fake.callsOf('readPiece')).toHaveLength(4);
  });
  it('uses the answer pureGoldG as the net weight', async () => {
    const { fake, client } = cache();
    fake.on('readPiece', () => pieceAnswer('TAG-1', { pureGoldG: '12.3400' }));
    const { labels } = await loadTagLabels(client, ['TAG-1']);
    expect(labels[0].netG).toBe('12.3400');
  });
  it('names a tag whose read fails', async () => {
    const { fake, client } = cache();
    fake.on('readPiece', (input) => {
      const { tagNo } = input as { tagNo: string };
      return tagNo === 'TAG-2' ? fail('not_found', 'No such piece.') : pieceAnswer(tagNo);
    });
    const { labels, failed } = await loadTagLabels(client, ['TAG-1', 'TAG-2']);
    expect(failed).toEqual(['TAG-2']);
    expect(labels.map((l) => l.tagNo)).toEqual(['TAG-1']);
  });
});
