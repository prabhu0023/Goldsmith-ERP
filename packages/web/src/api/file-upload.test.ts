import { describe, expect, it, vi } from 'vitest';
import { createUploader, uploadUrl } from './file-upload';
const reply = (status: number, body: unknown) =>
  vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
const bench = { name: 'bench.jpg', purpose: 'image' as const, target: { ownerType: 'job' as const, ownerId: 'MO-2026-118', role: 'bench' as const } };
const photo = () => new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' });
const keys = () => {
  let n = 0;
  return () => `k${++n}`;
};
describe('file upload client (EP-09-S2, EP-20-S10a)', () => {
  it('S10a AC1: posts the raw photo to /api/files with the job bench target and an Idempotency-Key, and answers the file id', async () => {
    const fetchFn = reply(200, { ok: true, id: 'FILE-2026-00012' });
    const file = photo();
    const answer = await createUploader({ fetchFn, newKey: keys() }).upload(file, bench);
    expect(answer).toEqual({ ok: true, data: { ok: true, id: 'FILE-2026-00012' } });
    const [url, init] = fetchFn.mock.calls[0];
    expect(url).toBe('/api/files?name=bench.jpg&purpose=image&ownerType=job&ownerId=MO-2026-118&role=bench');
    expect(init).toMatchObject({ method: 'POST', credentials: 'same-origin', body: file });
    expect(init.headers).toEqual({ 'content-type': 'image/jpeg', 'Idempotency-Key': 'k1' });
    expect(uploadUrl({ name: 'a b.png', purpose: 'image' })).toBe('/api/files?name=a+b.png&purpose=image');
  });
  it('keeps the Idempotency-Key for a retry after a network failure; an answer or another file starts a new key', async () => {
    let calls = 0;
    const fetchFn = vi.fn(async (_url: string, _init: RequestInit) => {
      calls += 1;
      if (calls === 1) throw new TypeError('Failed to fetch');
      return new Response(JSON.stringify({ ok: true, id: `FILE-2026-0000${calls}` }), { status: 200 });
    });
    const uploader = createUploader({ fetchFn, newKey: keys() });
    const file = photo();
    const lost = await uploader.upload(file, bench);
    expect(lost).toMatchObject({ ok: false, network: true, message: 'Cannot reach the server. Check the connection and try again.' });
    await uploader.upload(file, bench);
    await uploader.upload(file, bench);
    await uploader.upload(photo(), bench);
    const sentKeys = fetchFn.mock.calls.map(([, init]) => (init.headers as Record<string, string>)['Idempotency-Key']);
    expect(sentKeys).toEqual(['k1', 'k1', 'k2', 'k3']);
  });
  it('S10a AC3: a file too large or not an image answers the server sentence on the file field', async () => {
    const large = 'The file is larger than 10 MB, the largest allowed.';
    expect(await createUploader({ fetchFn: reply(413, { code: 'validation', message: large, field: 'file' }) }).upload(photo(), bench)).toEqual({
      ok: false,
      code: 'validation',
      message: large,
      field: 'file',
    });
    const type = 'Only JPEG, PNG and WebP images can be uploaded.';
    const answer = await createUploader({ fetchFn: reply(415, { code: 'validation', message: type, field: 'file' }) }).upload(new Blob(['%PDF']), bench);
    expect(answer).toMatchObject({ ok: false, message: type, field: 'file' });
  });
});
