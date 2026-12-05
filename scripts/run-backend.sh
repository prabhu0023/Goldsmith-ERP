#!/usr/bin/env bash
# Backend terminal: makes sure PostgreSQL and the object store are up and the database is migrated,
# then runs the api in the foreground so its logs show in this terminal. Ctrl+C stops the api.
# Run `bash scripts/setup-local.sh --no-dev` once first (creates .env, databases, demo data).
#
#   Terminal 1:  bash scripts/run-backend.sh
#   Terminal 2:  bash scripts/run-frontend.sh
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

[[ -f .env ]] || { echo "Error: .env is missing; run: bash scripts/setup-local.sh --no-dev" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Error: Docker is not running (macOS: colima start)" >&2; exit 1; }

port=$(grep -E '^API_PORT=' .env | head -n1 | cut -d= -f2- || true)
port=${API_PORT:-${port:-4000}}
if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Error: port $port is already in use (is 'npm run dev' or another api running?)" >&2
  exit 1
fi

echo "==> Starting PostgreSQL and the object store"
npm run --silent db:up
npm run --silent storage:up
echo "==> Applying pending migrations"
npm run --silent db:migrate
echo "==> Starting the api on http://localhost:$port (logs below; Ctrl+C to stop)"
exec npm run dev -w @goldsmith/api
