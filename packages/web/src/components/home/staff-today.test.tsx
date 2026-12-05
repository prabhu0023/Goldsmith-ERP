import type { OperationResult } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { landingRoute, resolveRoute } from '../../nav';
import { QueryProvider } from '../../query/QueryProvider';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { NavigationProvider } from '../../shell/navigation';
import { SessionProvider } from '../../shell/session-context';
import { renderToStaticMarkup } from 'react-dom/server';
import { renderAs, sessionFor } from '../../test-support/render-as';
import { stockOutTodayQuery } from '../stock/stock-out-queries';
import { StaffToday } from './StaffToday';
import {
  PARCEL_FOLLOW_LIMIT,
  START_TILES,
  cardsQuery,
  figuresQuery,
  parcelsToFollow,
  searchOutcome,
  searchStep,
  wishesDueQuery,
  type TodayCard,
} from './today-queries';
type Figures = OperationResult<'readShowcaseFigures'>;
type Wishes = OperationResult<'listWishesDueToday'>;
const card = (over: Partial<TodayCard> & Pick<TodayCard, 'key'>): TodayCard => ({
  kind: 'parcel_untagged',
  tone: 'wait',
  title: 'title',
  detail: 'detail',
  action: null,
  ...over,
});
const parcelCard = (code: string, kind: TodayCard['kind'] = 'parcel_untagged'): TodayCard =>
  card({ key: code, kind, action: { label: 'Tag pieces', route: 'parcel-tag', params: { parcelId: code } } });
