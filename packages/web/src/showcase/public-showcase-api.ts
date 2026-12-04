import { PUBLIC_SHOWCASE_NOT_FOUND, type PublicShowcaseResult, publicShowcaseResult } from '@goldsmith/shared';
/**
 * The public showcase page's one call (EP-34-S14b): a plain fetch, no session, no cache, no
 * operation client. The token comes from the address fragment `#t=<token>`, which a browser never
 * sends to a server; it is read once and the fragment is dropped from the address bar.
 */
export const SHOWCASE_PATH = '/showcase';
export const READ_SHOWCASE_URL = '/api/showcase/read';
/** What the page shows: the pieces, the page that says it is gone, or a failure to try again. */
export type ShowcaseAnswer =
  | { kind: 'ok'; pieces: Extract<PublicShowcaseResult, { ok: true }>['pieces'] }
  | { kind: 'gone'; message: string }
  | { kind: 'error' };
/** True for the address that opens the public page. */
export const isShowcasePath = (pathname: string): boolean => pathname === SHOWCASE_PATH;
/** The token in `#t=<token>` (empty when there is none), read once; the fragment is then removed from the address. */
export function takeShowcaseToken(
  location: Pick<Location, 'pathname' | 'hash'>,
  history: Pick<History, 'replaceState'>,
): string {
  const token = new URLSearchParams(location.hash.slice(1)).get('t') ?? '';
  history.replaceState(null, '', location.pathname);
  return token;
}
/** Ask the server for the showcase of `token`. A 404 and an empty answer both read "no longer available". */
export async function readPublicShowcase(token: string, fetchFn: typeof fetch = fetch): Promise<ShowcaseAnswer> {
  if (token === '') return { kind: 'gone', message: PUBLIC_SHOWCASE_NOT_FOUND };
  try {
    const res = await fetchFn(READ_SHOWCASE_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'omit',
      cache: 'no-store',
      body: JSON.stringify({ token }),
    });
    const parsed = publicShowcaseResult.safeParse(await res.json());
    if (!parsed.success) return { kind: 'error' };
    return parsed.data.ok ? { kind: 'ok', pieces: parsed.data.pieces } : { kind: 'gone', message: parsed.data.message };
  } catch {
    return { kind: 'error' };
  }
}
