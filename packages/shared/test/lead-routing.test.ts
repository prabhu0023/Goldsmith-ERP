/** The shared lead routing rules (EP-30-S2, S3, S4, S7, S8). */
import { describe, expect, it } from 'vitest';
import {
  assertCanRoute,
  DomainError,
  gramsToUnits,
  isFullyRouted,
  isStockLead,
  LEAD_ROUTE_MESSAGES,
  lineKindMatches,
  lineMatchCloseness,
  pieceGone,
  settledLeadState,
  settledStockLeadState,
  withinWeightWindow,
} from '../src/index.js';
const units = (g: string): number => {
  const parsed = gramsToUnits(g);
  if (!parsed.ok) throw new Error(parsed.error);
  return parsed.units;
};
describe('lead routing sentences', () => {
  it('holds the sentences the stories give', () => {
    expect(LEAD_ROUTE_MESSAGES.alreadyRouted).toBe('That line has already been routed.');
    expect(LEAD_ROUTE_MESSAGES.closed).toBe('This lead is closed.');
    expect(LEAD_ROUTE_MESSAGES.notInStock('TAG-8841')).toBe('TAG-8841 is not in stock.');
    expect(LEAD_ROUTE_MESSAGES.oneLink(2)).toBe('A link covers one piece. This line asks for 2, so make it.');
    expect(LEAD_ROUTE_MESSAGES.oneLinkLimit(2)).toBe('This line asks for 2. 2 pieces are already linked.');
    expect(LEAD_ROUTE_MESSAGES.otherKind('stock')).toBe('This lead is already being sold from stock. Start a new lead to make it.');
    expect(LEAD_ROUTE_MESSAGES.otherKind('make')).toBe('This lead is already being made. Start a new lead to sell it from stock.');
    expect(LEAD_ROUTE_MESSAGES.soldCannotUnlink('TAG-8841')).toBe('TAG-8841 has been sold, so it cannot be unlinked.');
    expect(LEAD_ROUTE_MESSAGES.needCustomer).toBe('Pick the customer for this sale.');
    expect(LEAD_ROUTE_MESSAGES.notLinkedToLead('TAG-8841')).toBe('TAG-8841 is not linked to this lead.');
    expect(LEAD_ROUTE_MESSAGES.alreadyLinkedToLead('TAG-8841')).toBe('TAG-8841 is already linked to this lead.');
    expect(LEAD_ROUTE_MESSAGES.soldElsewhere('TAG-8841')).toBe('TAG-8841 was sold on another lead. Unlink it and link a new tag.');
    expect(LEAD_ROUTE_MESSAGES.severalPieces).toBe('This line has several pieces. Say which one to unlink.');
    expect(LEAD_ROUTE_MESSAGES.hasSale).toBe('A lead with a sale cannot be marked lost.');
    expect(LEAD_ROUTE_MESSAGES.notLinked).toBe('That line is not linked to stock.');
    expect(LEAD_ROUTE_MESSAGES.onlyLinkedCanUnlink).toBe('Only a line linked to stock can be unlinked.');
    expect(LEAD_ROUTE_MESSAGES.notReserved('TAG-8841')).toBe('Not reserved. Anyone can still sell TAG-8841.');
    expect(LEAD_ROUTE_MESSAGES.goneSold('TAG-8841')).toBe('TAG-8841 has been sold. Pick another piece or make it.');
    expect(LEAD_ROUTE_MESSAGES.goneScrapped('TAG-8841')).toBe('TAG-8841 has been scrapped. Pick another piece or make it.');
    expect(LEAD_ROUTE_MESSAGES.stopped('TAG-8841')).toBe('TAG-8841 is stopped and cannot be sold right now.');
  });
});
describe('assertCanRoute', () => {
  it('refuses a lead that needs a glance with the EP-29 sentence and a lost lead as closed', () => {
    expect(() => assertCanRoute('needs_glance')).toThrow(new DomainError('Check and keep this lead before converting it.'));
    expect(() => assertCanRoute('lost')).toThrow(new DomainError('This lead is closed.'));
  });
  it('lets opened, being worked and converted leads take a route', () => {
    for (const state of ['opened', 'being_worked', 'converted'] as const) expect(() => assertCanRoute(state)).not.toThrow();
  });
});
describe('settledLeadState (S2)', () => {
  it('AC1: the first routed line moves an opened lead to being_worked', () => {
    expect(settledLeadState('opened', 1, 2)).toBe('being_worked');
    expect(settledLeadState('opened', 0, 2)).toBe('opened');
  });
  it('AC2: every line routed converts the lead', () => {
    expect(settledLeadState('being_worked', 2, 2)).toBe('converted');
    expect(settledLeadState('opened', 1, 1)).toBe('converted');
  });
  it('AC3: a converted lead with a line unrouted goes back to being_worked, even with none routed', () => {
    expect(settledLeadState('converted', 1, 2)).toBe('being_worked');
    expect(settledLeadState('converted', 0, 2)).toBe('being_worked');
    expect(settledLeadState('being_worked', 0, 2)).toBe('being_worked');
  });
  it('AC4: a lead with no lines never converts, agreeing with isFullyRouted', () => {
    expect(settledLeadState('being_worked', 0, 0)).toBe('being_worked');
    expect(settledLeadState('opened', 0, 0)).toBe('opened');
    expect(isFullyRouted({ items: [] } as never)).toBe(false);
  });
  it('never changes a lost or needs_glance lead', () => {
    for (const state of ['lost', 'needs_glance'] as const) {
      expect(settledLeadState(state, 2, 2)).toBe(state);
      expect(settledLeadState(state, 0, 2)).toBe(state);
    }
  });
});
describe('settledStockLeadState', () => {
  it('converts only when every line has sold its quantity', () => {
    expect(settledStockLeadState('being_worked', 2, 2)).toBe('converted');
    expect(settledStockLeadState('opened', 1, 1)).toBe('converted');
    expect(settledStockLeadState('being_worked', 1, 2)).toBe('being_worked');
  });
  it('linking alone gives being_worked, and a converted lead with a line not sold goes back', () => {
    expect(settledStockLeadState('opened', 0, 2)).toBe('being_worked');
    expect(settledStockLeadState('converted', 1, 2)).toBe('being_worked');
  });
  it('a lead with no lines never converts', () => {
    expect(settledStockLeadState('being_worked', 0, 0)).toBe('being_worked');
  });
  it('never changes a lost or needs_glance lead', () => {
    for (const state of ['lost', 'needs_glance'] as const) expect(settledStockLeadState(state, 2, 2)).toBe(state);
  });
});
describe('isStockLead', () => {
  it('is true for stock lines and no make line', () => {
    expect(isStockLead(['stock', null])).toBe(true);
    expect(isStockLead(['stock', 'stock'])).toBe(true);
  });
  it('is false for a make lead, a mixed legacy lead and a lead with no route', () => {
    expect(isStockLead(['make', null])).toBe(false);
    expect(isStockLead(['stock', 'make'])).toBe(false);
    expect(isStockLead([null, null])).toBe(false);
    expect(isStockLead([])).toBe(false);
  });
});
describe('lineKindMatches (S3)', () => {
  it('matches by containment either way, in any case', () => {
    expect(lineKindMatches('Kundan Choker', 'Kundan Choker Set')).toBe(true);
    expect(lineKindMatches('Temple Haram', 'haram')).toBe(true);
    expect(lineKindMatches('KUNDAN CHOKER', 'kundan choker')).toBe(true);
  });
  it('matches when every word of three letters or more is in the kind', () => {
    expect(lineKindMatches('Antique Peacock Haram', 'Peacock Antique Haram Long')).toBe(true);
    expect(lineKindMatches('Antique Peacock Haram', 'Antique Haram')).toBe(false);
  });
  it('matches nothing for a piece with no kind or a line with no name', () => {
    expect(lineKindMatches('Kundan Choker', null)).toBe(false);
    expect(lineKindMatches('Kundan Choker', '   ')).toBe(false);
    expect(lineKindMatches('', 'Kundan Choker')).toBe(false);
  });
  it('does not match an unrelated kind', () => {
    expect(lineKindMatches('Temple Haram', 'Floral Polki Bangle')).toBe(false);
  });
});
describe('withinWeightWindow (S3 AC3)', () => {
  const approx = units('45.5');
  it('lists 36.4000 g and 54.6000 g and not 54.6001 g or 36.3999 g, as integers', () => {
    expect(approx).toBe(455000);
    expect(withinWeightWindow(approx, units('36.4000'))).toBe(true);
    expect(withinWeightWindow(approx, units('54.6000'))).toBe(true);
    expect(withinWeightWindow(approx, units('54.6001'))).toBe(false);
    expect(withinWeightWindow(approx, units('36.3999'))).toBe(false);
  });
  it('matches any weight when the line gives none', () => {
    expect(withinWeightWindow(null, 1)).toBe(true);
    expect(withinWeightWindow(null, units('500'))).toBe(true);
  });
});
describe('lineMatchCloseness', () => {
  it('is the nearer of the gross and pure gold distances, and 0 without a weight', () => {
    expect(lineMatchCloseness(800000, 850000, 790000)).toBe(10000);
    expect(lineMatchCloseness(800000, 805000, 700000)).toBe(5000);
    expect(lineMatchCloseness(null, 850000, 790000)).toBe(0);
  });
});
describe('pieceGone (S8)', () => {
  it('reads billed as sold and scrapped as scrapped, and nothing else as gone', () => {
    expect(pieceGone('billed')).toBe('sold');
    expect(pieceGone('scrapped')).toBe('scrapped');
    for (const status of ['in_stock', 'stopped', 'draft', 'with_owner'] as const) expect(pieceGone(status)).toBeNull();
  });
});
