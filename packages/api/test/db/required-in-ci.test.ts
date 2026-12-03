import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { requireInCi } from './required-in-ci.js';
describe('EP-40-S13: a skipped required suite is a failure in CI', () => {
  it.each(['TEST_DATABASE_URL', 'STORAGE_ENDPOINT'])('%s missing with CI set stops the run, naming it', (variable) => {
    expect(() => requireInCi(variable, { CI: 'true' })).toThrow(`${variable} is required in CI`);
  });
  it.each([{}, { CI: '' }])('the same gap is only a skip outside CI (%j)', (env) => {
    expect(() => requireInCi('TEST_DATABASE_URL', env)).not.toThrow();
  });
  it('global-setup applies the rule to the database and to the object store', () => {
    const source = readFileSync(new URL('./global-setup.ts', import.meta.url), 'utf8');
    expect(source).toContain("requireInCi('TEST_DATABASE_URL')");
    expect(source).toContain("requireInCi('STORAGE_ENDPOINT')");
    expect(source).not.toMatch(/process\.env\.CI/);
  });
});
