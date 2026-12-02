import { describe, expect, it } from 'vitest';
import { uploadFile } from './file-upload';
import { NETWORK_MESSAGE } from './http';
const photo = () => Object.assign(new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }), { name: 'choker 1.jpg' });
const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
describe('uploadFile (EP-09 Create File, EP-28-S4)', () => {
  it('posts the raw bytes with the name, the purpose and an Idempotency-Key, and returns the file id', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const file = photo();
    const result = await uploadFile(file, {
      newKey: () => 'key-1',
      fetchFn: async (url, init) => {
        seen.push({ url, init });
        return answer(200, { ok: true, id: 'FILE-2026-00001' });
      },
    });
    expect(result).toEqual({ ok: true, data: { ok: true, id: 'FILE-2026-00001' } });
    expect(seen[0]?.url).toBe('/api/files?name=choker+1.jpg&purpose=image');
    expect(seen[0]?.init.method).toBe('POST');
    expect(seen[0]?.init.body).toBe(file);
    expect(seen[0]?.init.headers).toMatchObject({ 'Idempotency-Key': 'key-1' });
  });
  it('S4 AC3: a refusal comes back with the server sentence and code', async () => {
    const result = await uploadFile(photo(), {
      newKey: () => 'k',
      fetchFn: async () => answer(413, { code: 'validation', message: 'This file is too large.', field: 'file' }),
    });
    expect(result).toEqual({ ok: false, code: 'validation', message: 'This file is too large.', field: 'file' });
  });
  it('a lost connection is a network failure', async () => {
    const result = await uploadFile(photo(), {
      newKey: () => 'k',
      fetchFn: async () => {
        throw new TypeError('failed');
      },
    });
    expect(result).toEqual({ ok: false, code: 'internal', message: NETWORK_MESSAGE, network: true });
  });
});
