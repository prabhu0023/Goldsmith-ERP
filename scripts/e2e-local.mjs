#!/usr/bin/env node
// One command for the local end-to-end suite (EP-40-S12): `LANE=a npm run e2e:local`.
// It resets the lane's development database, seeds it, starts the lane's api and web dev servers,
// runs the Playwright suite headless in the installed Google Chrome, and stops everything before
// it exits, also on an error and on Ctrl-C. Nothing is left running (one machine, many lanes).
//
// Arguments after `--` go to Playwright, e.g. `npm run e2e:local -- 04-parcel`.
// Needs Postgres (5432) and the object store (8333) up, as for `npm run dev`.
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync } from 'node:fs';
import net from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** The users the suite signs in as, and the one password the runner gives them. */
export const FIXTURE_USERS = ['Sanjay Seth', 'Rajesh Verma', 'Deepak Rao', 'Lakshmi Devi'];
export const FIXTURE_PASSWORD = 'e2e-counter-2026';

const LANE_PATTERN = /^[a-z]$/;
const laneNumber = (lane) => lane.charCodeAt(0) - 'a'.charCodeAt(0) + 1;

/** api 4000 + n and web 3000 + n for lane n (packages/api/src/lane.ts, packages/web/vite.config.ts). */
export function lanePorts(lane) {
  return { api: 4000 + laneNumber(lane), web: 3000 + laneNumber(lane) };
}

/** The sentence that refuses this run, or null when it may go ahead. `env` is the explicit environment. */
export function refusalFor(env) {
  const lane = env.LANE?.trim();
  if (!lane) return 'Set LANE to one lower-case letter, e.g. `LANE=a npm run e2e:local`. The suite resets that lane\'s development database.';
  if (!LANE_PATTERN.test(lane)) return 'LANE must be one lower-case letter, a to z.';
  if (env.APP_ENV?.trim() !== 'development') return `APP_ENV must be development (it is ${env.APP_ENV?.trim() || 'not set'}): the suite resets a database.`;
  return null;
}

/** goldsmith_dev becomes goldsmith_dev_a, as packages/api/src/lane.ts does. */
export function laneDatabaseName(databaseUrl, lane) {
  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.replace(/^\//, ''));
  return name.endsWith(`_${lane}`) ? name : `${name}_${lane}`;
}

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/** True when something accepts connections on the port (127.0.0.1 and ::1 both checked). */
function accepts(port) {
  const tryHost = (host) =>
    new Promise((done) => {
      const socket = net.connect({ port, host });
      socket.once('connect', () => {
        socket.destroy();
        done(true);
      });
      socket.once('error', () => done(false));
    });
  return Promise.all([tryHost('127.0.0.1'), tryHost('::1')]).then((r) => r.some(Boolean));
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function waitUntil(label, check, ms, alive = () => true) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (!alive()) throw new Error(`${label}: the process stopped before it was ready (see test-results/e2e-runner)`);
    if (await check()) return;
    await sleep(250);
  }
  throw new Error(`${label}: not ready after ${Math.round(ms / 1000)} s`);
}

const healthy = (url) => async () => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2000) })).ok;
  } catch {
    return false;
  }
};

function npm(args, env) {
  const run = spawnSync('npm', args, { cwd: root, env, stdio: 'inherit' });
  if (run.status !== 0) throw new Error(`npm ${args.join(' ')} failed (exit ${run.status ?? run.signal})`);
}

