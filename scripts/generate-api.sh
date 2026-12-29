#!/usr/bin/env bash
# Regenerate the Angular API client from the backend's OpenAPI schema.
set -euo pipefail

cd "$(dirname "${BASH_SOURCE[0]}")/.."
. scripts/env.sh

(cd backend && uv run --quiet python -c \
  'import json; from app.main import app; print(json.dumps(app.openapi(), indent=2))') \
  >frontend/openapi.json
cd frontend
rm -rf src/app/core/api
npx --no-install ng-openapi-gen --input openapi.json --output src/app/core/api \
  --indexFile false --silent true
