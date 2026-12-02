import { afterEach, describe, expect, it, vi } from 'vitest';
import { uploadImage } from './files-client';
const reply = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const jpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('uploadImage (EP-09-S2, EP-21-S7)', () => {
  it('S7 AC1: posts the raw bytes to /api/files as an image on the same origin and answers the file id', async () => {
    const fetchStub = reply(200, { ok: true, id: 'FILE-2026-00007' });
    vi.stubGlobal('fetch', fetchStub);
    expect(await uploadImage(jpeg, 'haram front.jpg')).toEqual({ ok: true, id: 'FILE-2026-00007' });
    const [url, init] = fetchStub.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/files?name=haram+front.jpg&purpose=image');
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'image/jpeg' } });
    expect(init.body).toBe(jpeg);
  });
  it('S7 AC2: a refused upload carries the server sentence', async () => {
    const message = 'The file is larger than 10 MB, the largest allowed.';
    const fetchFn = reply(413, { code: 'validation', message, field: 'file' });
    expect(await uploadImage(jpeg, 'big.jpg', { fetchFn })).toEqual({ ok: false, code: 'validation', message, field: 'file' });
  });
  it('answers a lost connection as a network failure', async () => {
    const fetchFn = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    const answer = await uploadImage(jpeg, 'a.jpg', { fetchFn });
    expect(answer).toMatchObject({ ok: false, code: 'internal', network: true });
  });
  it('times out after REQUEST_TIMEOUT_MS', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(() => new Promise<Response>(() => {}));
    const pending = uploadImage(jpeg, 'slow.jpg', { fetchFn, timeoutMs: 1000 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await pending).toMatchObject({ ok: false, network: true });
  });
});
