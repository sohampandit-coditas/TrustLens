#!/usr/bin/env bash
# Lint, format, types and tests. CI runs this same script.
# Usage: check.sh [backend|runner|frontend|repo ...]   (no names: all)
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/env.sh

check_python() {
  (
    cd "$1"
    uv sync --frozen
    uv run --no-sync ruff check .
    uv run --no-sync ruff format --check .
    uv run --no-sync ty check
    uv run --no-sync pytest -q
  )
}

check_backend() {
  [[ -n ${TEST_DATABASE_URL:-} ]] || ensure_database trustlens_test
  check_python backend
}

check_runner() {
  check_python runner
}

check_frontend() {
  (
    cd frontend
    npm ci --no-fund --no-audit
    npm run format:check
    npm run lint
    npm run typecheck
    npm test -- --watch=false
    npm run build
  )
}

check_repo() {
  ./infra/wsl/test-install-tools.sh
  uv sync --frozen --quiet --project backend
  uv sync --frozen --quiet --project runner
  uv sync --frozen --quiet --project infra/wsl/python-tools
  uv run --no-sync --project backend ruff check scripts
  uv run --no-sync --project backend ruff format --check scripts
  python3 scripts/notices.py --check
}

parts=("$@")
((${#parts[@]})) || parts=(backend runner frontend repo)
for part in "${parts[@]}"; do
  echo "== $part"
  "check_$part"
done
echo "All checks passed: ${parts[*]}"
