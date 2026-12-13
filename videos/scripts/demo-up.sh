#!/usr/bin/env bash
# Starts a private demo copy of the app on lane "v" (web 3022, api 4022, database goldsmith_dev_v),
# resets that database to the seed data and gives the staff user and the owner user a password.
# It never touches the default lane (3000/4000, goldsmith_dev). Needs Postgres up (`npm run db:up`).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
export LANE=v
# Sign-in limits are raised for this throwaway server only, because the recorder signs in once per clip.
export AUTH_SIGN_IN_PER_PHONE=1000 AUTH_SIGN_IN_PER_DEVICE=1000
PASSWORD="${JGD_STAFF_PASSWORD:-demo-counter-2026}"
OWNER_PASSWORD="${JGD_OWNER_PASSWORD:-demo-owner-2026}"
STATE="${TMPDIR:-/tmp}/jgd-demo"; mkdir -p "$STATE"
"$(dirname "$0")/demo-down.sh" >/dev/null 2>&1 || true
cd "$ROOT"
npm run db:create >/dev/null
npm run db:reset >/dev/null
npm run db:seed >/dev/null
npm run db:dev-password -- "Rajesh Verma" "$PASSWORD" >/dev/null
npm run db:dev-password -- "Sanjay Seth" "$OWNER_PASSWORD" >/dev/null
(cd packages/api && nohup node --conditions=@goldsmith/source --env-file-if-exists=../../.env --import tsx src/index.ts </dev/null >"$STATE/api.log" 2>&1 & echo $! >"$STATE/api.pid")
(cd packages/web && nohup node ../../node_modules/vite/bin/vite.js --host=127.0.0.1 --strictPort </dev/null >"$STATE/web.log" 2>&1 & echo $! >"$STATE/web.pid")
for i in $(seq 1 60); do
  curl -fs http://localhost:4022/health >/dev/null 2>&1 && curl -fs -o /dev/null http://127.0.0.1:3022/ && { echo "Demo up: web http://127.0.0.1:3022 api http://127.0.0.1:4022"; exit 0; }
  sleep 1
done
echo "Demo did not start; see $STATE/*.log" >&2; exit 1
