#!/usr/bin/env bash
# Build and start TrustLens the way it is deployed. See README.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/env.sh
port=${PORT:-8000}

uv sync --frozen --no-dev --project backend
uv sync --frozen --no-dev --project runner
(cd frontend && npm ci --no-fund --no-audit && npm run build)
[[ -n ${DATABASE_URL:-} ]] || ensure_database trustlens
(cd backend && uv run --no-sync alembic upgrade head)

# Without a registered Coditas client, allow the password-less test sign-in. The app
# refuses to start with it on any address that is not this machine.
# Defaults apply only to names that neither the environment nor backend/.env sets.
default() {
  [[ -n ${!1:-} ]] || grep -qs "^$1=" backend/.env || export "$1=$2"
}
default PUBLIC_URL "http://localhost:$port"
if [[ -z ${POTATO_CLIENT_ID:-} ]] && ! grep -qs '^POTATO_CLIENT_ID=' backend/.env; then
  default TEST_SIGN_IN true
  default OWNER_EMAILS owner@coditas.com
fi

# One token shared by the backend and the scanner. It is made once and kept.
if [[ -z ${RUNNER_TOKEN:-} ]]; then
  token_file=$HOME/.local/share/trustlens/runner-token
  [[ -s $token_file ]] || (umask 077 && mkdir -p "${token_file%/*}" &&
    python3 -c 'import secrets; print(secrets.token_urlsafe(32))' >"$token_file")
  RUNNER_TOKEN=$(<"$token_file")
fi
export RUNNER_TOKEN

# The scanner is its own process. It starts with an empty environment, so it cannot hold the
# database address, the session secret or any key.
env -i HOME="$HOME" PATH=/usr/local/bin:/usr/bin:/bin \
  XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}" \
  RUNNER_TOKEN="$RUNNER_TOKEN" BACKEND_URL="http://localhost:$port" \
  runner/.venv/bin/python -m runner.client.main &
scanner=$!
# The worker turns scanner results into reports.
(cd backend && exec uv run --no-sync python -m app.worker) &
worker=$!
trap 'kill "$scanner" "$worker" 2>/dev/null || true' EXIT

echo
echo "TrustLens: http://localhost:$port  (Ctrl+C to stop)"
cd backend
uv run --no-sync uvicorn app.main:app --host 127.0.0.1 --port "$port" --no-access-log
