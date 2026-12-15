/**
 * The piece lifecycle (EP-22-S2, S8): the seven states, their words, the one transition table and
 * the refusal sentences. The api's transition module (packages/api/src/stock) is the authority
 * and the only writer of a piece's status; web uses the same table for instant feedback.
 *
 * Table (proposed from the prototype transitions, to confirm with EP-23, EP-24 and EP-27):
 *   draft      -> with_owner, in_stock, stopped
 *   with_owner -> in_stock, draft, scrapped, stopped (EP-24-S4: a raised problem)
 *   in_stock   -> billed, scrapped, stopped, with_owner (EP-27-S4: a scrap request parks the piece), on_approval
 *   on_approval -> in_stock (it came back), billed (sold from the memo); nothing else, so it is never stopped, scrapped or edited
 *   stopped    -> its prevStatus only (the owner's clear, EP-24); any other move is refused
 *   billed, scrapped -> nothing
 * v1 has no holds, so no state reserves a piece. The sentences are proposed wording (FU-EP22-02).
 */
export const PIECE_STATES = ['draft', 'with_owner', 'stopped', 'in_stock', 'on_approval', 'billed', 'scrapped'] as const;
export type PieceState = (typeof PIECE_STATES)[number];

export const isPieceState = (value: string): value is PieceState => (PIECE_STATES as readonly string[]).includes(value);

/** The state words of mockup 01 (STATE WORDS v3), as refusals and the stock screen show them. */
export const PIECE_STATE_WORDS: Record<PieceState, string> = {
  draft: 'Draft',
  with_owner: 'With the owner',
  stopped: 'Stopped',
  in_stock: 'In stock',
  on_approval: 'On approval',
  billed: 'Billed',
  scrapped: 'Scrapped',
};

/** Where each state may go. A stopped piece goes back to its prevStatus only (checkPieceTransition). */
export const PIECE_TRANSITIONS: Readonly<Record<PieceState, readonly PieceState[]>> = {
  draft: ['with_owner', 'in_stock', 'stopped'],
  with_owner: ['in_stock', 'draft', 'scrapped', 'stopped'],
  in_stock: ['billed', 'scrapped', 'stopped', 'with_owner', 'on_approval'],
  on_approval: ['in_stock', 'billed'],
  stopped: [],
  billed: [],
  scrapped: [],
};

/**
 * The states counted and listed under "With QC" (planner's recommendation, FU-EP22-01 asks the
 * owner to confirm): every unsellable, unfinished piece. The server count and the list filter
 * both use this one constant.
 */
export const WITH_QC_STATES = ['draft', 'with_owner', 'stopped'] as const satisfies readonly PieceState[];

export const PIECE_MESSAGES = {
  cannotGo: (tag: string, from: PieceState, to: PieceState) =>
    `${tag} cannot go from ${PIECE_STATE_WORDS[from]} to ${PIECE_STATE_WORDS[to]}.`,
  alreadyTaken: (tag: string) => `${tag} is already taken. It was billed a moment ago.`,
  stopped: 'This piece is stopped. Only the owner can start it again.',
  billedLocked: (tag: string) => `${tag} is billed. Its weights are locked.`,
  scrapped: (tag: string) => `${tag} is scrapped.`,
} as const;

/** The states `from` may move to; a stopped piece only to its `prev` (none when prev is missing). */
export function nextPieceStates(from: PieceState, prev: PieceState | null): readonly PieceState[] {
  if (from === 'stopped') return prev !== null && prev !== 'stopped' ? [prev] : [];
  return PIECE_TRANSITIONS[from];
}

/**
 * Null when `tag` may go from `from` (with `prev` when stopped) to `to`; otherwise the refusal
 * sentence. A second sale of a billed piece is "already taken" (S6); any other change to a billed
 * piece is "locked" (S8 AC2); any move of a stopped piece other than back to its `prev` (a sale, an
 * edit, a scrap) is "stopped" (S8 AC1, EP-24-S2 AC3).
 */
export function checkPieceTransition(tag: string, from: PieceState, prev: PieceState | null, to: PieceState): string | null {
  if (from === 'billed') return to === 'billed' ? PIECE_MESSAGES.alreadyTaken(tag) : PIECE_MESSAGES.billedLocked(tag);
  if (from === 'scrapped') return PIECE_MESSAGES.scrapped(tag);
  if (nextPieceStates(from, prev).includes(to)) return null;
  if (from === 'stopped') return PIECE_MESSAGES.stopped;
  return PIECE_MESSAGES.cannotGo(tag, from, to);
}
