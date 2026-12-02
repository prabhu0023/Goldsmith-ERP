/**
 * Token request limits (EP-25-S9 AC2 to AC4): R tokens per proposal and O per owner per window,
 * counted before anything is created or sent. Small limits come from the environment variables.
 */
import { EDIT_MESSAGES, MIN } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addEditPiece, agree, type EditsHarness, editRow, proposed, startEditsHarness, tokensOf } from './edits-test-helpers.js';

describeDb('token request limits (EP-25-S9)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness({
      env: { EDIT_TOKEN_PER_PROPOSAL: '2', EDIT_TOKEN_PER_OWNER: '3', EDIT_TOKEN_WINDOW_MINUTES: '15' },
    });
    for (const tag of ['TAG-8401', 'TAG-8402', 'TAG-8403']) await addEditPiece(h, tag);
  });
  afterAll(async () => {
    await h?.close();
  });
  const limited = { status: 429, body: { code: 'rate_limited', message: EDIT_MESSAGES.tooManyCodes } };

  it('S9 AC2, AC3, AC4: R per proposal, then O per owner across proposals, then a new window', async () => {
    h.clock.set(new Date('2026-11-21T10:00:00.000Z'));
    const a = await proposed(h, h.rajesh, { tagNo: 'TAG-8401', field: 'name', to: 'Name A' });
    const b = await proposed(h, h.rajesh, { tagNo: 'TAG-8402', field: 'name', to: 'Name B' });
    const c = await proposed(h, h.rajesh, { tagNo: 'TAG-8403', field: 'name', to: 'Name C' });
    expect((await agree(h, h.owner, a)).status).toBe(200);
    expect((await agree(h, h.owner, a)).status).toBe(200);
    const sent = h.tokens.sent.length;
    // The third request on A is over R = 2: nothing is created or sent.
    expect(await agree(h, h.owner, a)).toEqual(limited);
    expect(h.tokens.sent).toHaveLength(sent);
    expect(await tokensOf(h, a)).toHaveLength(2);
    // B is a different proposal: its first request is the owner's third (O = 3).
    expect((await agree(h, h.owner, b)).status).toBe(200);
    // The owner's fourth request, on a proposal with no token yet, is over O.
    expect(await agree(h, h.owner, c)).toEqual(limited);
    expect(await tokensOf(h, c)).toEqual([]);
    expect((await editRow(h, c)).status).toBe('proposed');
    // The window is over: asking again issues a new token.
    h.clock.advance(15 * MIN);
    expect((await agree(h, h.owner, a)).status).toBe(200);
    expect(await tokensOf(h, a)).toHaveLength(3);
  });
});