async function main() {
  const lane = process.env.LANE?.trim();
  try {
    process.loadEnvFile(join(root, '.env'));
  } catch {
    // No .env: the environment must carry what the servers need.
  }
  const refusal = refusalFor({ ...process.env, LANE: lane });
  if (refusal) {
    console.error(`e2e:local refused: ${refusal}`);
    return 2;
  }
  const ports = lanePorts(lane);
  const env = {
    ...process.env,
    LANE: lane,
    E2E_API_URL: `http://127.0.0.1:${ports.api}`,
    E2E_WEB_URL: `http://127.0.0.1:${ports.web}`,
    E2E_FIXTURE_PASSWORD: FIXTURE_PASSWORD,
  };
  for (const [name, port] of Object.entries(ports)) {
    if (await accepts(port)) {
      console.error(`e2e:local refused: ${name} port ${port} of lane ${lane} is already in use. Stop that server first.`);
      return 2;
    }
  }
  const logs = join(root, 'test-results', 'e2e-runner');
  mkdirSync(logs, { recursive: true });
  console.log(`Lane ${lane}: database ${laneDatabaseName(env.DATABASE_URL ?? 'postgres://localhost/goldsmith_dev', lane)} will be reset`);

  const servers = [];
  let playwright;
  let stopping = false;
  const stopAll = async () => {
    if (stopping) return;
    stopping = true;
    if (playwright && playwright.exitCode === null) playwright.kill('SIGTERM');
    for (const s of servers) {
      try {
        process.kill(-s.child.pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
    const end = Date.now() + 8000;
    while (Date.now() < end && servers.some((s) => s.child.exitCode === null && s.child.signalCode === null)) await sleep(100);
    for (const s of servers) {
      try {
        process.kill(-s.child.pid, 'SIGKILL');
      } catch {
        // Already gone.
      }
    }
    for (const port of Object.values(ports)) {
      await waitUntil(`port ${port} closes`, async () => !(await accepts(port)), 10000);
    }
    console.log(`Stopped the api and web servers; ports ${ports.api} and ${ports.web} are closed.`);
  };
  let signalled = null;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      signalled = signal;
      void stopAll().finally(() => process.exit(signal === 'SIGINT' ? 130 : 143));
    });
  }

  let code = 1;
  try {
    npm(['run', 'db:reset'], env);
    npm(['run', 'db:seed'], env);
    for (const name of FIXTURE_USERS) npm(['run', 'db:dev-password', '--', name, FIXTURE_PASSWORD], env);

    const start = (name, cwd, args) => {
      const out = openSync(join(logs, `${name}.log`), 'w');
      const child = spawn(process.execPath, args, { cwd: join(root, cwd), env, detached: true, stdio: ['ignore', out, out] });
      servers.push({ name, child });
      return child;
    };
    // The api as packages/api/scripts/dev.mjs runs it, without the file watcher.
    const api = start('api', 'packages/api', ['--conditions=@goldsmith/source', '--env-file-if-exists=../../.env', '--import', 'tsx', 'src/index.ts']);
    const web = start('web', 'packages/web', [join(root, 'node_modules/vite/bin/vite.js'), '--host=127.0.0.1', '--strictPort']);
    const running = (child) => () => child.exitCode === null && child.signalCode === null;
    await waitUntil('api /health', healthy(`${env.E2E_API_URL}/health`), 60000, running(api));
    await waitUntil('web', healthy(`${env.E2E_WEB_URL}/`), 60000, running(web));
    console.log(`Servers up: api ${env.E2E_API_URL}, web ${env.E2E_WEB_URL}`);

    const extra = process.argv.slice(2);
    playwright = spawn('npm', ['run', 'e2e', '-w', '@goldsmith/web', ...(extra.length ? ['--', ...extra] : [])], { cwd: root, env, stdio: 'inherit' });
    code = await new Promise((done) => {
      playwright.on('exit', (status, signal) => done(status ?? (signal ? 1 : 0)));
    });
  } catch (error) {
    console.error(`e2e:local failed: ${error instanceof Error ? error.message : String(error)}`);
    code = 1;
  } finally {
    try {
      await stopAll();
    } catch (error) {
      console.error(`e2e:local could not confirm the servers stopped: ${error instanceof Error ? error.message : String(error)}`);
      code = 1;
    }
  }
  return signalled ? 1 : code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`e2e:local failed: ${error instanceof Error ? error.message : String(error)}`);
      process.exit(1);
    },
  );
}
