#!/usr/bin/env bash
# One-command local setup: from a fresh clone to web (3000) and api (4000) running.
# Follows docs/setup/end-to-end-setup.md section 3. Safe to run again: it never overwrites a value
# already in .env, never touches existing data, and only sets demo passwords right after a fresh seed.
#
#   bash scripts/setup-local.sh              set everything up, then run `npm run dev`
#   bash scripts/setup-local.sh --no-dev     set everything up and stop
#   bash scripts/setup-local.sh --reinstall  run `npm ci` even when node_modules exists
#
# Local only: it refuses to run when DATABASE_URL points anywhere but this machine, or when
# APP_ENV is not development.
set -euo pipefail

DEMO_PASSWORD="counter-2026" # published local-only demo password (README, docs/setup/api.md)
SEEDED_USERS=("Sanjay Seth" "Rajesh Verma" "Deepak Rao" "Vijay Kumar" "Mahesh Soni" "Lakshmi Devi")

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'Error: %s\n' "$*" >&2; exit 1; }

# env_get KEY: the value of KEY in .env, empty when absent.
env_get() { grep -E "^$1=" .env 2>/dev/null | head -n1 | cut -d= -f2- || true; }

# env_set_if_empty KEY VALUE: writes KEY=VALUE only when KEY is absent or empty in .env.
env_set_if_empty() {
  local key=$1 value=$2
  if [[ -n "$(env_get "$key")" ]]; then return 0; fi
  if grep -qE "^$key=" .env; then
    awk -v k="$key" -v v="$value" 'BEGIN{FS=OFS="="} $1==k {print k "=" v; next} {print}' .env > .env.tmp && mv .env.tmp .env
  else
    printf '%s=%s\n' "$key" "$value" >> .env
  fi
  echo "  set $key"
}

check_tools() {
  say "Checking tools"
  command -v node >/dev/null || die "node is not installed (need 22.18 or newer)"
  command -v npm >/dev/null || die "npm is not installed"
  command -v docker >/dev/null || die "docker is not installed"
  command -v openssl >/dev/null || die "openssl is not installed"
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>22||(a===22&&b>=18)?0:1)' \
    || die "Node $(node -v) is too old; need 22.18 or newer"
  docker compose version >/dev/null 2>&1 || die "the docker compose plugin is not available"
  echo "  node $(node -v), npm $(npm -v)"
}

ensure_docker() {
  say "Checking the Docker runtime"
  if docker info >/dev/null 2>&1; then echo "  docker is running"; return 0; fi
  if command -v colima >/dev/null; then
    echo "  starting Colima"
    colima start
    docker info >/dev/null 2>&1 || die "docker is still not reachable after colima start"
  else
    die "docker is not running; start Docker Desktop or your runtime and run this again"
  fi
}

install_deps() {
  say "Installing dependencies"
  if [[ ! -d node_modules || "${REINSTALL:-0}" == 1 ]]; then npm ci; else echo "  node_modules exists (use --reinstall to run npm ci)"; fi
}

prepare_env() {
  say "Preparing .env"
  [[ -f .env ]] || { cp .env.example .env; echo "  created .env from .env.example"; }
  local app_env db_url
  app_env=$(env_get APP_ENV)
  [[ -z "$app_env" || "$app_env" == development ]] || die ".env has APP_ENV=$app_env; this script is for development only"
  db_url=$(env_get DATABASE_URL)
  if [[ -n "$db_url" && ! "$db_url" =~ @(localhost|127\.0\.0\.1)[:/] ]]; then
    die "DATABASE_URL in .env does not point at this machine; refusing to create, migrate or seed it"
  fi
  env_set_if_empty APP_ENV development
  env_set_if_empty APP_URL http://localhost:3000
  env_set_if_empty SESSION_SECRET "$(openssl rand -hex 32)"
  env_set_if_empty DATABASE_URL postgres://postgres:postgres@localhost:5432/goldsmith_dev
  env_set_if_empty APP_DATABASE_URL postgres://goldsmith_app:localapp@localhost:5432/goldsmith_dev
  env_set_if_empty TEST_DATABASE_URL postgres://postgres:postgres@localhost:5432/goldsmith_test
  env_set_if_empty STORAGE_ENDPOINT http://localhost:8333
  env_set_if_empty STORAGE_BUCKET goldsmith-files
  env_set_if_empty STORAGE_ACCESS_KEY_ID goldsmith-local
  env_set_if_empty STORAGE_SECRET_ACCESS_KEY goldsmith-local-only
}

start_services() {
  say "Starting PostgreSQL and the object store"
  npm run db:up
  npm run storage:up
}

prepare_data() {
  say "Creating databases, the app login and buckets"
  npm run db:create
  npm run storage:create
  say "Applying migrations"
  npm run db:migrate
  say "Loading demo data"
  local out
  if out=$(npm run db:seed 2>&1); then
    echo "$out" | tail -n 12
    say "Setting the demo password for the seeded users"
    for user in "${SEEDED_USERS[@]}"; do npm run --silent db:dev-password -- "$user" "$DEMO_PASSWORD"; done
  elif grep -q "already has a shop" <<<"$out"; then
    echo "  database already has data; seed skipped and passwords left as they are"
  else
    echo "$out" >&2
    die "db:seed failed"
  fi
}

run_dev() {
  local api_port web_port
  api_port=$(env_get API_PORT); api_port=${api_port:-4000}
  web_port=$(env_get WEB_PORT); web_port=${web_port:-3000}
  say "Starting web and api"
  npm run dev &
  local pid=$!
  trap 'kill "$pid" 2>/dev/null || true' INT TERM
  local i
  for i in $(seq 1 60); do
    if curl -sf "http://localhost:${api_port}/health" >/dev/null 2>&1; then
      cat <<EOF

Everything is up.
  Web:  http://localhost:${web_port}
  Api:  http://localhost:${api_port}/health
  Sign in with phone 98410 33333 (owner Sanjay Seth) and password ${DEMO_PASSWORD}
  (fresh seed only; other users and phones: docs/setup/end-to-end-setup.md section 3.7)
  Ctrl+C stops web and api; the Docker services keep running (npm run db:down stops the database).
EOF
      wait "$pid"
      return $?
    fi
    kill -0 "$pid" 2>/dev/null || die "npm run dev stopped; see the output above"
    sleep 1
  done
  die "the api did not answer on /health within 60 seconds"
}

main() {
  local run=1
  for arg in "$@"; do
    case "$arg" in
      --no-dev) run=0 ;;
      --reinstall) REINSTALL=1 ;;
      -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
      *) die "unknown option $arg" ;;
    esac
  done
  cd "$(dirname "${BASH_SOURCE[0]}")/.."
  check_tools
  ensure_docker
  install_deps
  prepare_env
  start_services
  prepare_data
  if [[ $run == 1 ]]; then
    run_dev
  else
    say "Setup finished. Start the product with: npm run dev"
  fi
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main "$@"; fi
