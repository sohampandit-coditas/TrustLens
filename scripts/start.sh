#!/usr/bin/env bash
# Build and start TrustLens the way it is deployed. See README.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/env.sh
port=${PORT:-8000}

uv sync --frozen --no-dev --project backend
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

echo
echo "TrustLens: http://localhost:$port  (Ctrl+C to stop)"
cd backend
exec uv run --no-sync uvicorn app.main:app --host 127.0.0.1 --port "$port" --no-access-log
