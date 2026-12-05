/**
 * EP-40-S13: a required suite that is skipped counts as failed. Locally the database and storage
 * tests skip when their variable is unset; in CI (the CI variable is set) the global setup stops
 * the run instead. Kept apart from global-setup.ts so a test can call it without a database.
 */
export function requireInCi(variable: string, env: Record<string, string | undefined> = process.env): void {
  if (env.CI) throw new Error(`${variable} is required in CI`);
}
