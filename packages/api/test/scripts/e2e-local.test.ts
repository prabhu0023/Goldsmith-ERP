/**
 * The local end-to-end runner (EP-40-S12): the pure parts of scripts/e2e-local.mjs, and its
 * refusals. Nothing is started here: a refused run exits before it touches a database or a server.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../../../../scripts/e2e-local.mjs', import.meta.url));

interface Runner {
  lanePorts: (lane: string) => { api: number; web: number };
  refusalFor: (env: Record<string, string | undefined>) => string | null;
  laneDatabaseName: (url: string, lane: string) => string;
}
const runner = (await import(pathToFileURL(SCRIPT).href)) as Runner;

describe('e2e:local lane ports (same rule as the api and vite)', () => {
  it('gives api 4000 + n and web 3000 + n in lane n', () => {
    expect(runner.lanePorts('a')).toEqual({ api: 4001, web: 3001 });
    expect(runner.lanePorts('b')).toEqual({ api: 4002, web: 3002 });
    expect(runner.lanePorts('z')).toEqual({ api: 4026, web: 3026 });
  });
  it('names the lane database like packages/api/src/lane.ts', () => {
    expect(runner.laneDatabaseName('postgres://postgres:postgres@localhost:5432/goldsmith_dev', 'a')).toBe('goldsmith_dev_a');
    expect(runner.laneDatabaseName('postgres://postgres:postgres@localhost:5432/goldsmith_dev_a', 'a')).toBe('goldsmith_dev_a');
  });
});

describe('e2e:local refusals', () => {
  it('refuses without LANE, with a bad LANE, and when APP_ENV is not development', () => {
    expect(runner.refusalFor({ APP_ENV: 'development' })).toMatch(/Set LANE/);
    expect(runner.refusalFor({ LANE: '  ', APP_ENV: 'development' })).toMatch(/Set LANE/);
    expect(runner.refusalFor({ LANE: 'A', APP_ENV: 'development' })).toMatch(/one lower-case letter/);
    expect(runner.refusalFor({ LANE: 'ab', APP_ENV: 'development' })).toMatch(/one lower-case letter/);
    expect(runner.refusalFor({ LANE: 'a' })).toMatch(/APP_ENV must be development/);
    expect(runner.refusalFor({ LANE: 'a', APP_ENV: 'staging' })).toMatch(/APP_ENV must be development/);
    expect(runner.refusalFor({ LANE: 'a', APP_ENV: 'production' })).toMatch(/APP_ENV must be development/);
  });
  it('lets lane a in development go ahead', () => {
    expect(runner.refusalFor({ LANE: 'a', APP_ENV: 'development' })).toBeNull();
  });
  it('the command exits 2 and names the reason when LANE is not set, before it starts anything', () => {
    const { LANE: _lane, ...rest } = process.env;
    const env = { ...rest, APP_ENV: 'development' };
    const run = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/e2e:local refused: Set LANE/);
    expect(run.stdout).not.toMatch(/will be reset/);
  });
  it('the command exits 2 when APP_ENV is not development, before it starts anything', () => {
    const run = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { ...process.env, LANE: 'a', APP_ENV: 'staging' } });
    expect(run.status).toBe(2);
    expect(run.stderr).toMatch(/APP_ENV must be development/);
    expect(run.stdout).not.toMatch(/will be reset/);
  });
});
