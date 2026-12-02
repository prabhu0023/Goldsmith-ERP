import { describe, expect, it } from 'vitest';
import {
  checkPieceTransition,
  isPieceState,
  nextPieceStates,
  PIECE_MESSAGES,
  PIECE_STATE_WORDS,
  PIECE_STATES,
  PIECE_TRANSITIONS,
  type PieceState,
  WITH_QC_STATES,
} from '../src/index.js';

/** Every allowed move, written out from EP-22-S2 AC1; a stopped piece's move depends on its prevStatus. */
const ALLOWED: ReadonlyArray<[PieceState, PieceState]> = [
  ['draft', 'with_owner'],
  ['draft', 'in_stock'],
  ['draft', 'stopped'],
  ['with_owner', 'in_stock'],
  ['with_owner', 'draft'],
  ['with_owner', 'scrapped'],
  ['with_owner', 'stopped'],
  ['in_stock', 'billed'],
  ['in_stock', 'scrapped'],
  ['in_stock', 'stopped'],
];

describe('piece lifecycle (EP-22-S2)', () => {
  it('S2 AC1: the shared table allows exactly the moves of the story, and nothing out of billed or scrapped', () => {
    expect(PIECE_STATES).toEqual(['draft', 'with_owner', 'stopped', 'in_stock', 'billed', 'scrapped']);
    const allowed = new Set(ALLOWED.map(([f, t]) => `${f}>${t}`));
    for (const from of PIECE_STATES) {
      if (from === 'stopped') continue;
      for (const to of PIECE_STATES) {
        const sentence = checkPieceTransition('TAG-8841', from, null, to);
        expect(sentence === null, `${from} -> ${to}`).toBe(allowed.has(`${from}>${to}`));
      }
    }
    expect(PIECE_TRANSITIONS.billed).toEqual([]);
    expect(PIECE_TRANSITIONS.scrapped).toEqual([]);
  });

  it('S2 AC1: a stopped piece goes back to its prevStatus only', () => {
    for (const prev of ['in_stock', 'draft', 'with_owner'] as const) {
      expect(nextPieceStates('stopped', prev)).toEqual([prev]);
      for (const to of PIECE_STATES) {
        expect(checkPieceTransition('TAG-8802', 'stopped', prev, to), `stopped(${prev}) -> ${to}`).toBe(
          to === prev ? null : 'This piece is stopped. Only the owner can start it again.',
        );
      }
    }
    expect(nextPieceStates('stopped', null)).toEqual([]);
    expect(checkPieceTransition('TAG-8802', 'stopped', null, 'in_stock')).toBe('This piece is stopped. Only the owner can start it again.');
  });

  it('S2 AC2: in stock to draft or with the owner is refused with the proposed sentence', () => {
    expect(checkPieceTransition('TAG-8841', 'in_stock', null, 'draft')).toBe('TAG-8841 cannot go from In stock to Draft.');
    expect(checkPieceTransition('TAG-8841', 'in_stock', null, 'with_owner')).toBe(
      'TAG-8841 cannot go from In stock to With the owner.',
    );
  });

  it('S6 AC1, S8 AC1, AC2: the sale and freeze sentences', () => {
    expect(checkPieceTransition('TAG-8841', 'billed', null, 'billed')).toBe('TAG-8841 is already taken. It was billed a moment ago.');
    expect(checkPieceTransition('TAG-8802', 'stopped', 'in_stock', 'billed')).toBe('This piece is stopped. Only the owner can start it again.');
    expect(PIECE_MESSAGES.stopped).toBe('This piece is stopped. Only the owner can start it again.');
    for (const to of ['in_stock', 'scrapped', 'stopped', 'draft'] as const) {
      expect(checkPieceTransition('TAG-7914', 'billed', null, to)).toBe('TAG-7914 is billed. Its weights are locked.');
    }
    for (const to of PIECE_STATES) expect(checkPieceTransition('TAG-7001', 'scrapped', null, to)).toBe('TAG-7001 is scrapped.');
    expect(PIECE_MESSAGES.billedLocked('TAG-7914')).toBe('TAG-7914 is billed. Its weights are locked.');
  });

  it('names every state in words, and With QC holds draft, with the owner and stopped (FU-EP22-01)', () => {
    expect(Object.keys(PIECE_STATE_WORDS)).toEqual([...PIECE_STATES]);
    expect(PIECE_STATE_WORDS.with_owner).toBe('With the owner');
    expect(WITH_QC_STATES).toEqual(['draft', 'with_owner', 'stopped']);
    expect(isPieceState('in_stock')).toBe(true);
    expect(isPieceState('held')).toBe(false);
  });
});
