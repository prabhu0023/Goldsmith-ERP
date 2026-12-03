/**
 * EP-40-S5 AC4: the developer-only routes do not exist in production. The app is started with the
 * stub mailer that the harness always supplies, so the mailbox is hidden by the environment and
 * not by a missing mailer. In development the same mailbox answers 200, so the production check
 * cannot pass through a wrong path. Staging is not production: it mounts the dev routes too, and
 * the `db:dev-session` CLI is the part refused there (db/dev-session.test.ts).
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { StubMailer } from '../../src/auth/account-mail.js';
import { DEV_EMIT_PATH } from '../../src/live/dev-emit-router.js';
import { DEV_STOCK_PATH } from '../../src/stock/dev-stock-router.js';
import { describeDb } from '../db/db-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
const GET_ROUTES = ['/dev/mailbox', '/dev/mailbox.json'];
const POST_ROUTES = [DEV_EMIT_PATH, DEV_STOCK_PATH];
const NOT_FOUND = { code: 'not_found', message: 'Nothing is here.' };
const probe = async (h: Harness, method: 'GET' | 'POST', path: string) => {
  const res = await fetch(`${h.base}${path}`, {
    method,
    ...(method === 'POST' ? { headers: { 'content-type': 'application/json' }, body: '{}' } : {}),
  });
  return { status: res.status, text: await res.text() };
};
describeDb('dev routes are absent in production (EP-40-S5 AC4)', () => {
  let production: Harness;
  let development: Harness;
  beforeAll(async () => {
    production = await startHarness({ appEnv: 'production' });
    development = await startHarness({ appEnv: 'development' });
  });
  afterAll(async () => {
    await production?.close();
    await development?.close();
  });
  it('the harness mailer is a stub, so only APP_ENV hides the mailbox', () => {
    expect(production.mailer).toBeInstanceOf(StubMailer);
  });
  it.each(GET_ROUTES)('production: GET %s answers not found', async (path) => {
    const res = await probe(production, 'GET', path);
    expect(res.status).toBe(404);
    expect(JSON.parse(res.text)).toEqual(NOT_FOUND);
  });
  it.each(POST_ROUTES)('production: POST %s answers not found', async (path) => {
    const res = await probe(production, 'POST', path);
    expect(res.status).toBe(404);
    expect(JSON.parse(res.text)).toEqual(NOT_FOUND);
  });
  it('development: the mailbox answers 200 (HTML page and JSON), so the paths above are the real ones', async () => {
    expect((await probe(development, 'GET', '/dev/mailbox')).status).toBe(200);
    const json = await probe(development, 'GET', '/dev/mailbox.json');
    expect(json.status).toBe(200);
    expect(JSON.parse(json.text)).toHaveProperty('messages');
  });
  it.each(POST_ROUTES)('development: POST %s exists (it asks for a session instead of answering not found)', async (path) => {
    const res = await probe(development, 'POST', path);
    expect(res.status).not.toBe(404);
  });
});
