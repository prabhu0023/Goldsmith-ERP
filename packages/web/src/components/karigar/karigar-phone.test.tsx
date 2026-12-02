import { PrototypeStoreProvider } from '@prototype';
import { describe, expect, it } from 'vitest';
import { RECONNECTING_REASON } from '../../query/connection';
import { networkFail, ok } from '../../query/test-support';
import { renderAs } from '../../test-support/render-as';
import { AppShell } from '../shell/AppShell';
import { RECONNECTING_TEXT } from '../ui/ConnectionBanner';
import { KarigarJobSheet } from './KarigarJobSheet';
import { EMPTY_BENCH, KarigarPortal } from './KarigarPortal';
import { myBenchQuery, myJobQuery } from './karigar-queries';
import { myJob, reconnecting, seeded } from './test-support';
/** The visible text of rendered markup, tags removed. */
const text = (html: string) => html.replace(/<[^>]+>/g, '').replaceAll('&#x27;', "'");
const pendant = myJob('MO-2026-118');
const haram = myJob('MO-2026-122', {
  title: 'Temple Haram',
  qty: 1,
  purity: '22K',
  style: 'Chettinad',
  agreedDate: '2026-10-11',
  dueDate: '2026-10-11',
  targetGrossG: '84.5000',
  targetNetG: '78.4000',
});
const bench = (jobs = [pendant, haram], finishedThisYear = 14) => ok({ ok: true, jobs, finishedThisYear });
const vijay = (node: React.ReactNode, opts: Parameters<typeof renderAs>[3] = {}) => renderAs('Vijay Kumar', 'karigar', node, opts);
describe('karigar phone k-jobs (EP-20-S2, S3, S11)', () => {
  it('S2 AC1: the karigar lands on k-jobs, "My jobs" and "Vijay Kumar · KG-04", with no desk rail and no role switcher', async () => {
    const { queries } = await seeded([[myBenchQuery, bench()]]);
    const html = vijay(
      <PrototypeStoreProvider>
        <AppShell />
      </PrototypeStoreProvider>,
      { queries },
    );
    expect(html).toContain('Vijay Kumar · KG-04');
    expect(html).toContain('My jobs');
    expect(html).not.toContain('aria-label="Main"');
    expect(html).not.toContain('switch');
    expect(html).not.toContain('Prototype screen');
    expect(html).not.toContain('हिन्दी');
  });
  it('S3 AC1: the cards show in the server order, MO-2026-118 first with "Due today", and the targets', async () => {
    const { queries } = await seeded([[myBenchQuery, bench()]]);
    const page = text(vijay(<KarigarPortal />, { queries }));
    expect(page.indexOf('MO-2026-118')).toBeLessThan(page.indexOf('MO-2026-122'));
    expect(page).toContain('Peacock Ruby Pendant');
    expect(page).toContain('2 pieces · 22K · Antique · MO-2026-118');
    expect(page).toContain('Due today');
    expect(page).toContain('1 piece · 22K · Chettinad · MO-2026-122');
    expect(page).toContain('Due in 9 days');
    expect(page).toContain('Target 84.5000 g · gold 78.4000 g');
    expect(page).toContain('My jobs · 2');
  });
  it('S3 AC3: no price, customer, lead, stock or other karigar shows on the screen', async () => {
    const { queries } = await seeded([[myBenchQuery, bench()]]);
    const page = text(vijay(<KarigarPortal />, { queries })).toLowerCase();
    for (const word of ['₹', 'price', 'margin', 'invoice', 'customer', 'lead', 'stock', 'kg-01']) expect(page).not.toContain(word);
  });
  it('S3 AC4: no open jobs shows the empty sentence and the finished count', async () => {
    const { queries } = await seeded([[myBenchQuery, bench([], 14)]]);
    const page = text(vijay(<KarigarPortal />, { queries }));
    expect(page).toContain(EMPTY_BENCH);
    expect(page).toContain('Finished jobs');
    expect(page).toContain('14 delivered this year');
  });
  it('S3 AC5: while the bench loads the tab shows the loading state, not an empty list', async () => {
    const { queries } = await seeded([]);
    const html = vijay(<KarigarPortal />, { queries });
    expect(html).toContain('Loading the jobs…');
    expect(html).not.toContain(EMPTY_BENCH);
  });
  it('S3 AC5: a failed read shows the error with Try again at phone size', async () => {
    const { queries } = await seeded([[myBenchQuery, networkFail()]]);
    const html = vijay(<KarigarPortal />, { queries });
    expect(html).toContain('The jobs could not be loaded.');
    expect(html).toMatch(/<button[^>]*class="[^"]*min-h-14[^"]*"[^>]*>Try again</);
  });
  it('S11 AC3: while reconnecting the banner says so and the step buttons are disabled with the reason', async () => {
    const connection = reconnecting();
    const { queries } = await seeded([[myBenchQuery, bench()], [myJobQuery('MO-2026-118'), ok({ ok: true, job: pendant })]]);
    const shell = vijay(
      <PrototypeStoreProvider>
        <AppShell />
      </PrototypeStoreProvider>,
      { queries, connection },
    );
    expect(shell).toContain(RECONNECTING_TEXT);
    const sheet = vijay(<KarigarJobSheet jobId="MO-2026-118" onBack={() => {}} />, { queries, connection });
    expect(sheet).toMatch(/<button(?=[^>]*disabled="")[^>]*>Working on it</);
    expect(sheet).toContain(RECONNECTING_REASON);
  });
  it('S11 AC4: a job past its agreed date shows in the late colour with the days over', async () => {
    const late = myJob('MO-2026-121', { title: 'Kasu mala', agreedDate: '2026-09-29', overdueDays: 3 });
    const { queries } = await seeded([[myBenchQuery, bench([late, haram])]]);
    const html = vijay(<KarigarPortal />, { queries });
    expect(html).toMatch(/<button[^>]*class="[^"]*border-stop[^"]*"[^>]*>(?:(?!<\/button>).)*Kasu mala/);
    expect(html).toMatch(/<span class="[^"]*text-stop[^"]*">3 days late<\/span>/);
    expect(html).toContain('Due in 9 days');
  });
});
