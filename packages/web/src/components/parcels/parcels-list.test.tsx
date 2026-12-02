import { describe, expect, it } from 'vitest';
import { canOpenRoute } from '../../nav';
import { createQueryClient, defineQuery } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import type { ParcelRow } from './parcel-queries';
import { ParcelsList, progressText, rowTarget } from './ParcelsList';
const row = (id: string, over: Partial<ParcelRow> = {}): ParcelRow => ({
  id,
  karigar: { id: 'KG-03', name: 'Mahesh Soni' },
  jobId: 'MO-2026-118',
  poRef: null,
  arrivedAt: '2026-10-01T09:00:00.000Z',
  stage: 2,
  status: 'open',
  tagged: 0,
  expected: 0,
  oldestDraftAt: null,
  version: 1,
  ...over,
});
/** The session's server time in render-as is 2026-10-01T18:40:00Z. */
const THREE_DAYS_AGO = '2026-09-28T18:00:00.000Z';
const ONE_DAY_AGO = '2026-09-30T18:00:00.000Z';
async function cacheWith(answer: ReturnType<typeof ok>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('listParcels', () => answer);
  queries.subscribe(defineQuery({ op: 'listParcels', input: {} }), () => {});
  await flush();
  return { queries, fake };
}
const page = (items: ParcelRow[]) => ok({ ok: true, items, nextCursor: null, pageSize: 50 });
/** The markup of the card holding `code`. */
const cardOf = (html: string, code: string): string => {
  const at = html.indexOf(code);
  const end = html.indexOf('</li>', at);
  return at < 0 ? '' : html.slice(html.lastIndexOf('<li', at), end);
};
describe('parcels in (EP-21-S10)', () => {
  it('S10 AC1: not weighed, part tagged and fully tagged parcels show their progress and next action', async () => {
    const { queries } = await cacheWith(
      page([
        row('BATCH-2026-045', { stage: 1 }),
        row('BATCH-2026-044', { stage: 2, tagged: 7, expected: 12 }),
        row('BATCH-2026-043', { stage: 3, tagged: 9, expected: 9 }),
      ]),
    );
    const html = renderAs('Rajesh Verma', 'staff', <ParcelsList />, { queries });
    expect(cardOf(html, 'BATCH-2026-045')).toContain('Not weighed yet');
    expect(cardOf(html, 'BATCH-2026-045')).toContain('>Weigh it<');
    expect(cardOf(html, 'BATCH-2026-044')).toContain('7 of 12 tagged');
    expect(cardOf(html, 'BATCH-2026-044')).toContain('>Keep tagging<');
    expect(cardOf(html, 'BATCH-2026-043')).toContain('>Match and release<');
    expect(cardOf(html, 'BATCH-2026-044')).toContain('Mahesh Soni · job MO-2026-118');
    expect(progressText({ stage: 3, tagged: 9, expected: 9 })).toBe('All 9 tagged');
    expect(rowTarget({ stage: 1, status: 'open' })).toBe('parcel-arrival');
    expect(rowTarget({ stage: 2, status: 'open' })).toBe('parcel-tag');
    expect(rowTarget({ stage: 3, status: 'open' })).toBe('parcel-match');
  });
  it('S10 AC2: a draft 3 days old shows "Draft for 3 days"; a younger one shows no age', async () => {
    const { queries } = await cacheWith(
      page([
        row('BATCH-2026-044', { tagged: 7, expected: 12, oldestDraftAt: THREE_DAYS_AGO }),
        row('BATCH-2026-043', { tagged: 2, expected: 9, oldestDraftAt: ONE_DAY_AGO }),
      ]),
    );
    const html = renderAs('Rajesh Verma', 'staff', <ParcelsList />, { queries });
    expect(cardOf(html, 'BATCH-2026-044')).toContain('Draft for 3 days');
    expect(cardOf(html, 'BATCH-2026-043')).not.toContain('Draft for');
  });
  it('S10 AC4: a stopped parcel shows the stopped colour with the word Stopped and opens with "Open"', async () => {
    const { queries } = await cacheWith(page([row('BATCH-2026-042', { status: 'stopped', stage: 3, tagged: 6, expected: 6 })]));
    const html = renderAs('Rajesh Verma', 'staff', <ParcelsList />, { queries });
    const card = cardOf(html, 'BATCH-2026-042');
    expect(card).toContain('border-l-stop');
    expect(card).toContain('Stopped');
    expect(card).toContain('>Open<');
    expect(rowTarget({ stage: 2, status: 'stopped' })).toBe('parcel-match');
  });
  it('an empty list says so; a failed read shows the error with Try again', async () => {
    const empty = await cacheWith(page([]));
    expect(renderAs('Rajesh Verma', 'staff', <ParcelsList />, { queries: empty.queries })).toContain('No parcel is waiting.');
    const failed = await cacheWith(networkFail());
    const html = renderAs('Rajesh Verma', 'staff', <ParcelsList />, { queries: failed.queries });
    expect(html).toContain('The parcels could not be loaded.');
    expect(html).toContain('Try again');
  });
  it('a karigar cannot open the parcels; staff and the owner can', () => {
    expect(canOpenRoute('karigar', 'parcels')).toBe(false);
    expect(canOpenRoute('staff', 'parcels')).toBe(true);
    expect(canOpenRoute('owner', 'parcels')).toBe(true);
  });
});
