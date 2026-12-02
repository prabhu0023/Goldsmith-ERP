/**
 * One writer of pieces.status (EP-22-S2 AC5), checked in CI by the Test job: no file of the api
 * outside src/stock/ updates a piece's status. Inserting a new piece (saveTag's draft, the seed)
 * is allowed; every later move goes through updatePieceState. The scan fails naming `file:line`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const API_ROOT = fileURLToPath(new URL('../..', import.meta.url));
const STOCK_DIR = 'src/stock/';
/** `update pieces set …status =` within one SQL text (up to the closing quote or statement end). */
const STATUS_WRITE = /\bupdate\s+pieces\s+set\b[^;`'"]*?(?<![\w.])status\s*=/gi;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|mjs|js)$/.test(entry.name) ? [path] : [];
  });
}

/** Every status write in `text`, as `file:line`. */
function statusWrites(file: string, text: string): string[] {
  return [...text.matchAll(STATUS_WRITE)].map((m) => `${file}:${text.slice(0, m.index).split('\n').length}`);
}

describe('pieces.status has one writer (EP-22-S2 AC5)', () => {
  it('S2 AC5: no module outside src/stock/ writes pieces.status', () => {
    const found = sourceFiles(join(API_ROOT, 'src')).flatMap((path) => {
      const file = relative(API_ROOT, path).split(sep).join('/');
      return file.startsWith(STOCK_DIR) ? [] : statusWrites(file, readFileSync(path, 'utf8'));
    });
    expect(found).toEqual([]);
    // The transition module itself is found by the same scan.
    const own = readFileSync(join(API_ROOT, 'src/stock/update-piece-state.ts'), 'utf8');
    expect(statusWrites('src/stock/update-piece-state.ts', own)).toHaveLength(1);
  });

  it('S2 AC5: the scan names file and line, across lines, and ignores prev_status and other tables', () => {
    const text = [
      "await q('select 1');",
      'await q(`update pieces',
      '   set note = $3, status = $4 where id = $1`);',
      "await q('update pieces set prev_status = null where id = $1');",
      "await q('update parcels set status = $2 where id = $1');",
      "await q('update pieces set retag_reason = $2 where id = $1'); const status = 1;",
    ].join('\n');
    expect(statusWrites('src/x.ts', text)).toEqual(['src/x.ts:2']);
  });
});
