import { ESTIMATE_MESSAGES, TEAM_MESSAGES } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { renderAs } from '../../test-support/render-as';
import { cacheWith } from '../approvals/approval-test-support';
import { setsQuery } from '../sets/set-queries';
import { missingForEstimate } from './estimate-queries';
import { EstimateNew } from './EstimateNew';
const SETS = { ok: true, items: [{ id: 'SET-001', name: 'Bridal set', pieceCount: 3 }], nextCursor: null, pageSize: 200 };
describe('make an estimate', () => {
  it('shows the customer and pieces sections, the add-a-set picker, the totals strip and the save button closed', async () => {
    const { queries } = await cacheWith([{ def: setsQuery('open'), answer: SETS }]);
    const html = renderAs('Rajesh Verma', 'staff', <EstimateNew />, { queries });
    for (const text of ['Customer', 'Pieces', 'Scan or type a tag', 'Add it', 'Add a set', 'Bridal set · SET-001', 'Add the set', 'Gross', 'Stone', 'Net', 'Save estimate']) {
      expect(html).toContain(text);
    }
    expect(html).toContain(ESTIMATE_MESSAGES.pickCustomer);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>Save estimate/);
    expect(html).not.toMatch(/₹|INR|Rs\b|Amount/);
  });
  it('the owner sees the form', async () => {
    const { queries } = await cacheWith([{ def: setsQuery('open'), answer: SETS }]);
    expect(renderAs('Sanjay Seth', 'owner', <EstimateNew />, { queries })).toContain('Save estimate');
  });
  it('staff outside the sales team see the sentence and no form', () => {
    for (const teams of [[], ['finance']] as const) {
      const html = renderAs('Deepak Rao', 'staff', <EstimateNew />, { teams: [...teams] });
      expect(html).toContain(TEAM_MESSAGES.estimateSales);
      expect(html).not.toContain('Save estimate');
    }
  });
  it('says what is missing before the button opens', () => {
    expect(missingForEstimate(false, 0)).toBe(ESTIMATE_MESSAGES.pickCustomer);
    expect(missingForEstimate(true, 0)).toBe(ESTIMATE_MESSAGES.noPieces);
    expect(missingForEstimate(true, 2)).toBeNull();
  });
});
