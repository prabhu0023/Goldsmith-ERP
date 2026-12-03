/**
 * The token check at applyEdit (EP-25-S8, S9 AC1, S6 AC4): a wrong, expired, reused or foreign token
 * never changes a tag. A wrong try is counted in its own committed write, so the count survives
 * the refused request; the Ath wrong try burns the token.
 */
import { EDIT_MESSAGES, MIN } from '@goldsmith/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { releaseTogether } from '../support/concurrency.js';
import {
  addEditPiece,
  agree,
  agreed,
  apply,
  type EditsHarness,
  editRow,
  otherDigits,
  pieceFacts,
  proposed,
  startEditsHarness,
  tokensOf,
} from './edits-test-helpers.js';

describeDb('token checks at apply (EP-25-S8, S9)', () => {
  let h: EditsHarness;
  beforeAll(async () => {
    h = await startEditsHarness();
  });
  afterAll(async () => {
    await h?.close();
  });
  let seq = 0;
  /** A fresh piece with a token_sent proposal; returns its code, tag and digits. */
  const open = async (field = 'grossG', to = '48.6100') => {
    const tagNo = `TAG-83${String(++seq).padStart(2, '0')}`;
    await addEditPiece(h, tagNo);
    const code = await proposed(h, h.rajesh, { tagNo, field, to });
    return { code, tagNo, digits: await agreed(h, code) };
  };

  it('S8 AC1, S6 AC4: a token 11 minutes old is refused as expired before any sweep, the row is kept and the piece unchanged', async () => {
    const { code, tagNo, digits } = await open();
    h.clock.advance(11 * MIN);
    expect(await apply(h, h.owner, code, digits)).toMatchObject({
      status: 422,
      body: { code: 'rule_refused', message: EDIT_MESSAGES.tokenExpired },
    });
    expect((await pieceFacts(h, tagNo)).gross_units).toBe(486_500);
    expect((await tokensOf(h, code))[0]).toMatchObject({ expired_at: null, used_at: null });
    expect((await editRow(h, code)).status).toBe('token_sent');
  });

  it('S8: the token works at 9 minutes and is expired at exactly 10', async () => {
    const a = await open();
    h.clock.advance(10 * MIN);
    expect((await apply(h, h.owner, a.code, a.digits)).body).toMatchObject({ message: EDIT_MESSAGES.tokenExpired });
    const b = await open();
    h.clock.advance(9 * MIN);
    expect((await apply(h, h.owner, b.code, b.digits)).status).toBe(200);
  });

  it('S8 AC2: a wrong code is refused as not right, attempts goes up by 1 and the piece is unchanged', async () => {
    const { code, tagNo, digits } = await open();
    expect(await apply(h, h.owner, code, otherDigits(digits))).toMatchObject({
      status: 422,
      body: { code: 'rule_refused', message: EDIT_MESSAGES.tokenWrong },
    });
    expect((await tokensOf(h, code))[0]).toMatchObject({ attempts: 1, used_at: null });
    expect((await pieceFacts(h, tagNo)).gross_units).toBe(486_500);
    expect((await apply(h, h.owner, code, digits)).status).toBe(200);
  });

  it('S8 AC3: the digits that applied one proposal do not work on another', async () => {
    const first = await open('name', 'First name');
    const second = await open('name', 'Second name');
    expect((await apply(h, h.owner, first.code, first.digits)).status).toBe(200);
    const res = await apply(h, h.owner, second.code, first.digits === second.digits ? otherDigits(first.digits) : first.digits);
    expect(res.status).toBe(422);
    expect(res.body.message).toBe(EDIT_MESSAGES.tokenWrong);
    expect((await editRow(h, second.code)).status).toBe('token_sent');
  });

  it('S8: a used token cannot apply again', async () => {
    const { code, digits } = await open('name', 'Used once');
    expect((await apply(h, h.owner, code, digits)).status).toBe(200);
    expect((await apply(h, h.owner, code, digits)).body).toMatchObject({ message: EDIT_MESSAGES.alreadyDecided });
  });

  it('S8 AC4: after a re-issue the earlier token is refused as not right and the new one works', async () => {
    const { code, digits: oldDigits } = await open();
    expect((await agree(h, h.owner, code)).status).toBe(200);
    const fresh = h.tokens.digitsFor(code);
    const wrong = oldDigits === fresh ? otherDigits(oldDigits) : oldDigits;
    expect((await apply(h, h.owner, code, wrong)).body).toMatchObject({ message: EDIT_MESSAGES.tokenWrong });
    expect((await apply(h, h.owner, code, fresh)).status).toBe(200);
  });

  it('S8 AC5: a proposal with no token is refused with "Ask for a token first."', async () => {
    await addEditPiece(h, 'TAG-8390');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8390', field: 'name', to: 'No token yet' });
    expect(await apply(h, h.owner, code, '123456')).toMatchObject({ status: 422, body: { message: EDIT_MESSAGES.askForToken } });
    expect(await apply(h, h.owner, code)).toMatchObject({ status: 422, body: { message: EDIT_MESSAGES.askForToken } });
  });

  it('S8: a token that could not be sent never applies', async () => {
    await addEditPiece(h, 'TAG-8391');
    const code = await proposed(h, h.rajesh, { tagNo: 'TAG-8391', field: 'name', to: 'Not delivered' });
    h.tokens.failNext();
    expect((await agree(h, h.owner, code)).body).toMatchObject({ sent: false });
    expect((await apply(h, h.owner, code, h.tokens.digitsFor(code))).body).toMatchObject({ message: EDIT_MESSAGES.askForToken });
    expect((await editRow(h, code)).status).toBe('token_sent');
  });

  it('S8: with the rule on and no token typed, apply is refused as validation', async () => {
    const { code } = await open();
    expect((await apply(h, h.owner, code)).status).toBe(400);
  });

  it('S9 AC1: the 3rd wrong code burns the token; later codes, even the right one, get "Too many wrong tokens."', async () => {
    const { code, tagNo, digits } = await open();
    const wrong = otherDigits(digits);
    expect((await apply(h, h.owner, code, wrong)).body).toMatchObject({ message: EDIT_MESSAGES.tokenWrong });
    expect((await apply(h, h.owner, code, wrong)).body).toMatchObject({ message: EDIT_MESSAGES.tokenWrong });
    expect((await apply(h, h.owner, code, wrong)).body).toMatchObject({ message: EDIT_MESSAGES.tooManyWrong });
    expect((await tokensOf(h, code))[0]).toMatchObject({ attempts: 3, used_reason: 'too_many_attempts' });
    expect((await apply(h, h.owner, code, digits)).body).toMatchObject({ message: EDIT_MESSAGES.tooManyWrong });
    expect((await pieceFacts(h, tagNo)).gross_units).toBe(486_500);
    // A new token works again.
    expect((await agree(h, h.owner, code)).status).toBe(200);
    expect((await apply(h, h.owner, code, h.tokens.digitsFor(code))).status).toBe(200);
  });

  it('two applies with one token at the same moment: exactly one succeeds', async () => {
    const { code, tagNo, digits } = await open();
    const results = await releaseTogether([() => apply(h, h.owner, code, digits), () => apply(h, h.owner, code, digits)]);
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status !== 200)[0].body.code).toBe('rule_refused');
    expect((await pieceFacts(h, tagNo)).gross_units).toBe(486_100);
    expect((await editRow(h, code)).status).toBe('applied');
  });
});
