import { PUBLIC_SHOWCASE_NOT_FOUND } from '@goldsmith/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { PublicShowcase, pieceFacts, ShowcaseView, TRY_AGAIN_LINE } from './PublicShowcase';
import { isShowcasePath, readPublicShowcase, READ_SHOWCASE_URL, type ShowcaseAnswer, takeShowcaseToken } from './public-showcase-api';
const piece = (over: Record<string, unknown> = {}) => ({
  name: 'Antique Kundan Choker',
  purity: '22K',
  style: 'Kundan',
  pureGoldG: '41.5900',
  photoUrl: '/api/files/FILE-2026-00001/display?exp=1&sig=abc',
  ...over,
});
const okAnswer = (pieces: ReturnType<typeof piece>[]): ShowcaseAnswer => ({ kind: 'ok', pieces });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const GONE = { ok: false, code: 'not_found', message: PUBLIC_SHOWCASE_NOT_FOUND };
describe('the public showcase page (EP-34-S14b)', () => {
  it('shows the shop name and one card per piece: photo, name, purity · style and pure gold, with no price', () => {
    const html = renderToStaticMarkup(<ShowcaseView answer={okAnswer([piece(), piece({ name: 'Temple Haram', style: null, photoUrl: null, pureGoldG: '40.0000' })])} onRetry={() => {}} />);
    expect(html).toContain('Jai Gulab Dev Jewellers');
    expect(html).toContain('Antique Kundan Choker');
    expect(html).toContain('22K · Kundan');
    expect(html).toContain('Pure gold 41.5900 g');
    expect(html).toContain('Temple Haram');
    expect(html).toContain('Pure gold 40.0000 g');
    expect(html).toContain('src="/api/files/FILE-2026-00001/display?exp=1&amp;sig=abc"');
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).not.toMatch(/price|₹|\bRs\b|rupee|value|TAG-/i);
    expect(html).not.toContain('<a ');
    expect(html).not.toContain('<nav');
    expect(pieceFacts({ purity: null, style: null })).toBe('');
  });
  it('an unavailable showcase says so in one sentence, with no pieces', () => {
    const html = renderToStaticMarkup(<ShowcaseView answer={{ kind: 'gone', message: PUBLIC_SHOWCASE_NOT_FOUND }} onRetry={() => {}} />);
    expect(html).toContain('This showcase is no longer available.');
    expect(html).not.toContain('<li');
    expect(html).not.toContain('Try again');
  });
  it('a failure to reach the server shows a plain error and Try again', () => {
    const html = renderToStaticMarkup(<ShowcaseView answer={{ kind: 'error' }} onRetry={() => {}} />);
    expect(html).toContain(TRY_AGAIN_LINE);
    expect(html).toMatch(/<button[^>]*>Try again<\/button>/);
  });
  it('while it loads and when every piece was sold, it says so plainly', () => {
    expect(renderToStaticMarkup(<ShowcaseView answer={null} onRetry={() => {}} />)).toContain('Opening the showcase…');
    expect(renderToStaticMarkup(<ShowcaseView answer={okAnswer([])} onRetry={() => {}} />)).toContain('None of these pieces are in stock now.');
  });
  it('the token is read once from #t= and the hash is dropped from the address', () => {
    const replaceState = vi.fn();
    expect(takeShowcaseToken({ pathname: '/showcase', hash: '#t=abc_DEF-123' }, { replaceState })).toBe('abc_DEF-123');
    expect(replaceState).toHaveBeenCalledExactlyOnceWith(null, '', '/showcase');
    expect(takeShowcaseToken({ pathname: '/showcase', hash: '' }, { replaceState })).toBe('');
    expect(isShowcasePath('/showcase')).toBe(true);
    expect(isShowcasePath('/stock')).toBe(false);
    expect(isShowcasePath('/')).toBe(false);
  });
  it('the read is one POST of { token } with no cookies, and its answers become pieces, gone or error', async () => {
    const calls: Array<[string, RequestInit]> = [];
    const answer = (res: () => Response | Promise<Response>) =>
      (async (url: string, init: RequestInit) => {
        calls.push([url, init]);
        return res();
      }) as unknown as typeof fetch;
    const live = await readPublicShowcase('tok', answer(() => json({ ok: true, pieces: [piece()], expiresAt: '2026-12-01T00:00:00.000Z' })));
    expect(live).toEqual({ kind: 'ok', pieces: [piece()] });
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(READ_SHOWCASE_URL);
    expect(calls[0][1]).toMatchObject({ method: 'POST', credentials: 'omit', body: '{"token":"tok"}' });
    expect(calls[0][0]).not.toContain('tok');
    expect(await readPublicShowcase('tok', answer(() => json(GONE, 404)))).toEqual({ kind: 'gone', message: PUBLIC_SHOWCASE_NOT_FOUND });
    // No token (an address with no #t=) is the unavailable page without a call.
    expect(await readPublicShowcase('', answer(() => json({}, 500)))).toEqual({ kind: 'gone', message: PUBLIC_SHOWCASE_NOT_FOUND });
    expect(calls).toHaveLength(2);
    expect(await readPublicShowcase('tok', answer(() => json({ code: 'rate_limited', message: 'Too many requests.' }, 429)))).toEqual({ kind: 'error' });
    expect(await readPublicShowcase('tok', answer(() => Promise.reject(new TypeError('network'))))).toEqual({ kind: 'error' });
    // A body with a field the page does not know (a price, say) is refused, not shown.
    expect(await readPublicShowcase('tok', answer(() => json({ ok: true, pieces: [piece({ price: 1 })], expiresAt: 'x' })))).toEqual({ kind: 'error' });
  });
  it('the page makes no session call, reads no store and starts no live stream or reports', async () => {
    const { readFileSync } = await import('node:fs');
    for (const file of ['PublicShowcase.tsx', 'public-showcase-api.ts']) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), 'utf8');
      expect(source, file).not.toMatch(/auth-api|authCall|readCurrentSession|StoreProvider|useStore|live\/|observability|ops-client|useQuery|useAction/);
    }
  });
  it('App shows the page at /showcase before the sign-in gate, without a session check', async () => {
    const authCall = vi.fn();
    vi.doMock('./../auth/auth-api', () => ({ authCall }));
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    vi.stubGlobal('window', { location: { pathname: '/showcase', hash: '#t=abc' }, history: { replaceState: vi.fn() } });
    try {
      const { default: App } = await import('../App');
      const html = renderToStaticMarkup(<App />);
      expect(html).toContain('Jai Gulab Dev Jewellers');
      expect(html).toContain('Opening the showcase…');
      expect(html).not.toContain('Sign in');
      expect(authCall).not.toHaveBeenCalled();
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(window.history.replaceState).toHaveBeenCalledWith(null, '', '/showcase');
    } finally {
      vi.unstubAllGlobals();
      vi.doUnmock('./../auth/auth-api');
    }
  });
  it('PublicShowcase is the component App shows', () => {
    expect(PublicShowcase.name).toBe('PublicShowcase');
  });
});