const figures = (over: Partial<Figures> = {}): Figures => ({
  ok: true,
  pureGoldOnFloorG: '1847.2000',
  sellableCount: 42,
  heldBackCount: 14,
  piecesOutTodayCount: 11,
  goldOutTodayG: '212.4000',
  ...over,
});
const wishes = (items: Wishes['items']): Wishes => ({ ok: true, count: items.length, items });
const priya = { customerId: 'CU-001', name: 'Priya Malhotra', group: 'VIP Bridal', occasion: 'birthday' as const, line: 'VIP Bridal · last bought Polki kada' };
const arjun = { customerId: 'CU-002', name: 'Arjun & Kavya', group: 'High net worth', occasion: 'anniversary' as const, line: 'High net worth · 4 purchases' };
interface Answers {
  cards?: unknown;
  figures?: unknown;
  outToday?: unknown;
  wishes?: unknown;
}
const answer = (v: unknown) => (v === 'fail' ? networkFail() : ok(v));
/** A cache whose three reads of the screen were answered before it renders. */
async function seeded(a: Answers) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  if (a.cards !== undefined) {
    fake.on('readTodayCards', () => answer(a.cards));
    queries.subscribe(cardsQuery, () => {});
  }
  if (a.figures !== undefined) {
    fake.on('readShowcaseFigures', () => answer(a.figures));
    queries.subscribe(figuresQuery, () => {});
  }
  if (a.outToday !== undefined) {
    fake.on('readStockOutToday', () => answer(a.outToday));
    queries.subscribe(stockOutTodayQuery, () => {});
  }
  if (a.wishes !== undefined) {
    fake.on('listWishesDueToday', () => answer(a.wishes));
    queries.subscribe(wishesDueQuery, () => {});
  }
  await flush();
  return queries;
}
const allSeeded = (over: Answers = {}) => seeded({ cards: { ok: true, cards: [] }, figures: figures(), outToday: { ok: true, piecesOut: 11, pureGoldG: '212.4000' }, wishes: wishes([]), ...over });
/** Today as Rajesh at a server time (the fixture session's clock is 18:40 UTC on 1 October). */
function renderAt(serverTime: string, queries: Awaited<ReturnType<typeof seeded>>): string {
  const session = sessionFor('Rajesh Verma', 'staff', { serverTime });
  return renderToStaticMarkup(
    <QueryProvider client={queries}>
      <SessionProvider session={session} signOut={async () => null} nowFn={() => 0}>
        <NavigationProvider role={session.user.role} landingRoute="today" initialPath="/">
          <StaffToday />
        </NavigationProvider>
      </SessionProvider>
    </QueryProvider>,
  );
}
describe('landing and the heading (EP-31-S3)', () => {
  it('S3 AC1: staff lands on today, the owner on decisions, a karigar on k-jobs', () => {
    expect(landingRoute.staff).toBe('today');
    expect(landingRoute.owner).toBe('decisions');
    expect(landingRoute.karigar).toBe('k-jobs');
    expect(sessionFor('Rajesh Verma', 'staff').landingRoute).toBe('today');
  });
  it('S3 AC2: 08:35 on 1 November in Asia/Kolkata reads "Good morning, Rajesh" and "Sunday, 1 November 2026"', async () => {
    const html = renderAt('2026-11-01T03:05:00.000Z', await allSeeded());
    expect(html).toContain('Good morning, Rajesh');
    expect(html).toContain('Sunday, 1 November 2026');
  });
  it('S3 AC3: 23:30 UTC on 31 October is 1 November in Asia/Kolkata, still morning', async () => {
    const html = renderAt('2026-10-31T23:30:00.000Z', await allSeeded());
    expect(html).toContain('Sunday, 1 November 2026');
    expect(html).toContain('Good morning, Rajesh');
  });
  it('S3 AC2: afternoon and evening by the shop hour', async () => {
    expect(renderAt('2026-11-01T08:30:00.000Z', await allSeeded())).toContain('Good afternoon, Rajesh');
    expect(renderAt('2026-11-01T13:00:00.000Z', await allSeeded())).toContain('Good evening, Rajesh');
  });
  it('S3 AC4: loading says so in each area; a failed cards read offers Try again and is not the empty state', async () => {
    const loading = renderAs('Rajesh Verma', 'staff', <StaffToday />);
    expect(loading).toContain('Loading the cards that need you…');
    expect(loading).toContain('Loading the showcase figures…');
    expect(loading).not.toContain('Nothing is waiting on you.');
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded({ cards: 'fail' }) });
    expect(html).toContain('could not be loaded');
    expect(html).toContain('Try again');
    expect(html).not.toContain('Nothing is waiting on you.');
    // The other areas stay on screen.
    expect(html).toContain('Pure gold on the floor');
  });
  it('S3 AC5: a karigar typing today is sent to k-jobs', () => {
    expect(resolveRoute('karigar', 'today')).toEqual({ id: 'k-jobs', redirected: true });
  });
});
describe('cards (EP-31-S1, S12)', () => {
  it('shows the cards in the order the server sent them, with their actions', async () => {
    const cards = [
      card({ key: 'LD-2', kind: 'lead_sla', tone: 'stop', title: 'Late lead', action: { label: 'Work it', route: 'lead-convert', params: { leadId: 'LD-2' } } }),
      parcelCard('BATCH-2026-044', 'parcel_mismatch'),
      card({ key: 'PR-001', kind: 'job_problem', tone: 'stop', title: 'Job stopped', action: null }),
      card({ key: 'BATCH-2026-043', title: 'Zebra first alphabetically', action: null }),
    ];
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded({ cards: { ok: true, cards } }) });
    expect(html).toContain('Needs you now · 4');
    const order = ['Late lead', '>title<', 'Job stopped', 'Zebra first alphabetically'].map((t) => html.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain('>Work it<');
    // A card with no action (a job) renders no button of its own: two cards have actions.
    expect(html.match(/>Work it<|>Tag pieces</g)).toHaveLength(2);
    expect(html).not.toContain('Nothing is waiting on you.');
  });
  it('S12 AC1, AC4: no card reads "Needs you now · 0" and the sentence, at least 14 px, with the tiles and figures below', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded() });
    expect(html).toContain('Needs you now · 0');
    expect(html).toContain('Nothing is waiting on you. Parcels are tagged, leads are within time and nothing is stopped.');
    expect(html).toMatch(/<p class="text-\[15px\][^"]*">Nothing is waiting on you\./);
    expect(html).toContain('Start something');
    expect(html).toContain('The showcase right now');
  });
});
describe('start tiles (EP-31-S7)', () => {
  it('S7 AC1 to AC4: three tiles open stock-out, parcel-arrival and customer-new, with the three hints and no quote or price', async () => {
    expect(START_TILES.map((t) => [t.title, t.route])).toEqual([
      ['Sell a piece', 'stock-out'],
      ['Receive a parcel', 'parcel-arrival'],
      ['Add a customer', 'customer-new'],
    ]);
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded() });
    for (const hint of ['Scan tags, record the bill.', 'Weigh it before tagging.', 'Name, phone and wishes.']) expect(html).toContain(hint);
    expect(html).not.toMatch(/quote|₹/i);
  });
});
describe('showcase figures (EP-31-S8)', () => {
  it('S8 AC1 to AC3: grams grouped to 4 decimals and counts as the server sent them', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded() });
    expect(html).toContain('1,847.2000');
    expect(html).toContain('Pieces you can sell today');
    expect(html).toContain('>42<');
    expect(html).toContain('Held back from the floor');
    expect(html).toContain('>14<');
    expect(html).toContain('Pieces out today');
    expect(html).toContain('>11<');
    expect(html).toContain('Pure gold in the 11 pieces billed today.');
    expect(html).toContain('212.4000');
    expect(html).toContain('Pieces out today carry 212.4000 g of pure gold.');
    expect(html).not.toContain('₹');
  });
  it('a failed figures read does not blank the cards', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded({ figures: 'fail' }) });
    expect(html).toContain('Nothing is waiting on you.');
    expect(html).toContain('Try again');
  });
});
describe('birthdays and anniversaries (EP-31-S9)', () => {
  it('S9 AC1 to AC3: rows with the server line and a Message button under "Say happy birthday · 2"', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded({ wishes: wishes([priya, arjun]) }) });
    expect(html).toContain('Say happy birthday · 2');
    expect(html).toContain('Priya Malhotra · birthday today');
    expect(html).toContain('VIP Bridal · last bought Polki kada');
    expect(html).toContain('Arjun &amp; Kavya · anniversary today');
    expect(html).toContain('High net worth · 4 purchases');
    expect(html.match(/>Message</g)).toHaveLength(2);
    expect(html).not.toContain('+91');
  });
  it('S9 AC3: none due reads "No birthdays or anniversaries are left to wish today."', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded() });
    expect(html).toContain('Say happy birthday · 0');
    expect(html).toContain('No birthdays or anniversaries are left to wish today.');
  });
  it('a failed wishes read shows Try again, not the empty sentence', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded({ wishes: 'fail' }) });
    expect(html).not.toContain('No birthdays or anniversaries are left to wish today.');
    expect(html).toContain('Try again');
  });
});
describe('search (EP-31-S10)', () => {
  it('S10 AC5: an empty or blank box opens stock with no piece', () => {
    expect(searchStep('')).toEqual({ kind: 'browse' });
    expect(searchStep('   ')).toEqual({ kind: 'browse' });
    expect(searchOutcome(null)).toEqual({ kind: 'miss' });
  });
  it('S10 AC1, AC2: the trimmed text is asked of the server and a hit opens its tag on stock', () => {
    expect(searchStep('  tag-8841 ')).toEqual({ kind: 'ask', term: 'tag-8841' });
    expect(searchOutcome({ tagNo: 'TAG-8841' })).toEqual({ kind: 'open', pieceId: 'TAG-8841' });
  });
  it('S10 AC4: no hit shows the miss line only after a search, and the box and button are on the screen', async () => {
    const html = renderAs('Rajesh Verma', 'staff', <StaffToday />, { queries: await allSeeded() });
    expect(html).toContain('aria-label="Search tag, HUID or name"');
    expect(html).toContain('Find it');
    expect(html).not.toContain('Nothing in the book matches that.');
  });
});
describe('live follow (EP-31-S11)', () => {
  it('follows the channel of each parcel card, once each, and no lead, job or piece card', () => {
    const cards = [
      parcelCard('BATCH-2026-044', 'parcel_mismatch'),
      card({ key: 'LD-1', kind: 'lead_sla', action: { label: 'Work it', route: 'lead-convert', params: { leadId: 'LD-1' } } }),
      card({ key: 'PR-001', kind: 'job_problem', action: null }),
      card({ key: 'PR-002', kind: 'piece_problem', action: { label: 'Open piece', route: 'stock', params: { pieceId: 'TAG-1' } } }),
      parcelCard('BATCH-2026-043'),
      parcelCard('BATCH-2026-043', 'parcel_ready'),
    ];
    expect(parcelsToFollow(cards)).toEqual(['BATCH-2026-044', 'BATCH-2026-043']);
  });
  it('follows at most 50 parcels, the first 50 cards', () => {
    const cards = Array.from({ length: 60 }, (_, i) => parcelCard(`BATCH-${String(i).padStart(3, '0')}`));
    const followed = parcelsToFollow(cards);
    expect(PARCEL_FOLLOW_LIMIT).toBe(50);
    expect(followed).toHaveLength(50);
    expect(followed[0]).toBe('BATCH-000');
    expect(followed[49]).toBe('BATCH-049');
  });
});
