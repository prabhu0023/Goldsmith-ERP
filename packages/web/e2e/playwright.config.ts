import { defineConfig } from '@playwright/test';
/**
 * The end-to-end suite (EP-40-S12). `LANE=a npm run e2e:local` at the repo root resets the lane's
 * development database, starts the lane's servers and runs this; the specs read the two base URLs
 * from the environment, so the same specs can later run against a staging URL (FU-EP40-01).
 * One worker: the specs share one database and some depend on what an earlier spec left.
 */
const lane = process.env.LANE?.trim();
const offset = lane && /^[a-z]$/.test(lane) ? lane.charCodeAt(0) - 'a'.charCodeAt(0) + 1 : 0;
export const WEB_URL = process.env.E2E_WEB_URL ?? `http://127.0.0.1:${3000 + offset}`;
export const API_URL = process.env.E2E_API_URL ?? `http://127.0.0.1:${4000 + offset}`;
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.e2e.ts',
  outputDir: '../../../test-results/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  use: {
    baseURL: WEB_URL,
    channel: 'chrome',
    headless: true,
    screenshot: 'only-on-failure',
    trace: 'off',
  },
});
