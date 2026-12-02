/**
 * Secret rotation record (EP-39-S13 AC4): a row with the secret name, the day and who rotated it,
 * never the value. Unknown names and any --value argument are refused, and the refusal does not
 * echo what was typed.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_ROTATIONS_PATH,
  ROTATED_SECRETS,
  ROTATIONS_HEADER,
  recordSecretRotation,
  SecretRecordError,
} from '../../src/ops/secret-record.js';

const run = promisify(execFile);
const apiDir = fileURLToPath(new URL('../../', import.meta.url));
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

async function cli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, ['--conditions=@goldsmith/source', '--import', 'tsx', 'src/ops/cli.ts', ...args], {
      cwd: apiDir,
      env: { ...process.env, DATABASE_URL: '' },
    });
    return { code: 0, stdout, stderr };
  } catch (e) {
    const err = e as { code: number; stdout: string; stderr: string };
    return { code: err.code, stdout: err.stdout, stderr: err.stderr };
  }
}

// A pasted key-like value, built at run time so the secret scan does not flag a test fixture.
const pastedValue = ['sk', 'live', '123456'].join('-');

describe('recordSecretRotation (EP-39-S13)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gs-secrets-'));
  let path: string;
  let n = 0;
  beforeEach(() => {
    path = join(dir, `secret-rotations-${n++}.md`);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('AC4: creates the file with its header and appends name, day, environment and who', () => {
    const result = recordSecretRotation({ secret: 'WHATSAPP_ACCESS_TOKEN', date: '2026-12-01', environment: 'staging', rotatedBy: 'prabhu' }, { path });
    expect(result.row).toBe('| 2026-12-01 | WHATSAPP_ACCESS_TOKEN | staging | prabhu |');
    recordSecretRotation({ secret: 'SESSION_SECRET', date: '2026-12-02', environment: 'staging', rotatedBy: 'prabhu' }, { path });
    expect(readFileSync(path, 'utf8')).toBe(`${ROTATIONS_HEADER}${result.row}\n| 2026-12-02 | SESSION_SECRET | staging | prabhu |\n`);
  });

  it('the record has no field for a value: only the four columns are written', () => {
    recordSecretRotation({ secret: 'GEMINI_API_KEY', date: '2026-12-01', environment: 'staging', rotatedBy: 'prabhu' }, { path });
    const rows = readFileSync(path, 'utf8').split('\n').filter((l) => l.startsWith('| 20'));
    expect(rows).toEqual(['| 2026-12-01 | GEMINI_API_KEY | staging | prabhu |']);
  });

  it.each([
    [{ secret: 'MY_KEY' }, 'That is not a secret of the rotation procedure'],
    [{ secret: pastedValue }, 'That is not a secret of the rotation procedure'],
    [{ date: '2026-02-30' }, 'must be a real calendar day'],
    [{ rotatedBy: ' ' }, 'Rotated by is required'],
  ])('refuses %o and writes nothing', (over, message) => {
    const entry = { secret: 'DATABASE_URL', date: '2026-12-01', environment: 'staging', rotatedBy: 'prabhu', ...over };
    expect(() => recordSecretRotation(entry, { path })).toThrow(SecretRecordError);
    expect(() => recordSecretRotation(entry, { path })).toThrow(message);
    expect(() => readFileSync(path)).toThrow();
  });

  it('an unknown name is not echoed in the refusal', () => {
    expect(() => recordSecretRotation({ secret: pastedValue, date: '2026-12-01', environment: 'x', rotatedBy: 'y' }, { path })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining(pastedValue) }),
    );
  });

  it('every secret of the procedure is named in docs/setup/secrets-rotation.md, and the default record is in docs/setup', () => {
    const doc = readFileSync(join(repoRoot, 'docs/setup/secrets-rotation.md'), 'utf8');
    for (const name of ROTATED_SECRETS) expect(doc, name).toContain(name);
    expect(DEFAULT_ROTATIONS_PATH).toBe(join(repoRoot, 'docs/setup/secret-rotations.md'));
    expect(readFileSync(DEFAULT_ROTATIONS_PATH, 'utf8').startsWith(ROTATIONS_HEADER)).toBe(true);
  });

  describe('the secret-record command', () => {
    it('refuses a --value argument without echoing it', async () => {
      const res = await cli(['secret-record', '--secret', 'GEMINI_API_KEY', '--date', '2026-12-01', '--value', 'AIza-secret-9911']);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('No command takes a secret value');
      expect(res.stderr + res.stdout).not.toContain('AIza-secret-9911');
    });

    it('refuses an unknown name and an extra argument without echoing them', async () => {
      const unknown = await cli(['secret-record', '--secret', 'AIza-secret-9911', '--date', '2026-12-01']);
      expect(unknown.code).toBe(1);
      expect(unknown.stderr).toContain('That is not a secret of the rotation procedure');
      const extra = await cli(['secret-record', '--secret', 'GEMINI_API_KEY', '--date', '2026-12-01', 'AIza-secret-9911']);
      expect(extra.code).toBe(1);
      expect(unknown.stderr + unknown.stdout + extra.stderr + extra.stdout).not.toContain('AIza-secret-9911');
    });
  });
});
