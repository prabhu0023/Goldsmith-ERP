import { LIVE_CATALOGUE, SETTING_DEFAULTS, type LiveEnvelope, type LiveTopic } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { createActionController } from '../../query/action-controller';
import { queriesForEvent } from '../../query/event-query-map';
import { createQueryClient, defineQuery, type QueryClient, type QueryDef } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { ed101, ed102, ed102Applied, historyPage } from '../../test-support/edit-items';
import { renderAs } from '../../test-support/render-as';
import { isPrototypeRoute, screenFor } from '../registry';
import { settingsQuery } from '../settings/settings-queries';
import { ApplyFor, EditApply, EditPanel, QueueList } from './EditApply';
import { EditPropose, ProposeForm } from './EditPropose';
import {
  applyEditAction,
  askLine,
  cardLine,
  EDIT_QUEUE_INPUT,
  editProposalQuery,
  historyLine,
  mgText,
  netLine,
  pieceEditHistoryQuery,
  proposeChange,
  proposeEditAction,
  queueNotice,
  refuseEditAction,
} from './edit-queries';
import { EditHistory, PieceDrawer } from './PieceDrawer';
import { pieceQuery, type PieceFacts } from './stock-queries';
const PIECE: PieceFacts = {
  tagNo: 'TAG-8841',
  name: 'Antique Kundan Choker',
  kind: 'Choker',
  subType: null,
  collection: 'Festive Bridal 2026',
  style: 'Kundan',
  purity: '22K',
  huid: '9X82K1',
  grossG: '48.6500',
  stoneG: '7.0600',
  stones: [],
  waxG: null,
  pureGoldG: '41.5900',
  stoneCount: 5,
  size: null,
  status: 'in_stock',
  version: 3,
  inStockAt: '2026-09-18T05:00:00.000Z',
  soldAt: null,
  stockOut: null,
  daysInStock: 13,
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
const OPEN_ED102 = { editId: 'ED-102', field: 'grossG' as const, proposedBy: { name: 'Rajesh Verma' }, status: 'proposed' as const };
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
/** The first page usePagedQuery reads for the owner's queue. */
const queueQuery = defineQuery({ op: 'listEditProposals', input: EDIT_QUEUE_INPUT });
const page = (items: unknown[]) => ok({ ok: true, items, nextCursor: null, pageSize: 50 });
const settings = (requireEditToken: boolean) => ok({ ok: true, settings: { ...SETTING_DEFAULTS, requireEditToken }, leadSlaCounting: 'clock' });
const event = (topic: LiveTopic, entityId: string, entityVersion: number): LiveEnvelope => ({
  seq: 1,
  name: LIVE_CATALOGUE[topic].name,
  entityType: LIVE_CATALOGUE[topic].entityType,
  entityId,
  entityVersion,
  emittedAt: '2026-10-01T18:40:00.000Z',
  audience: { channels: ['role:staff', 'role:owner'] },
});
async function deliver(queries: QueryClient, clock: ReturnType<typeof fakeTimers>, e: LiveEnvelope) {
  queries.invalidate(queriesForEvent(e, { userId: 'u-staff' }), { entity: { id: e.entityId, version: e.entityVersion } });
  await clock.advance(300);
  await flush();
}
const asSanjay = (node: Parameters<typeof renderAs>[2], queries?: QueryClient) => renderAs('Sanjay Seth', 'owner', node, { queries });
const asRajesh = (node: Parameters<typeof renderAs>[2], queries?: QueryClient) => renderAs('Rajesh Verma', 'staff', node, { queries });
describe('edit routes on the server (EP-25)', () => {
  it('edit-propose and edit-apply are wired screens, not prototype ones; a karigar opens neither', () => {
    expect(screenFor('edit-propose')).toBe(EditPropose);
    expect(screenFor('edit-apply')).toBe(EditApply);
    expect(isPrototypeRoute('edit-propose')).toBe(false);
    expect(isPrototypeRoute('edit-apply')).toBe(false);
    expect(canOpenRoute('karigar', 'edit-propose')).toBe(false);
    expect(canOpenRoute('karigar', 'edit-apply')).toBe(false);
  });
});
describe('propose (EP-25-S2)', () => {
  it('AC1: a typed gross weight shows "taking off 40 mg" and the pure gold line, from integer units', () => {
    const html = asRajesh(<ProposeForm piece={PIECE} open={null} initial={{ field: 'grossG', to: '48.6100', reason: 'Re-weighed on the calibrated balance.' }} />);
    expect(html).toContain('48.6500 g');
    expect(html).toContain('This is taking off 40 mg. Pure gold would go 41.5900 → 41.5500 g.');
    expect(html).toContain('Send to the owner');
    expect(proposeChange(PIECE, 'grossG', '48.6100')).toEqual({ change: 'taking off 40 mg', net: 'Pure gold would go 41.5900 → 41.5500 g.' });
    expect(proposeChange(PIECE, 'stoneG', '7.0605')).toEqual({ change: 'adding 0.5 mg', net: 'Pure gold would go 41.5900 → 41.5895 g.' });
    expect(proposeChange(PIECE, 'grossG', '48.6500')).toBeNull();
    expect(proposeChange(PIECE, 'grossG', '48.61001')).toBeNull();
    expect(proposeChange(PIECE, 'name', 'x')).toBeNull();
    expect(mgText(-400)).toBe('40 mg');
  });
  it('AC1: sending refetches the queue, the proposal, the piece history and the piece', () => {
    const refs = proposeEditAction.affects?.({ tagNo: 'TAG-8841', field: 'grossG', to: '48.6100', reason: 'x' }, undefined) ?? [];
    expect(refs).toEqual(
      expect.arrayContaining([
        { op: 'listEditProposals' },
        { op: 'readEditProposal' },
        { op: 'listPieceEditHistory', input: { tagNo: 'TAG-8841', pageSize: 50 } },
        { op: 'readPiece', input: { tagNo: 'TAG-8841' } },
      ]),
    );
  });
  it('AC5: the panel line shows before sending; with a proposal open the form is replaced by the waiting sentence', () => {
    const form = asRajesh(<ProposeForm piece={PIECE} open={null} />);
    expect(form).toContain('You cannot change the weight yourself');
    expect(form).toContain('This goes to the owner. The piece stays sellable while he decides.');
    const waiting = asRajesh(<ProposeForm piece={PIECE} open={OPEN_ED102} />);
    expect(waiting).toContain('An edit is already waiting for the owner on TAG-8841.');
    expect(waiting).toContain('Rajesh Verma has asked to change the gross weight on TAG-8841.');
    expect(waiting).not.toContain('Send to the owner');
  });
  it('AC4: a piece not in stock cannot be proposed on; a stopped one gets the stopped sentence', () => {
    expect(asRajesh(<ProposeForm piece={{ ...PIECE, status: 'billed' }} open={null} />)).toContain('TAG-8841 is not in stock, so it cannot be edited.');
    expect(asRajesh(<ProposeForm piece={{ ...PIECE, status: 'stopped' }} open={null} />)).toContain('This piece is stopped. Only the owner can start it again.');
  });
  it('AC5: the drawer disables "Edit tag" while a proposal waits and says so; the WhatsApp line is shown', async () => {
    const { queries } = await cacheWith(
      { readPiece: () => ok({ ok: true, piece: PIECE }), listPieceEditHistory: () => ok(historyPage([], OPEN_ED102)) },
      [pieceQuery('TAG-8841'), pieceEditHistoryQuery('TAG-8841')],
    );
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Edit tag<\/button>/);
    expect(html).toContain('An edit is already waiting for the owner');
    expect(html).toContain('Editing a tag needs the owner&#x27;s WhatsApp code.');
  });
});
describe('the owner reads the proposals (EP-25-S4)', () => {
  it('AC1: the RAJESH ASKS panel, the quoted reason and the pure gold line', () => {
    const html = asSanjay(<EditPanel edit={ed102()} />);
    expect(html).toContain('RAJESH ASKS · TAG-8841 weight · 48.6500 → 48.6100 g (−40 mg)');
    expect(html).toContain('“Re-weighed on the calibrated balance this morning, reads 40 mg lighter than the tag.”');
    expect(html).toContain('pure gold would go 41.5900 → 41.5500 g');
    expect(askLine(ed101())).toBe('DEEPAK ASKS · TAG-9012 stone count · 4 → 5');
    expect(netLine(ed101())).toBeNull();
  });
  it('AC2: the card line with the shop time and how long ago; "Send the code" and "Refuse"', async () => {
    const asked = ed102({ proposedAt: '2026-10-01T05:34:00.000Z' });
    expect(cardLine(asked, Date.parse('2026-10-01T05:36:00.000Z'))).toBe(
      'Rajesh wants to shave 40 mg off TAG-8841 · Antique Kundan Choker · asked 11:04, 2 minutes ago',
    );
    const { queries } = await cacheWith({ listEditProposals: () => page([ed101(), ed102()]) }, [queueQuery]);
    const html = asSanjay(<QueueList />, queries);
    expect(html).toContain('STAFF WANTS A CODE');
    expect(html).toContain('Rajesh wants to shave 40 mg off TAG-8841 · Antique Kundan Choker · asked 00:08, 2 minutes ago');
    expect(html).toContain('Send the code');
    expect(html).toContain('Refuse');
  });
  it('AC3: both open proposals oldest first and the notice line', async () => {
    expect(queueNotice([ed102(), ed101()])).toBe(
      '2 edits proposed on tags in stock · Rajesh wants 40 mg off TAG-8841 · Deepak wants the stone count changed on TAG-9012',
    );
    const { queries } = await cacheWith({ listEditProposals: () => page([ed101(), ed102()]) }, [queueQuery]);
    const html = asSanjay(<QueueList />, queries);
    expect(html.indexOf('TAG-9012 · Temple')).toBeLessThan(html.indexOf('TAG-8841 · Antique'));
  });
  it('AC5, EP-25-S12: a decided proposal leaves the list after the event refetch; the count drops by one', async () => {
    const { queries, clock, fake } = await cacheWith({ listEditProposals: (_i, n) => page(n === 1 ? [ed101(), ed102()] : [ed102()]) }, [queueQuery]);
    expect(asSanjay(<QueueList />, queries)).toContain('2 edits proposed');
    await deliver(queries, clock, event('edit.proposed', 'ED-101', 2));
    expect(fake.callsOf('listEditProposals')).toHaveLength(2);
    const html = asSanjay(<QueueList />, queries);
    expect(html).toContain('1 edit proposed on tags in stock · Rajesh wants 40 mg off TAG-8841');
    expect(html).not.toContain('TAG-9012');
    expect(refuseEditAction.affects?.({ editId: 'ED-101' }, undefined)).toEqual(expect.arrayContaining([{ op: 'listEditProposals' }]));
  });
  it('staff opening edit-apply without a proposal are told only the owner sees the queue', () => {
    expect(asRajesh(<EditApply />)).toContain('Only the owner sees the edits waiting for him.');
  });
});
describe('the owner agrees and gets a token (EP-25-S5)', () => {
  it('AC1: after agreeing, step 2 says the token went to his phone now; no digits are shown', () => {
    const sent = ed102({ status: 'token_sent', version: 2, token: { issuedAt: '2026-10-01T18:40:00.000Z', expiresAt: '2026-10-01T18:50:00.000Z', sent: true } });
    const html = asSanjay(<EditPanel edit={sent} />);
    expect(html).toContain('2 · Enter the token sent to your WhatsApp');
    expect(html).toContain('To Sanjay&#x27;s phone · now');
    expect(html).toContain('Send a new token');
    expect(html).toContain('aria-label="Six-digit token"');
    expect(html).not.toMatch(/Token <strong/);
  });
  it('AC1: a proposed edit offers "Yes, send me a token" and "Refuse"', () => {
    const html = asSanjay(<EditPanel edit={ed102()} />);
    expect(html).toContain('1 · Do you agree with the change?');
    expect(html).toContain('Yes, send me a token');
    expect(html).toContain('Refuse');
    expect(html).toContain('Agree first, and a token is sent to your phone.');
  });
  it('AC5: a send the provider refused shows "The code could not be sent. Try again."', () => {
    const failed = ed102({ status: 'token_sent', token: { issuedAt: '2026-10-01T18:40:00.000Z', expiresAt: '2026-10-01T18:50:00.000Z', sent: false } });
    const html = asSanjay(<EditPanel edit={failed} />);
    expect(html).toContain('The code could not be sent. Try again.');
    expect(html).not.toContain('To Sanjay&#x27;s phone');
  });
  it('AC4 (client): the proposer sees that the owner decides, with no agree or apply button', () => {
    const html = asRajesh(<EditPanel edit={ed102({ status: 'token_sent' })} />);
    expect(html).toContain('Waiting for the owner&#x27;s code.');
    expect(html).not.toMatch(/Yes, send me a token|Apply the change/);
  });
});
describe('the owner applies (EP-25-S7)', () => {
  it('AC1: "Apply the change" sends the token, refetches the proposal and the panel then reads Applied by Sanjay Seth', async () => {
    const tokenSent = ed102({ status: 'token_sent', version: 2, token: { issuedAt: '2026-10-01T18:40:00.000Z', expiresAt: '2026-10-01T18:50:00.000Z', sent: true } });
    const { queries, fake } = await cacheWith({ readEditProposal: (_i, n) => ok({ ok: true, edit: n === 1 ? tokenSent : ed102Applied() }) }, [editProposalQuery('ED-102')]);
    expect(asSanjay(<ApplyFor editId="ED-102" />, queries)).toContain('Pure gold becomes 41.5500 g.');
    fake.on('applyEdit', () => ok({ ok: true }));
    const controller = createActionController({ def: applyEditAction, api: fake.api, queries, newKey: () => 'k-1' });
    const answer = await controller.run({ editId: 'ED-102', version: 2, token: '480913' });
    expect(answer.ok).toBe(true);
    expect(fake.callsOf('applyEdit')[0].input).toEqual({ editId: 'ED-102', version: 2, token: '480913' });
    expect(fake.callsOf('readEditProposal')).toHaveLength(2);
    const html = asSanjay(<ApplyFor editId="ED-102" />, queries);
    expect(html).toContain('Applied by Sanjay Seth · 1 Oct 2026, 11:30 IST.');
    expect(html).not.toContain('Apply the change');
  });
  it('requireEditToken off: no token step; "2 · Apply it" works from proposed', async () => {
    const { queries } = await cacheWith({ readSettings: () => settings(false) }, [settingsQuery]);
    const html = asSanjay(<EditPanel edit={ed102()} />, queries);
    expect(html).toContain('2 · Apply it');
    expect(html).not.toMatch(/Enter the token|Yes, send me a token/);
    expect(html).toMatch(/<button[^>]*>Apply the change<\/button>/);
    expect(html).not.toMatch(/<button[^>]*disabled=""[^>]*>Apply the change<\/button>/);
  });
  it('requireEditToken on: "Apply the change" waits for the token', async () => {
    const { queries } = await cacheWith({ readSettings: () => settings(true) }, [settingsQuery]);
    const html = asSanjay(<EditPanel edit={ed102()} />, queries);
    expect(html).toContain('3 · Apply it');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Apply the change<\/button>/);
  });
});
describe('refused, void and history in the drawer (EP-25-S10, S12, S13)', () => {
  const drawer = (history: (n: number) => ReturnType<typeof ok>, piece: (n: number) => ReturnType<typeof ok> = () => ok({ ok: true, piece: PIECE })) =>
    cacheWith({ readPiece: (_i, n) => piece(n), listPieceEditHistory: (_i, n) => history(n) }, [pieceQuery('TAG-8841'), pieceEditHistoryQuery('TAG-8841')]);
  // The Edit history section is closed until pressed (as on the mockup); its rows are EditHistory.
  it('S10 AC1: the proposer\'s drawer shows "The owner refused this edit"', async () => {
    const refused = historyPage([ed102({ status: 'refused', decidedBy: { name: 'Sanjay Seth' }, decidedAt: '2026-10-01T06:00:00.000Z' })]);
    const { queries } = await drawer(() => ok(refused));
    expect(renderAs('Deepak Rao', 'staff', <PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, { queries })).toContain('Edit history · 1 entry');
    expect(renderAs('Deepak Rao', 'staff', <EditHistory page={refused} />)).toContain('The owner refused this edit');
  });
  it('S13 AC1: "Edit history · 2 entries", the applied line first and the refused one below it', async () => {
    const refused = ed102({ editId: 'ED-099', status: 'refused', decidedAt: '2026-09-30T06:00:00.000Z', decidedBy: { name: 'Sanjay Seth' } });
    const two = historyPage([ed102Applied(), refused]);
    const { queries } = await drawer(() => ok(two));
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toContain('Edit history · 2 entries');
    const html = asRajesh(<EditHistory page={two} />);
    const applied = html.indexOf('Gross 48.6500 → 48.6100 g · Rajesh Verma · Applied by Sanjay Seth');
    expect(applied).toBeGreaterThan(-1);
    expect(html.indexOf('The owner refused this edit')).toBeGreaterThan(applied);
  });
  it('S13 AC2: an open proposal is not history; the drawer shows "Waiting for the owner"', async () => {
    const { queries } = await drawer(() => ok(historyPage([], OPEN_ED102)));
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('Edit history · 0 entries');
    expect(html).toContain('Waiting for the owner · Rajesh Verma has asked to change the gross weight on TAG-8841.');
  });
  it('S13 AC3: a proposal voided by the sale reads "Void · piece sold"', () => {
    expect(historyLine(ed102({ status: 'void', voidReason: 'sold' }))).toBe('Gross 48.6500 → 48.6100 g · Rajesh Verma · Void · piece sold');
  });
  it('S13 AC5: the history holds no token digits', () => {
    const html = asRajesh(<EditHistory page={historyPage([ed102Applied(), ed102({ status: 'void', voidReason: 'sold' })])} />);
    expect(html).not.toMatch(/\b\d{6}\b|\b\d{3} \d{3}\b/);
  });
  it('S12 AC1, AC3: after "Edit applied" the drawer shows 48.6100 g, "Applied by Sanjay Seth" with the shop time, and "Edit tag" is enabled again', async () => {
    const { queries, clock, fake } = await drawer(
      (n) => ok(n === 1 ? historyPage([], OPEN_ED102) : historyPage([ed102Applied()])),
      (n) => ok({ ok: true, piece: n === 1 ? PIECE : { ...PIECE, version: 4, grossG: '48.6100', pureGoldG: '41.5500' } }),
    );
    expect(asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries)).toMatch(/disabled=""[^>]*>Edit tag/);
    await deliver(queries, clock, event('edit.applied', 'TAG-8841', 4));
    expect(fake.callsOf('readPiece')).toHaveLength(2);
    expect(fake.callsOf('listPieceEditHistory')).toHaveLength(2);
    const html = asRajesh(<PieceDrawer tagNo="TAG-8841" onClose={() => {}} />, queries);
    expect(html).toContain('48.6100 g on the scale');
    expect(html).toContain('41.5500 g');
    expect(html).toContain('Edit history · 1 entry');
    const rows = asRajesh(<EditHistory page={historyPage([ed102Applied()])} />);
    expect(rows).toContain('Applied by Sanjay Seth');
    expect(rows).toContain('ED-102 · 1 Oct 2026, 11:30 IST');
    expect(html).toMatch(/<button[^>]*>Edit tag<\/button>/);
    expect(html).not.toMatch(/disabled=""[^>]*>Edit tag/);
  });
  it('S12 AC2: "Edit applied" refetches the stock list and the totals too', () => {
    const ops = queriesForEvent(event('edit.applied', 'TAG-8841', 4), { userId: 'u-staff' }).map((r) => r.op);
    expect(ops).toEqual(expect.arrayContaining(['listPieces', 'readStockTotals', 'listPieceEditHistory']));
  });
});
