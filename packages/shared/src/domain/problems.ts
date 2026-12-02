/**
 * Stop the line (EP-24): anyone can raise a problem on a parcel, a job or a piece, and only the
 * owner can clear it (BR-24-1). The sentences, the composer words of mockup 13 and the owner's
 * card text live here so the server and every screen say the same thing.
 */
import { JOB_MESSAGES } from './karigar-jobs.js';
import { PARCEL_MESSAGES } from './parcel-intake.js';
import { PIECE_MESSAGES } from './piece-lifecycle.js';
/** What a problem can stop; `targetId` is the parcel code, the job code or the tag number. */
export const PROBLEM_TARGET_KINDS = ['parcel', 'job', 'piece'] as const;
export type ProblemTargetKind = (typeof PROBLEM_TARGET_KINDS)[number];
/** The fewest characters a problem's text may have once trimmed (S3 AC2, S4 AC5). */
export const MIN_PROBLEM_TEXT = 3;
export const PROBLEM_MESSAGES = {
  sayWhatIsWrong: 'Say what is wrong.',
  closedPiece: 'A closed piece cannot be stopped.',
  onlyOwnerClears: 'Only the owner can clear a problem.',
  karigarOwnJobOnly: 'A karigar can only work on their own jobs.',
  /** The sentence every move on a stopped target is refused with (S2). */
  stopped: {
    parcel: PARCEL_MESSAGES.stopped,
    job: JOB_MESSAGES.stopped,
    piece: PIECE_MESSAGES.stopped,
  } satisfies Record<ProblemTargetKind, string>,
} as const;
/** The staff composer (mockup 13, BR-24-2). */
export const STOP_THE_LINE_WORDS = {
  title: 'Stop the line',
  nothingMoves: 'Nothing moves until the owner clears it',
  question: 'What is wrong?',
  send: 'Tell the owner',
  cancel: 'Cancel',
} as const;
export interface ProblemCardInput {
  raisedByName: string;
  raisedByRole: 'owner' | 'staff' | 'karigar';
  targetKind: ProblemTargetKind;
  targetId: string;
}
/** The owner's card title: "Vijay Kumar stopped his own job MO-2026-118" (mockup 13). */
export function problemCardTitle({ raisedByName, raisedByRole, targetKind, targetId }: ProblemCardInput): string {
  if (raisedByRole === 'karigar' && targetKind === 'job') return `${raisedByName} stopped his own job ${targetId}`;
  return `${raisedByName} stopped ${targetId}`;
}
/** The card's second line: "Raised from the bench 08:40" for a karigar, else "Raised 08:40". */
export function problemRaisedLine(role: ProblemCardInput['raisedByRole'], hhmm: string): string {
  return role === 'karigar' ? `Raised from the bench ${hhmm}` : `Raised ${hhmm}`;
}
