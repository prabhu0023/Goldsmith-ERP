import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Disclosure } from './index';

describe('Disclosure', () => {
  it('is closed by default, with a summary and the children in the markup', () => {
    const html = renderToStaticMarkup(
      <Disclosure title="Details" hint="A hint">
        <p>Hidden text</p>
      </Disclosure>,
    );
    expect(html).toMatch(/^<details(?![^>]*\sopen)/);
    expect(html).toMatch(/<summary[^>]*>/);
    expect(html).toContain('Details');
    expect(html).toContain('A hint');
    expect(html).toContain('Hidden text');
  });
  it('defaultOpen adds the open attribute', () => {
    const html = renderToStaticMarkup(
      <Disclosure title="Details" defaultOpen>
        <p>x</p>
      </Disclosure>,
    );
    expect(html).toMatch(/^<details[^>]*\sopen=""/);
  });
  it('the inline variant has no card border', () => {
    const html = renderToStaticMarkup(
      <Disclosure title="Why" variant="inline">
        <p>x</p>
      </Disclosure>,
    );
    expect(html).not.toContain('rounded-xl');
  });
});
