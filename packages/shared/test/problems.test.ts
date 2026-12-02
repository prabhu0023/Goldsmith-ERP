import { describe, expect, it } from 'vitest';
import {
  JOB_MESSAGES,
  MIN_PROBLEM_TEXT,
  PARCEL_MESSAGES,
  PROBLEM_MESSAGES,
  PROBLEM_TARGET_KINDS,
  problemCardTitle,
  problemRaisedLine,
  STOP_THE_LINE_WORDS,
} from '../src/index.js';
describe('EP-24 stop the line words', () => {
  it('a problem stops a parcel, a job or a piece, and needs at least 3 characters', () => {
    expect(PROBLEM_TARGET_KINDS).toEqual(['parcel', 'job', 'piece']);
    expect(MIN_PROBLEM_TEXT).toBe(3);
  });
  it('S2: every stopped target says only the owner can start it again', () => {
    expect(PROBLEM_MESSAGES.stopped).toEqual({
      parcel: PARCEL_MESSAGES.stopped,
      job: JOB_MESSAGES.stopped,
      piece: 'This piece is stopped. Only the owner can start it again.',
    });
    expect(PROBLEM_MESSAGES.stopped.parcel).toBe('This parcel is stopped. Only the owner can start it again.');
    expect(PROBLEM_MESSAGES.stopped.job).toBe('This job is stopped. Only the owner can start it again.');
  });
  it('the refusal sentences', () => {
    expect(PROBLEM_MESSAGES).toMatchObject({
      sayWhatIsWrong: 'Say what is wrong.',
      closedPiece: 'A closed piece cannot be stopped.',
      onlyOwnerClears: 'Only the owner can clear a problem.',
      karigarOwnJobOnly: 'A karigar can only work on their own jobs.',
    });
  });
  it('BR-24-2: the composer words of mockup 13', () => {
    expect(STOP_THE_LINE_WORDS).toEqual({
      title: 'Stop the line',
      nothingMoves: 'Nothing moves until the owner clears it',
      question: 'What is wrong?',
      send: 'Tell the owner',
      cancel: 'Cancel',
    });
  });
  it('S8: the owner card names who stopped what', () => {
    expect(problemCardTitle({ raisedByName: 'Vijay Kumar', raisedByRole: 'karigar', targetKind: 'job', targetId: 'MO-2026-118' })).toBe(
      'Vijay Kumar stopped his own job MO-2026-118',
    );
    expect(problemCardTitle({ raisedByName: 'Rajesh Verma', raisedByRole: 'staff', targetKind: 'parcel', targetId: 'BATCH-2026-044' })).toBe(
      'Rajesh Verma stopped BATCH-2026-044',
    );
    expect(problemCardTitle({ raisedByName: 'Rajesh Verma', raisedByRole: 'staff', targetKind: 'job', targetId: 'MO-2026-118' })).toBe(
      'Rajesh Verma stopped MO-2026-118',
    );
    expect(problemCardTitle({ raisedByName: 'Sanjay Seth', raisedByRole: 'owner', targetKind: 'piece', targetId: 'TAG-8802' })).toBe(
      'Sanjay Seth stopped TAG-8802',
    );
  });
  it('S8: a karigar raised it from the bench', () => {
    expect(problemRaisedLine('karigar', '08:40')).toBe('Raised from the bench 08:40');
    expect(problemRaisedLine('staff', '08:40')).toBe('Raised 08:40');
    expect(problemRaisedLine('owner', '16:05')).toBe('Raised 16:05');
  });
});
