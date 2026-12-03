import { PrototypeStoreProvider } from '@prototype';
import { describe, expect, it } from 'vitest';
import { createQueryClient } from '../../query/query-client';
import { fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { stockOutTodayQuery } from '../stock/stock-out-queries';
import { figuresQuery } from './today-queries';
import { OwnerDecisions } from './OwnerDecisions';
import { StaffToday } from './StaffToday';
const showcase = ok({ ok: true, pureGoldOnFloorG: '1847.2000', sellableCount: 42, heldBackCount: 14, piecesOutTodayCount: 0, goldOutTodayG: '0.0000' });
async function cache(answer: ReturnType<typeof ok> | null) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  fake.on('readShowcaseFigures', () => showcase);
  queries.subscribe(figuresQuery, () => {});
  if (answer) {
    fake.on('readStockOutToday', () => answer);
    queries.subscribe(stockOutTodayQuery, () => {});
  }
  await flush();
  return queries;
}
const today = (piecesOut: number, pureGoldG: string) => ok({ ok: true, piecesOut, pureGoldG });
const staff = (queries: Awaited<ReturnType<typeof cache>>) =>
  renderAs(
    'Rajesh Verma',
    'staff',
    <PrototypeStoreProvider>
      <StaffToday />
    </PrototypeStoreProvider>,
    { queries },
  );
const owner = (queries: Awaited<ReturnType<typeof cache>>) =>
  renderAs(
    'Sanjay Seth',
    'owner',
    <PrototypeStoreProvider>
      <OwnerDecisions />
    </PrototypeStoreProvider>,
    { queries },
  );
describe('gold out today on the homes (EP-26-S13 AC1, AC2)', () => {
  it('AC1: the staff home reads "Gold out today" 212.4000 g and "Pieces out today" 11 from the server', async () => {
    const html = staff(await cache(today(11, '212.4000')));
    expect(html).toContain('Gold out today');
    expect(html).toContain('212.4000');
    expect(html).toContain('Pure gold in the 11 pieces billed today.');
    expect(html).toMatch(/Pieces out today<\/[^>]+>\s*<[^>]+>11</);
    expect(html).toContain('Pieces out today carry 212.4000 g of pure gold.');
  });
  it('AC1: the owner home shows the same figures', async () => {
    const html = owner(await cache(today(11, '212.4000')));
    expect(html).toContain('11 pieces went out');
    expect(html).toMatch(/Pieces out today<\/h3>\s*<p[^>]*>11<\/p>\s*<p[^>]*>212\.4000 g pure gold/);
  });
  it('AC2: after a sale of 2 pieces and 54.1900 g the refetched figures read 13 and 266.5900 g', async () => {
    const fake = fakeApi();
    const clock = fakeTimers();
    const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
    fake.on('readShowcaseFigures', () => showcase);
    queries.subscribe(figuresQuery, () => {});
    fake.on('readStockOutToday', (_i, _o, n) => (n === 1 ? today(11, '212.4000') : today(13, '266.5900')));
    queries.subscribe(stockOutTodayQuery, () => {});
    await flush();
    await Promise.all(queries.refetchNow([{ op: 'readStockOutToday' }]));
    const html = staff(queries);
    expect(html).toContain('266.5900');
    expect(html).toContain('Pure gold in the 13 pieces billed today.');
    expect(html).not.toContain('212.4000');
  });
  it('until the read answers there is a dash, not a made-up figure; and no rupee symbol anywhere', async () => {
    const html = staff(await cache(null));
    expect(html).toContain('Pieces out today carry – g of pure gold.');
    expect(html).not.toMatch(/₹|INR/);
  });
});
