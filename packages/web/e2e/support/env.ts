/** Where the suite points: the runner (scripts/e2e-local.mjs) sets these for the lane's servers. */
const lane = process.env.LANE?.trim();
const offset = lane && /^[a-z]$/.test(lane) ? lane.charCodeAt(0) - 'a'.charCodeAt(0) + 1 : 0;
export const WEB_URL = process.env.E2E_WEB_URL ?? `http://127.0.0.1:${3000 + offset}`;
export const API_URL = process.env.E2E_API_URL ?? `http://127.0.0.1:${4000 + offset}`;
/** The password the runner gave the fixture users with `db:dev-password`. */
export const FIXTURE_PASSWORD = process.env.E2E_FIXTURE_PASSWORD ?? 'e2e-counter-2026';
