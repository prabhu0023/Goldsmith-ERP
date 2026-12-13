import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, type QueryClient, type QueryDef } from '../../query/query-client';
import { answerSettings, fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { poolBalanceQuery } from '../pool/pool-queries';
import { isPrototypeRoute, screenFor } from '../registry';
import { pieceEditHistoryQuery } from './edit-queries';
import { AskScrapForm, PieceDrawer, scrapWaitingLine } from './PieceDrawer';
import { PickForm } from './ScrapAged';
import { DecideFor, PendingList, ScrapDecision } from './ScrapDecision';
import {
  type AgedItem,
  agedLine,
  agedPiecesQuery,
  decidedLine,
  factsLine,
  ownerDeclineScrapAction,
  ownerScrapAction,
  pendingScrapQuery,
  poolAfterG,
  requestEach,
  requestScrapAction,
  type ScrapItem,
  scrapRequestQuery,
} from './scrap-queries';
import { pieceQuery, type PieceFacts } from './stock-queries';
const PIECE = {
  tagNo: 'TAG-7701',
  name: 'Temple Nakshi Haram',
  kind: 'Haram',
  subType: null,
  collection: null,
  style: null,
  purity: '22K',
  huid: null,
  grossG: '84.5000',
  stoneG: '6.1000',
  stones: [],
  waxG: null,
  pureGoldG: '78.4000',
  stoneCount: null,
  size: null,
  status: 'in_stock',
  version: 3,
  inStockAt: '2026-06-15T05:00:00.000Z',
  soldAt: null,
  stockOut: null,
  daysInStock: 108,
  madeBy: null,
  parcelId: null,
  designId: null,
  reorderCount: null,
  soldBy: null,
  scrapRequest: null,
  photoFileIds: [],
  edits: [],
  history: [],
  note: null,
} as PieceFacts;
const PARKED = { ...PIECE, status: 'with_owner', scrapRequest: { id: 'SR-101', requestedBy: 'Rajesh Verma', requestedAt: '2026-10-01T15:40:00.000Z' } } as PieceFacts;
const REQUEST = (over: Partial<ScrapItem> = {}): ScrapItem => ({
  requestId: 'SR-101',
  status: 'pending',
  tagNo: 'TAG-7701',
  pieceName: 'Temple Nakshi Haram',
  purity: '22K',
  daysInStock: 108,
  grossG: '84.5000',
  stoneG: '6.1000',
  pureGoldG: '78.4000',
  requestedBy: { id: 'u-staff', name: 'Rajesh Verma' },
  requestedAt: '2026-10-01T15:40:00.000Z',
  reason: '108 days unsold. Melt and remake in a lighter style.',
  decidedBy: null,
  decidedAt: null,
  poolEntryCode: null,
  ...over,
});
const AGED = (tagNo: string, name: string, daysInStock: number, pureGoldG: string): AgedItem => ({ tagNo, name, purity: '22K', daysInStock, pureGoldG });
const pool = { ok: true, balanceUnits: 8125800, balanceG: '812.5800', version: 4 };
const page = (items: unknown[]) => ok({ ok: true, items, nextCursor: null, pageSize: 50 });
type Answers = Record<string, (input: unknown, callNo: number) => ReturnType<typeof ok>>;
/** A cache whose reads have answered before the screen renders; every def given is observed. */
async function cacheWith(answers: Answers, defs: QueryDef[]) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [op, fn] of Object.entries(answers)) fake.on(op, (input, _opts, callNo) => fn(input, callNo));
  for (const def of defs) queries.subscribe(def, () => {});
  await flush();
  return { queries, fake, clock };
}
const asSanjay = (node: Parameters<typeof renderAs>[2], queries?: QueryClient) => renderAs('Sanjay Seth', 'owner', node, { queries });
const asRajesh = (node: Parameters<typeof renderAs>[2], queries?: QueryClient) => renderAs('Rajesh Verma', 'staff', node, { queries });
const asKarigar = (node: Parameters<typeof renderAs>[2], queries?: QueryClient) => renderAs('Ravi Kumar', 'karigar', node, { queries });
/** The text of rendered markup: tags dropped, entities read, spaces joined. */
const text = (html: string): string =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .replace(/ ([).,])/g, '$1');
const drawer = (piece: PieceFacts) =>
  cacheWith({ readPiece: () => ok({ ok: true, piece }), listPieceEditHistory: () => ok({ ok: true, items: [], open: null, nextCursor: null, pageSize: 50 }) }, [
    pieceQuery(piece.tagNo),
    pieceEditHistoryQuery(piece.tagNo),
  ]);
