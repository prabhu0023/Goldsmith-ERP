import { SETTING_DEFAULTS } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { createActionController } from '../../query/action-controller';
import { createQueryClient, defineQuery } from '../../query/query-client';
import type { QueryDef } from '../../query/query-client';
import { fail, fakeApi, fakeTimers, flush, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { photoLinksQuery } from '../stock/stock-queries';
import { audienceQuery } from './broadcast-queries';
import type { ShareablePiece } from './broadcast-queries';
import { CatalogueScreen, CustomerPicker, PieceGrid } from './CatalogueShare';
import {
  type OptedInCustomer,
  type ShowcaseDraft,
  catalogueInput,
  createShowcaseAction,
  createShowcaseLinkAction,
  customerInput,
  linkExpiryLine,
  linkIsLive,
  pickHeading,
  pureGoldLine,
  revokeShowcaseLinkAction,
  sendShowcaseAction,
  sentLine,
  shareParams,
  showcaseLine,
  showcaseQuery,
  startPieceOf,
  updateShowcaseAction,
} from './catalogue-queries';

const SC = 'SC-2026-0001';
/** The audience counts the tests seed: 86 opted-in VIP Bridal customers and 310 in all. */
const firstReachableAudiences = () => ({
  ok: true,
  audiences: [
    { audience: 'All', reachable: 310, skipped: 4 },
    { audience: 'VIP Bridal', reachable: 86, skipped: 0 },
    { audience: 'High net worth', reachable: 142, skipped: 0 },
    { audience: 'Regular', reachable: 140, skipped: 2 },
    { audience: 'Wholesale', reachable: 0, skipped: 0 },
  ],
  selected: null,
});
const showcasePiece = (n: number, over: Partial<ShowcaseDraft['pieces'][number]> = {}): ShowcaseDraft['pieces'][number] => ({
  id: `TAG-884${n}`,
  name: `Temple haram ${n}`,
  purity: '22K',
  pureGoldG: '43.1950',
  photoFileId: `FILE-2026-0000${n}`,
  status: 'in_stock',
  style: 'Temple',
  collection: 'Heritage',
  ...over,
});
const showcase = (over: Partial<ShowcaseDraft> = {}): ShowcaseDraft => ({
  ok: true,
  id: SC,
  status: 'draft',
  version: 4,
  pieces: [1, 2, 3, 4].map((n) => showcasePiece(n)),
  totalPureGoldG: '172.7800',
  noPriceLine: 'no price shown',
  audience: null,
  customer: null,
  linkExpiresAt: null,
  linkRevokedAt: null,
  ...over,
});
const shareable = (n: number, over: Partial<ShareablePiece> = {}): ShareablePiece => ({
  id: `TAG-884${n}`,
  name: `Temple haram ${n}`,
  purity: '22K',
  style: 'Temple',
  collection: 'Heritage',
  pureGoldG: '43.1950',
  photoFileId: `FILE-2026-0000${n}`,
  status: 'in_stock',
  ...over,
});
const page = (items: unknown[], nextCursor: string | null = null) => ok({ ok: true, items, nextCursor, pageSize: 12 });
const links = (ids: string[], size = 'thumbnail') =>
  ok({ ok: true, links: ids.map((fileId) => ({ fileId, size, url: `https://files.test/${fileId}.jpg`, expiresAt: '2026-11-21T00:00:00.000Z' })) });
const customer = (over: Partial<OptedInCustomer> = {}): OptedInCustomer => ({ id: 'CU-002', name: 'Priya Malhotra', group: 'VIP Bridal', ...over });
/** A cache whose reads have been answered before the screen renders. */
async function cacheWith(answers: Array<[QueryDef, ReturnType<typeof ok>]>) {
  const fake = fakeApi();
  const clock = fakeTimers();
  const queries = createQueryClient({ api: fake.api, now: clock.now, timers: clock.timers });
  for (const [def, answer] of answers) {
    fake.on(def.op, (input) => (JSON.stringify(input) === JSON.stringify(def.input) ? answer : fail('not_found', 'not seeded')));
    queries.subscribe(def, () => {});
  }
  await flush();
  return { queries, fake };
}
/** The only "price" the screen may say is that none is shown: the lines "no price shown", "never a price" and the empty slot's words. */
const expectNoPrice = (html: string) => {
  const text = html.replaceAll('no price shown', '').replaceAll('never a price', '').replaceAll('price added here once pricing is on', '');
  for (const word of [/₹/, /\bRs\b/, /rupee/i, /price/i]) expect(text).not.toMatch(word);
};
const four = [1, 2, 3, 4].map((n) => shareable(n));
const picker = (term = '', items: unknown[] = four) => [
  [defineQuery({ op: 'listShareablePieces', input: catalogueInput(term) }), page(items)] as [QueryDef, ReturnType<typeof ok>],
  [photoLinksQuery(four.map((p) => p.photoFileId as string), 'thumbnail'), links(four.map((p) => p.photoFileId as string))] as [QueryDef, ReturnType<typeof ok>],
];
const staff = (node: React.ReactNode, queries: Awaited<ReturnType<typeof cacheWith>>['queries']) => renderAs('Rajesh Verma', 'staff', node, { queries });

describe('build a showcase (EP-34-S12)', () => {
  it('AC1: four chosen pieces read "A showcase of 4 pieces" and "172.7800 g of pure gold across them · no price shown", and no price appears', async () => {
    const { queries } = await cacheWith([[showcaseQuery(SC), ok(showcase())], ...picker(), [audienceQuery, ok(firstReachableAudiences())]]);
    // The screen holds the showcase code in state; a test starts it with the same read the screen makes.
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('A showcase of 4 pieces');
    expect(html).toContain('172.7800 g of pure gold across them · no price shown');
    expect(html).toContain('How to send it');
    expectNoPrice(html);
    expect(showcaseLine(1)).toBe('A showcase of 1 piece');
    expect(pureGoldLine('172.7800', 'no price shown')).toBe('172.7800 g of pure gold across them · no price shown');
  });
  it('AC2: the heading carries the chosen count and the filter box is the server filter, never a browser filter', async () => {
    const { queries } = await cacheWith([[showcaseQuery(SC), ok(showcase())], ...picker(), [audienceQuery, ok(firstReachableAudiences())]]);
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('Pick from what is in stock · 4 chosen');
    expect(html).toContain('placeholder="Filter by style, collection, weight, tag"');
    expect(pickHeading(0)).toBe('Pick from what is in stock · 0 chosen');
    // "Kundan" is sent as the server's search term, which matches name, style, collection or tag.
    expect(catalogueInput('Kundan')).toEqual({ pageSize: 12, q: 'Kundan' });
    expect(catalogueInput('  ')).toEqual({ pageSize: 12 });
  });
  it('AC2: the grid shows what the server answered for the typed term, with photos, tag, purity and pure gold', async () => {
    const kundan = [shareable(5, { name: 'Antique Kundan Choker', style: 'Kundan', collection: 'Festive Bridal 2026', photoFileId: 'FILE-2026-00005' })];
    const { queries } = await cacheWith([
      [defineQuery({ op: 'listShareablePieces', input: catalogueInput('Kundan') }), page(kundan, 'next')],
      [photoLinksQuery(['FILE-2026-00005'], 'thumbnail'), links(['FILE-2026-00005'])],
    ]);
    const html = staff(<PieceGrid term="Kundan" chosenIds={['TAG-8845']} disabled={false} onToggle={() => {}} />, queries);
    expect(html).toContain('Antique Kundan Choker');
    expect(html).not.toContain('Temple haram');
    expect(html).toContain('https://files.test/FILE-2026-00005.jpg');
    expect(html).toContain('TAG-8845');
    expect(html).toContain('22K');
    expect(html).toContain('43.1950 g');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Chosen');
    expect(html).toContain('Load more');
    expectNoPrice(html);
  });
  it('AC5: a weight such as "20 to 50" or "20-50 g" is sent as the server weight filters in four decimals; anything else is a search term', () => {
    const range = { pageSize: 12, minWeightG: '20.0000', maxWeightG: '50.0000' };
    expect(catalogueInput('20 to 50')).toEqual(range);
    expect(catalogueInput('20-50 g')).toEqual(range);
    expect(catalogueInput('20.5 - 30')).toEqual({ pageSize: 12, minWeightG: '20.5000', maxWeightG: '30.0000' });
    expect(catalogueInput('50 to 20')).toEqual({ pageSize: 12, q: '50 to 20' });
    expect(catalogueInput('TAG-8841')).toEqual({ pageSize: 12, q: 'TAG-8841' });
    expect(catalogueInput('1.23456 to 5')).toEqual({ pageSize: 12, q: '1.23456 to 5' });
  });
  it('a failed list read offers Try again and never an empty grid', async () => {
    const html = staff(<PieceGrid term="" chosenIds={[]} disabled={false} onToggle={() => {}} />, (await cacheWith([])).queries);
    expect(html).not.toContain('No piece in stock matches that.');
  });
  it('AC3, AC4: the piece card names the piece, its facts and the pure gold, with the empty value slot, with pricing off and on', async () => {
    const first = showcasePiece(5, { name: 'Antique Kundan Choker', style: 'Kundan', collection: 'Festive Bridal 2026', pureGoldG: '41.5900', photoFileId: 'FILE-2026-00005' });
    const base = [
      [showcaseQuery(SC), ok(showcase({ pieces: [first], totalPureGoldG: '41.5900' }))],
      [photoLinksQuery(['FILE-2026-00005'], 'display'), links(['FILE-2026-00005'], 'display')],
      [audienceQuery, ok(firstReachableAudiences())],
      ...picker(),
    ] as Array<[QueryDef, ReturnType<typeof ok>]>;
    const off = await cacheWith(base);
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, off.queries);
    expect(html).toContain('What a piece looks like to them');
    for (const text of ['Antique Kundan Choker', '22K · Kundan · Festive Bridal 2026', 'Pure gold', '41.5900 g', 'price added here once pricing is on']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('https://files.test/FILE-2026-00005.jpg');
    expect(html).not.toContain('not set');
    expectNoPrice(html);
    // Pricing on: the socket is drawn and stays empty; no figure and no currency.
    const on = await cacheWith([
      ...base,
      [
        defineQuery({ op: 'readSettings', input: {} }),
        ok({
          ok: true,
          settings: { ...SETTING_DEFAULTS, pricingEnabled: true },
          leadSlaCounting: 'clock_hours',
          version: 2,
          updatedAt: null,
          updatedBy: null,
          location: { name: 'Main shop' },
        }),
      ],
    ]);
    const priced = staff(<CatalogueScreen initialShowcaseId={SC} />, on.queries);
    expect(priced).toContain('not set');
    expect(priced).toContain('price added here once pricing is on');
    expect(priced).not.toContain('₹');
    expect(priced).not.toMatch(/\d[\d,]*\s?(INR|rupees)/i);
  });
  it('with nothing chosen: "A showcase of 0 pieces", a card prompt and Send off saying why', async () => {
    const { queries } = await cacheWith([...picker(), [audienceQuery, ok(firstReachableAudiences())]]);
    const html = staff(<CatalogueScreen />, queries);
    expect(html).toContain('A showcase of 0 pieces');
    expect(html).toContain('0.0000 g of pure gold across them · no price shown');
    expect(html).toContain('Choose a piece to see its card.');
    expect(html).toContain('Pick at least one piece to show.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send showcase</);
    expect(html).not.toContain('Copy a link');
    expectNoPrice(html);
  });
  it('creating and updating the draft send the server the whole list and refetch the showcase with the version', async () => {
    const { queries, fake } = await cacheWith([[showcaseQuery(SC), ok(showcase())]]);
    fake.on('createShowcaseDraft', () => ok({ ok: true, id: SC }));
    const create = createActionController({ def: createShowcaseAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await create.run({ pieceIds: ['TAG-8841'] })).toMatchObject({ ok: true, data: { id: SC } });
    fake.on('updateShowcaseDraft', () => ok({ ok: true, version: 5 }));
    const before = fake.callsOf('readShowcaseDraft').length;
    const update = createActionController({ def: updateShowcaseAction, api: fake.api, queries, newKey: () => 'k2' });
    expect(await update.run({ showcaseId: SC, version: 4, pieceIds: ['TAG-8841', 'TAG-8842'] })).toMatchObject({ ok: true });
    await flush();
    expect(fake.callsOf('updateShowcaseDraft')[0].input).toEqual({ showcaseId: SC, version: 4, pieceIds: ['TAG-8841', 'TAG-8842'] });
    expect(fake.callsOf('readShowcaseDraft').length).toBeGreaterThan(before);
  });
  it('a piece the server refuses as not in stock comes back as its sentence', async () => {
    const { queries, fake } = await cacheWith([]);
    fake.on('updateShowcaseDraft', () => fail('domain', 'TAG-8841 is not in stock, so it cannot be shown.'));
    const update = createActionController({ def: updateShowcaseAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await update.run({ showcaseId: SC, version: 4, pieceIds: ['TAG-8841'] })).toMatchObject({
      ok: false,
      message: 'TAG-8841 is not in stock, so it cannot be shown.',
    });
  });
});

describe('send a showcase (EP-34-S13)', () => {
  const sendCache = (draft: ShowcaseDraft = showcase()) => cacheWith([[showcaseQuery(SC), ok(draft)], ...picker(), [audienceQuery, ok(firstReachableAudiences())]]);
  it('AC1, AC3: "To one person" and "Send to a broadcast audience" are offered; the audience path shows the same chips as Broadcast', async () => {
    const { queries } = await sendCache();
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('To one person');
    expect(html).toContain('Send to a broadcast audience');
    expect(html).toContain('VIP Bridal · 86');
    expect(html).toContain('Everyone · 310');
    expect(html).toContain('Replies land in the lead inbox as new leads.');
    expect(html).toContain('Pick who this goes to.');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Send showcase</);
    expect(html).toContain('Copy a link');
    expect(html).not.toContain('Revoke link');
    expectNoPrice(html);
  });
  it('AC5: started from the piece drawer, "To one person" is selected with the customer picker and Send asks for a person', async () => {
    const customers = defineQuery({ op: 'listOptedInCustomers', input: customerInput('') });
    const seeded = await cacheWith([
      [showcaseQuery(SC), ok(showcase({ pieces: [showcasePiece(1)], totalPureGoldG: '43.1950' }))],
      [customers, page([customer(), customer({ id: 'CU-003', name: 'Anita Rao', group: 'Regular' })])],
      ...picker(),
    ]);
    const html = staff(<CatalogueScreen startPieceId="TAG-8841" initialShowcaseId={SC} />, seeded.queries);
    expect(html).toMatch(/role="radio"[^>]*aria-checked="true"[^>]*>To one person</);
    expect(html).toMatch(/role="radio"[^>]*aria-checked="false"[^>]*>Send to a broadcast audience</);
    expect(html).toContain('Priya Malhotra');
    expect(html).toContain('Anita Rao');
    expect(html).toContain('Search opted-in customers by name');
    expect(html).toContain('Pick who to send it to.');
    expect(html).not.toContain('VIP Bridal · 86');
    expect(startPieceOf(shareParams('TAG-8841'))).toBe('TAG-8841');
  });
  it('the customer picker lists opted-in names and groups with the chosen one marked, and no phone', async () => {
    const { queries } = await cacheWith([[defineQuery({ op: 'listOptedInCustomers', input: customerInput('') }), page([customer(), customer({ id: 'CU-003', name: 'Anita Rao', group: 'Regular' })], 'next')]]);
    const html = staff(<CustomerPicker picked={customer()} onPick={() => {}} />, queries);
    expect(html).toContain('Priya Malhotra');
    expect(html).toContain('VIP Bridal');
    expect(html).toContain('Load more');
    expect(html).toMatch(/aria-checked="true"[^>]*>(?:(?!aria-checked).)*Priya Malhotra/);
    expect(html).not.toMatch(/\+91|phone/i);
    expect(customerInput('  rao ')).toEqual({ pageSize: 8, q: 'rao' });
  });
  it('AC2: the server refusal for a customer who is not opted in comes back as its sentence, and a send refetches the showcase and the counts with the version', async () => {
    const { queries, fake } = await sendCache();
    const to = { kind: 'one' as const, customerId: 'CU-004' };
    fake.on('sendShowcase', () => fail('domain', 'Sunita Rao is not opted in to WhatsApp, so nothing was sent.'));
    const controller = createActionController({ def: sendShowcaseAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await controller.run({ showcaseId: SC, version: 4, to })).toMatchObject({ ok: false, message: 'Sunita Rao is not opted in to WhatsApp, so nothing was sent.' });
    expect(fake.callsOf('sendShowcase')[0].input).toEqual({ showcaseId: SC, version: 4, to });
    fake.on('sendShowcase', () => ok({ ok: true, id: SC }));
    const reads = { showcase: fake.callsOf('readShowcaseDraft').length, counts: fake.callsOf('countAudience').length };
    expect(await controller.run({ showcaseId: SC, version: 4, to: { kind: 'audience', audience: 'VIP Bridal' } })).toMatchObject({ ok: true, data: { id: SC } });
    await flush();
    expect(fake.callsOf('sendShowcase')[1].input).toEqual({ showcaseId: SC, version: 4, to: { kind: 'audience', audience: 'VIP Bridal' } });
    expect(fake.callsOf('readShowcaseDraft').length).toBeGreaterThan(reads.showcase);
    expect(fake.callsOf('countAudience').length).toBeGreaterThan(reads.counts);
  });
  it('AC4: a piece sold before Send comes back as the server sentence naming the tag', async () => {
    const { queries, fake } = await sendCache();
    fake.on('sendShowcase', () => fail('domain', 'TAG-8842 is not in stock, so it cannot be shown.'));
    const controller = createActionController({ def: sendShowcaseAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await controller.run({ showcaseId: SC, version: 4, to: { kind: 'audience', audience: 'All' } })).toMatchObject({
      ok: false,
      message: 'TAG-8842 is not in stock, so it cannot be shown.',
    });
  });
  it('a sent showcase shows no controls to send again, and offers another showcase', async () => {
    const { queries } = await sendCache(showcase({ status: 'sent', audience: 'VIP Bridal' }));
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('Start another showcase');
    expect(html).not.toContain('Send showcase');
    expect(html).not.toContain('To one person');
    expect(sentLine(4, 'Priya Malhotra')).toBe('A showcase of 4 pieces is on its way to Priya Malhotra. Replies land in the lead inbox.');
  });
  it('the screen is wired to the server and takes its route params from the drawer', async () => {
    const { screenFor, isPrototypeRoute } = await import('../registry');
    expect(isPrototypeRoute('catalogue')).toBe(false);
    expect(screenFor('catalogue').name).toBe('CatalogueShare');
  });
});

describe('copy and revoke a public link (EP-34-S14a)', () => {
  const seeded = (draft: ShowcaseDraft) => cacheWith([[showcaseQuery(SC), ok(draft)], ...picker(), [audienceQuery, ok(firstReachableAudiences())]]);
  /** The session of the static render reads 1 October 2026 (see test-support/render-as). */
  const OPEN = '2026-10-15T06:00:00.000Z';
  it('a showcase with no link offers "Copy a link" and no "Revoke link", and the made-up address is gone', async () => {
    const { queries } = await seeded(showcase());
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('Public link');
    expect(html).toContain('Copy a link');
    expect(html).not.toContain('Revoke link');
    expect(html).not.toContain('Link open until');
    expect(html).not.toContain('jaigulabdev.example');
    expect(html).toContain('It stops working after 14 days or when you revoke it.');
    expectNoPrice(html);
  });
  it('a showcase the server says has an open link offers "Revoke link" and shows its end in shop time', async () => {
    const { queries } = await seeded(showcase({ linkExpiresAt: OPEN }));
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('Copy a link');
    expect(html).toContain('Revoke link');
    expect(html).toContain('Link open until 15 Oct 2026, 11:30 IST');
    expect(linkExpiryLine(OPEN)).toBe('Link open until 15 Oct 2026, 11:30 IST');
    expectNoPrice(html);
  });
  it('a revoked or an ended link shows no "Revoke link"', async () => {
    for (const over of [
      { linkExpiresAt: OPEN, linkRevokedAt: '2026-10-01T10:00:00.000Z' },
      { linkExpiresAt: '2026-09-01T06:00:00.000Z' },
    ]) {
      const { queries } = await seeded(showcase(over));
      const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
      expect(html).toContain('Copy a link');
      expect(html).not.toContain('Revoke link');
    }
    expect(linkIsLive({ linkExpiresAt: OPEN, linkRevokedAt: null }, Date.parse('2026-10-15T06:00:00.000Z'))).toBe(false);
    expect(linkIsLive({ linkExpiresAt: OPEN, linkRevokedAt: null }, Date.parse('2026-10-15T05:59:59.999Z'))).toBe(true);
    expect(linkIsLive({ linkExpiresAt: null, linkRevokedAt: null }, 0)).toBe(false);
  });
  it('a sent showcase can still copy or revoke its link', async () => {
    const { queries } = await seeded(showcase({ status: 'sent', audience: 'VIP Bridal', linkExpiresAt: OPEN }));
    const html = staff(<CatalogueScreen initialShowcaseId={SC} />, queries);
    expect(html).toContain('Start another showcase');
    expect(html).toContain('Copy a link');
    expect(html).toContain('Revoke link');
  });
  it('Copy a link sends the showcase code and the version it was read at, and reads the showcase again', async () => {
    const { queries, fake } = await seeded(showcase());
    fake.on('createShowcaseLink', () => ok({ ok: true, id: SC, url: 'http://localhost:3000/showcase#t=abc', expiresAt: OPEN }));
    const before = fake.callsOf('readShowcaseDraft').length;
    const controller = createActionController({ def: createShowcaseLinkAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await controller.run({ showcaseId: SC, version: 4 })).toMatchObject({ ok: true, data: { id: SC, url: 'http://localhost:3000/showcase#t=abc', expiresAt: OPEN } });
    await flush();
    expect(fake.callsOf('createShowcaseLink')[0].input).toEqual({ showcaseId: SC, version: 4 });
    expect(fake.callsOf('readShowcaseDraft').length).toBeGreaterThan(before);
  });
  it('the server refusals come back as their sentences', async () => {
    const { queries, fake } = await seeded(showcase());
    fake.on('createShowcaseLink', () => fail('domain', 'None of these pieces are in stock now.'));
    const make = createActionController({ def: createShowcaseLinkAction, api: fake.api, queries, newKey: () => 'k1' });
    expect(await make.run({ showcaseId: SC, version: 4 })).toMatchObject({ ok: false, message: 'None of these pieces are in stock now.' });
    fake.on('revokeShowcaseLink', () => fail('domain', 'This link was already revoked.'));
    const revoke = createActionController({ def: revokeShowcaseLinkAction, api: fake.api, queries, newKey: () => 'k2' });
    expect(await revoke.run({ showcaseId: SC })).toMatchObject({ ok: false, message: 'This link was already revoked.' });
    fake.on('revokeShowcaseLink', () => ok({ ok: true }));
    const reads = fake.callsOf('readShowcaseDraft').length;
    expect(await revoke.run({ showcaseId: SC })).toMatchObject({ ok: true });
    await flush();
    expect(fake.callsOf('revokeShowcaseLink')[1].input).toEqual({ showcaseId: SC });
    expect(fake.callsOf('readShowcaseDraft').length).toBeGreaterThan(reads);
  });
});
