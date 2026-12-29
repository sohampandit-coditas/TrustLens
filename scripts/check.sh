#!/usr/bin/env bash
# Lint, format, types and tests. CI runs this same script.
# Usage: check.sh [backend|runner|frontend|e2e|repo ...]   (no names: all)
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

check_rules() {
  local tmp pair opengrep=${TRUSTLENS_TOOLS_DIR:-$HOME/.local/share/trustlens/tools}/bin/opengrep
  tmp=$(mktemp -d)
  # Opengrep pairs a rule file with the case file of the same name in one folder.
  for pair in python:py javascript:js csharp:cs; do
    cp "rules/${pair%:*}.yaml" "rules/tests/${pair%:*}.${pair#*:}" "$tmp/"
  done
  "$opengrep" test "$tmp"
  rm -rf "$tmp"
}

check_runner() {
  check_rules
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

check_e2e() {
  dropdb --no-password --if-exists --force trustlens_e2e
  createdb --no-password trustlens_e2e
  (
    cd frontend
    npm ci --no-fund --no-audit
    npx playwright install chromium
    npx playwright test
  )
}

check_repo() {
  ./infra/wsl/test-install-tools.sh
  [[ -d frontend/node_modules ]] || (cd frontend && npm ci --no-fund --no-audit)
  uv run --frozen --project backend ruff check scripts
  uv run --frozen --project backend ruff format --check scripts
  python3 scripts/notices.py --check
  ./scripts/generate-api.sh
  (cd frontend && git diff --exit-code -- openapi.json src/app/core/api)
}

parts=("$@")
((${#parts[@]})) || parts=(backend runner frontend e2e repo)
for part in "${parts[@]}"; do
  echo "== $part"
  "check_$part"
done
echo "All checks passed: ${parts[*]}"