describe('scrap routes on the server (EP-27)', () => {
  it('scrap-decision is a wired screen, not a prototype one; staff open it, a karigar does not', () => {
    expect(screenFor('scrap-decision')).toBe(ScrapDecision);
    expect(isPrototypeRoute('scrap-decision')).toBe(false);
    expect(canOpenRoute('staff', 'scrap-decision')).toBe(true);
    expect(canOpenRoute('karigar', 'scrap-decision')).toBe(false);
  });
});
describe('ask to scrap (EP-27-S2, S3 AC5)', () => {
  const form = (refusal: { code: 'rule_refused'; message: string } | null = null, reason = '') =>
    asRajesh(<AskScrapForm piece={PIECE} reason={reason} onReason={() => {}} refusal={refusal} onSend={() => {}} onCancel={() => {}} />);
  it('AC1: the dialog says the piece comes off the floor and shows 78.4000 g, the reason field and "Send to the owner"', () => {
    const html = form();
    const words = text(html);
    expect(html).toContain('aria-label="Ask to scrap this piece"');
    expect(words).toContain('Temple Nakshi Haram TAG-7701 comes off the floor while the owner decides.');
    expect(words).toContain('78.4000 g');
    expect(words).toContain('Why scrap it');
    expect(words).toContain('Send to the owner');
  });
  it('AC3: the server\'s "Say why it should be scrapped." is shown and the typed text is kept', async () => {
    const html = form({ code: 'rule_refused', message: 'Say why it should be scrapped.' }, 'ok');
    expect(html).toContain('Say why it should be scrapped.');
    expect(html).toContain('>ok</textarea>');
    const fake = fakeApi();
    fake.on('requestScrap', () => fail('rule_refused', 'Say why it should be scrapped.'));
    const controller = createActionController({ def: requestScrapAction, api: fake.api, newKey: () => 'k-1' });
    const answer = await controller.run({ tagNo: 'TAG-7701', reason: 'ok' });
    expect(answer).toMatchObject({ ok: false, message: 'Say why it should be scrapped.' });
    expect(controller.getSnapshot().refusal?.message).toBe('Say why it should be scrapped.');
    expect(fake.callsOf('requestScrap')[0].input).toEqual({ tagNo: 'TAG-7701', reason: 'ok' });
  });
  it('AC2: sending refetches the piece by its tag, the stock reads, the owner\'s list and the badges', () => {
    const refs = requestScrapAction.affects?.({ tagNo: 'TAG-7701', reason: 'x' }, undefined) ?? [];
    expect(refs).toEqual(
      expect.arrayContaining([
        { op: 'readPiece', input: { tagNo: 'TAG-7701' } },
        { op: 'listPieces' },
        { op: 'readStockTotals' },
        { op: 'listPendingScrapRequests' },
        { op: 'readRailBadges' },
      ]),
    );
  });
  it('AC2: a piece parked with the owner shows who asked and that it cannot be sold; the owner can decide, staff cannot', async () => {
    const { queries } = await drawer(PARKED);
    const staff = text(asRajesh(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries));
    expect(staff).toContain('Rajesh Verma asked to scrap this piece. Waiting for the owner. It cannot be sold meanwhile.');
    expect(staff).not.toContain('Decide on the scrap request');
    expect(staff).not.toContain('Add to a sale');
    expect(staff).not.toContain('Ask to scrap');
    const owner = text(asSanjay(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries));
    expect(owner).toContain('Decide on the scrap request');
    expect(scrapWaitingLine('Rajesh Verma')).toBe('Rajesh Verma asked to scrap this piece. Waiting for the owner. It cannot be sold meanwhile.');
  });
  it('S3 AC5: "Ask to scrap" is offered for an in-stock piece to staff and the owner, not to a karigar', async () => {
    const { queries } = await drawer(PIECE);
    expect(text(asRajesh(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries))).toContain('Ask to scrap');
    expect(text(asSanjay(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries))).toContain('Ask to scrap');
    expect(text(asKarigar(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries))).not.toContain('Ask to scrap');
  });
  it('S3 AC5: "Ask to scrap" is not offered unless the piece is in stock', async () => {
    for (const status of ['billed', 'stopped', 'scrapped', 'with_owner', 'draft'] as const) {
      const { queries } = await drawer({ ...PIECE, status } as PieceFacts);
      expect(text(asRajesh(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries)), status).not.toContain('Ask to scrap');
    }
  });
  it('S6 AC5: a scrapped piece keeps "<tag> is scrapped. Its weights are locked."', async () => {
    const { queries } = await drawer({ ...PIECE, status: 'scrapped' } as PieceFacts);
    expect(text(asSanjay(<PieceDrawer tagNo="TAG-7701" onClose={() => {}} />, queries))).toContain('TAG-7701 is scrapped. Its weights are locked.');
  });
});
describe('the decision screen (EP-27-S5, S6, S7)', () => {
  /** The request and the pool answered, with the shop's metal pool on unless told. */
  const detail = async (request: ScrapItem = REQUEST(), metalPoolEnabled = true) => {
    const cached = await cacheWith({ readScrapRequest: () => ok({ ok: true, request }), readPoolBalance: () => ok(pool) }, [scrapRequestQuery('SR-101'), poolBalanceQuery]);
    await answerSettings(cached.fake, cached.queries, { metalPoolEnabled });
    return cached;
  };
  it('AC2: the facts, who asked and why, and the pool 812.5800 g now and 890.9800 g after', async () => {
    const { queries } = await detail();
    const words = text(asSanjay(<DecideFor requestId="SR-101" />, queries));
    expect(words).toContain('TAG-7701 · 22K · 108 days in stock');
    expect(words).toContain('On the scale 84.5000 g');
    expect(words).toContain('Stones, pearls, lac 6.1000 g');
    expect(words).toContain('Pure gold in this piece 78.4000 g');
    expect(words).toContain('Rajesh Verma asked 3 hours ago.');
    expect(words).toContain('Why Rajesh asked');
    expect(words).toContain('asked by Rajesh Verma');
    expect(words).toContain('108 days unsold. Melt and remake in a lighter style.');
    expect(words).toContain('If you mark it scrap');
    expect(words).toContain('which then holds 890.9800 g (now 812.5800 g)');
    expect(words).toContain('If you decline');
  });
  it('with the metal pool switched off: no pool figures, the piece just closes, and the owner still decides', async () => {
    const { queries } = await detail(REQUEST(), false);
    const html = asSanjay(<DecideFor requestId="SR-101" />, queries);
    const words = text(html);
    expect(words).toContain('Pure gold in this piece 78.4000 g');
    expect(words).toContain('The piece closes for good and leaves the showroom stock.');
    expect(words).not.toContain('metal pool');
    expect(html).toMatch(/<button[^>]*>Mark it scrapped<\/button>/);
  });
  it('the pool after figure is added on integer units', () => {
    expect(poolAfterG(8125800, '78.4000')).toBe('890.9800');
    expect(poolAfterG(8125800, '0.0001')).toBe('812.5801');
    expect(poolAfterG(8125800, 'x')).toBeNull();
    expect(factsLine({ tagNo: 'TAG-1', purity: null, daysInStock: null })).toBe('TAG-1');
  });
  it('S6, S7: the owner sees "Mark it scrapped" and "Decline, keep it in stock"', async () => {
    const { queries } = await detail();
    const html = asSanjay(<DecideFor requestId="SR-101" />, queries);
    expect(html).toMatch(/<button[^>]*>Mark it scrapped<\/button>/);
    expect(html).toMatch(/<button[^>]*>Decline, keep it in stock<\/button>/);
    expect(html).not.toContain('Only the owner can mark a piece as scrap.');
  });
  it('AC4: the requester reads the request, is told only the owner decides and has no decision buttons', async () => {
    const { queries } = await detail();
    const html = asRajesh(<DecideFor requestId="SR-101" />, queries);
    expect(text(html)).toContain('Only the owner can mark a piece as scrap.');
    expect(html).not.toMatch(/Mark it scrapped|Decline, keep it in stock/);
  });
  it('a decided request says so and offers no buttons, to the owner too', async () => {
    for (const [status, words] of [
      ['scrapped', 'This request is already decided: marked as scrap.'],
      ['declined', 'This request is already decided: declined.'],
    ] as const) {
      const { queries } = await detail(REQUEST({ status, decidedBy: { id: 'u-owner', name: 'Sanjay Seth' }, decidedAt: '2026-10-01T16:00:00.000Z' }));
      const html = asSanjay(<DecideFor requestId="SR-101" />, queries);
      expect(text(html)).toContain(words);
      expect(html).not.toMatch(/Mark it scrapped|Decline, keep it in stock/);
    }
    expect(decidedLine('declined')).toBe('This request is already decided: declined.');
  });
  it('a server refusal of a decision is shown, and a decision refetches the request, the pool and the stock reads', async () => {
    const { queries, fake } = await detail();
    fake.on('ownerScrap', () => fail('rule_refused', 'This request is already decided.'));
    const refused = createActionController({ def: ownerScrapAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect(await refused.run({ requestId: 'SR-101' })).toMatchObject({ ok: false, message: 'This request is already decided.' });
    expect(refused.getSnapshot().refusal?.message).toBe('This request is already decided.');
    for (const def of [ownerScrapAction, ownerDeclineScrapAction]) {
      const refs = def.affects?.({ requestId: 'SR-101' }, undefined) ?? [];
      expect(refs).toEqual(
        expect.arrayContaining([
          { op: 'readScrapRequest' },
          { op: 'readPoolBalance' },
          { op: 'listPoolEntries' },
          { op: 'readCustodySummary' },
          { op: 'readPiece' },
          { op: 'listPieces' },
          { op: 'readStockTotals' },
          { op: 'listPendingScrapRequests' },
          { op: 'readRailBadges' },
        ]),
      );
    }
  });
  it('after the owner scraps it, the refetched request reads as decided and the pool shows the new balance', async () => {
    const { queries, fake } = await cacheWith(
      {
        readScrapRequest: (_i, n) => ok({ ok: true, request: n === 1 ? REQUEST() : REQUEST({ status: 'scrapped', decidedBy: { id: 'u-owner', name: 'Sanjay Seth' }, decidedAt: '2026-10-01T16:00:00.000Z' }) }),
        readPoolBalance: (_i, n) => ok(n === 1 ? pool : { ok: true, balanceUnits: 8909800, balanceG: '890.9800', version: 5 }),
      },
      [scrapRequestQuery('SR-101'), poolBalanceQuery],
    );
    fake.on('ownerScrap', () => ok({ ok: true }));
    const controller = createActionController({ def: ownerScrapAction, api: fake.api, queries, newKey: () => 'k-1' });
    expect((await controller.run({ requestId: 'SR-101' })).ok).toBe(true);
    expect(fake.callsOf('ownerScrap')[0].input).toEqual({ requestId: 'SR-101' });
    const words = text(asSanjay(<DecideFor requestId="SR-101" />, queries));
    expect(words).toContain('This request is already decided: marked as scrap.');
    expect(words).not.toContain('If you mark it scrap');
  });
});
describe('the pending list (EP-27-S5 AC3)', () => {
  it('lists the requests oldest first with tag, name, "asked by" and "Open"', async () => {
    const second = REQUEST({ requestId: 'SR-102', tagNo: 'TAG-8841', pieceName: 'Antique Kundan Choker', requestedBy: { id: 'u-deepak', name: 'Deepak Rao' } });
    const { queries } = await cacheWith({ listPendingScrapRequests: () => page([REQUEST(), second]) }, [pendingScrapQuery]);
    const html = asSanjay(<PendingList />, queries);
    const words = text(html);
    expect(words).toContain('TAG-7701 · Temple Nakshi Haram asked by Rajesh Verma');
    expect(words).toContain('TAG-8841 · Antique Kundan Choker asked by Deepak Rao');
    expect(html.indexOf('TAG-7701')).toBeLessThan(html.indexOf('TAG-8841'));
    expect(html.match(/>Open</g)).toHaveLength(2);
  });
  it('an empty list says nothing is waiting', async () => {
    const { queries } = await cacheWith({ listPendingScrapRequests: () => page([]) }, [pendingScrapQuery]);
    expect(asSanjay(<PendingList />, queries)).toContain('Nothing is waiting. No scrap request is open.');
  });
  it('staff are told only the owner sees the list', () => {
    expect(text(asRajesh(<PendingList />))).toContain('Only the owner sees the scrap requests waiting for him.');
  });
});
describe('the pick list (EP-27-S9)', () => {
  const list = [AGED('TAG-7701', 'Temple Nakshi Haram', 108, '78.4000'), AGED('TAG-7914', 'Rani Haar', 95, '40.2500')];
  const form = (over: Partial<Parameters<typeof PickForm>[0]> = {}) =>
    asSanjay(<PickForm list={list} picked={[]} reason="" failures={[]} firstCreated={null} onToggle={() => {}} onReason={() => {}} onSend={() => {}} {...over} />);
  it('AC1: shows tag, name, days in stock and pure gold, oldest first, with a checkbox and one reason field', async () => {
    const html = form();
    const words = text(html);
    expect(words).toContain('TAG-7701 · Temple Nakshi Haram · 108 days in stock · 78.4000 g pure gold');
    expect(words).toContain('TAG-7914 · Rani Haar · 95 days in stock · 40.2500 g pure gold');
    expect(html.indexOf('TAG-7701')).toBeLessThan(html.indexOf('TAG-7914'));
    expect(html.match(/type="checkbox"/g)).toHaveLength(2);
    expect(html.match(/<textarea/g)).toHaveLength(1);
    expect(words).toContain('Why scrap them');
    expect(words).not.toContain('Melt and remake</');
    expect(agedLine(list[0])).toBe('TAG-7701 · Temple Nakshi Haram · 108 days in stock · 78.4000 g pure gold');
    const { queries } = await cacheWith({ listAgedPieces: () => page(list) }, [agedPiecesQuery]);
    expect(queries.getSnapshot(agedPiecesQuery).data).toMatchObject({ items: list });
  });
  it('a picked piece is checked and the button is disabled until one is picked', () => {
    expect(form()).toMatch(/<button[^>]*disabled=""[^>]*>Ask to scrap these pieces<\/button>/);
    const html = form({ picked: ['TAG-7701'] });
    expect(html).toMatch(/checked=""/);
    expect(html).toMatch(/<button[^>]*>Ask to scrap this piece<\/button>/);
  });
  it('AC2: one request per picked piece in the order given; all created gives the first request to open', async () => {
    const seen: unknown[] = [];
    let n = 100;
    const result = await requestEach(['TAG-7701', 'TAG-7914'], '108 days unsold', async (input) => {
      seen.push(input);
      n += 1;
      return { ok: true, data: { id: `SR-${n + 1}` } };
    });
    expect(seen).toEqual([
      { tagNo: 'TAG-7701', reason: '108 days unsold' },
      { tagNo: 'TAG-7914', reason: '108 days unsold' },
    ]);
    expect(result).toEqual({ firstCreated: 'SR-102', failures: [] });
  });
  it('AC3: a piece sold first is listed with the server\'s sentence and the other request stays created', async () => {
    const fake = fakeApi();
    fake.on('requestScrap', (input) => ((input as { tagNo: string }).tagNo === 'TAG-7701' ? fail('rule_refused', 'TAG-7701 is not in stock.') : ok({ ok: true, id: 'SR-102' })));
    const controller = createActionController({ def: requestScrapAction, api: fake.api, newKey: () => 'k-1' });
    const result = await requestEach(['TAG-7701', 'TAG-7914'], 'unsold', controller.run);
    expect(result.firstCreated).toBe('SR-102');
    expect(result.failures).toEqual([{ tagNo: 'TAG-7701', message: 'TAG-7701 is not in stock.' }]);
    expect(fake.callsOf('requestScrap').map((c) => (c.input as { tagNo: string }).tagNo)).toEqual(['TAG-7701', 'TAG-7914']);
    const html = form({ failures: result.failures, firstCreated: result.firstCreated, picked: ['TAG-7701'] });
    expect(text(html)).toContain('These pieces were not sent. The other requests are created.');
    expect(text(html)).toContain('TAG-7701: TAG-7701 is not in stock.');
    expect(text(html)).toContain('Open the first request');
  });
  it('the empty list says nothing is sitting too long', () => {
    expect(form({ list: [] })).toContain('Nothing is sitting too long.');
  });
});
