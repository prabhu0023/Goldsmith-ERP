#!/usr/bin/env bash
# Frontend terminal: runs the web dev server in the foreground so its logs show in this terminal.
# It proxies /api to the api, so start the backend first (bash scripts/run-backend.sh).
# Ctrl+C stops the web server.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

api_port=$(grep -E '^API_PORT=' .env 2>/dev/null | head -n1 | cut -d= -f2- || true)
api_port=${API_PORT:-${api_port:-4000}}
web_port=$(grep -E '^WEB_PORT=' .env 2>/dev/null | head -n1 | cut -d= -f2- || true)
web_port=${WEB_PORT:-${web_port:-3000}}

if lsof -nP -iTCP:"$web_port" -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Error: port $web_port is already in use (is 'npm run dev' or another web server running?)" >&2
  exit 1
fi
if ! curl -sf -m 2 "http://localhost:${api_port}/health" >/dev/null 2>&1; then
  echo "Warning: the api does not answer on port ${api_port}; start it in another terminal: bash scripts/run-backend.sh" >&2
fi
echo "==> Starting the web app on http://localhost:${web_port} (logs below; Ctrl+C to stop)"
exec npm run dev -w @goldsmith/web
