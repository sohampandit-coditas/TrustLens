#!/usr/bin/env bash
# Build and start TrustLens the way it is deployed. See README.md.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/env.sh
port=${PORT:-8000}

uv sync --frozen --no-dev --project backend
(cd frontend && npm ci --no-fund --no-audit && npm run build)
[[ -n ${DATABASE_URL:-} ]] || ensure_database trustlens

echo
echo "TrustLens: http://localhost:$port  (Ctrl+C to stop)"
cd backend
exec uv run --no-sync uvicorn app.main:app --host 127.0.0.1 --port "$port"
