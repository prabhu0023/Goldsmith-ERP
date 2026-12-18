import { Check } from 'lucide-react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BulletBar, Donut, IconBadge, SegmentBar, WeekStrip } from './index';
describe('Donut', () => {
  it('draws one ring per segment from the share, with a sentence label', () => {
    const html = renderToStaticMarkup(
      <Donut label="2 stopped, 1 late" segments={[{ value: 2, tone: 'stop' }, { value: 1, tone: 'wait' }]}>
        <span>3</span>
      </Donut>,
    );
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="2 stopped, 1 late"');
    expect(html).toContain('viewBox="0 0 36 36"');
    expect(html).toMatch(/stroke-dasharray="66\.66\d* 33\.33\d*"/);
    expect(html).toMatch(/stroke-dashoffset="-66\.66\d*"/);
    expect(html).toContain('stroke-stop');
    expect(html).toContain('stroke-wait');
    expect(html).toContain('<span>3</span>');
  });
  it('with nothing to show it draws the track only', () => {
    const html = renderToStaticMarkup(<Donut label="Nothing needs you" segments={[{ value: 0, tone: 'stop' }]} />);
    expect(html.match(/<circle/g)).toHaveLength(1);
    expect(html).not.toContain('stroke-dasharray');
  });
});
describe('SegmentBar', () => {
  it('leaves out a 0% segment and keeps a tiny one at 2%', () => {
    const html = renderToStaticMarkup(
      <SegmentBar
        label="Floor 99%, karigars 1%"
        segments={[{ pct: 99, className: 'bg-gold' }, { pct: 0.4, className: 'bg-ink-2' }, { pct: 0, className: 'bg-ink-4' }]}
      />,
    );
    expect(html).toContain('aria-label="Floor 99%, karigars 1%"');
    expect(html).toContain('width:99%');
    expect(html).toContain('width:2%');
    expect(html).not.toContain('bg-ink-4');
  });
});
describe('BulletBar and IconBadge', () => {
  it('the bar is hidden from assistive tech and keeps both numbers inside 0 to 100', () => {
    const html = renderToStaticMarkup(<BulletBar fillPct={140} markPct={-5} tone="stop" />);
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('width:100%');
    expect(html).toContain('left:0%');
    expect(html).toContain('bg-stop');
  });
  it('the badge is aria-hidden and takes its tone', () => {
    const html = renderToStaticMarkup(<IconBadge icon={Check} tone="live" />);
    expect(html).toMatch(/^<span aria-hidden="true"/);
    expect(html).toContain('bg-live-soft');
  });
});
describe('WeekStrip', () => {
  const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((weekday, i) => ({
    key: `day-${i}`,
    weekday,
    dayNum: String(5 + i),
    count: i === 1 ? 2 : i === 2 ? 1 : 0,
    tone: (i === 1 ? 'stop' : i === 2 ? 'wait' : 'neutral') as 'stop' | 'wait' | 'neutral',
    today: i === 2,
  }));
  const html = renderToStaticMarkup(<WeekStrip label="3 jobs due this week, 2 overdue" earlier={{ count: 1, tone: 'stop' }} days={days} />);
  it('says the figures in one sentence and hides the cells from readers', () => {
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="3 jobs due this week, 2 overdue"');
    expect(html.match(/aria-hidden="true"/g)?.length).toBeGreaterThanOrEqual(8);
  });
  it('draws the earlier cell and seven day cells', () => {
    expect(html).toContain('Earlier');
    expect(html.match(/flex-1/g)).toHaveLength(8);
  });
  it('rings today only and gives each cell its tone', () => {
    expect(html.match(/ring-gold/g)).toHaveLength(1);
    expect(html.match(/bg-stop-soft/g)).toHaveLength(2);
    expect(html).toContain('bg-wait-soft');
    expect(html).toContain('bg-closed-soft');
  });
  it('shows a dash for a zero count and the number otherwise', () => {
    expect(html.match(/–/g)).toHaveLength(5);
    expect(html).toContain('>2<');
  });
});
