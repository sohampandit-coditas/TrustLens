#!/usr/bin/env bash
# Assemble the contents of the two deploy branches. Needs a built frontend.
# Usage: build-deploy.sh <output folder>
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
out=${1:?usage: build-deploy.sh <output folder>}
frontend=frontend/dist/trustlens

[[ -f $root/$frontend/browser/index.html ]] ||
  { echo "Build the frontend first: cd frontend && npm ci && npm run build" >&2; exit 1; }
[[ ! -e $out || -z $(ls -A "$out") ]] || { echo "$out is not empty" >&2; exit 1; }

# Only files git knows about, so no .env, cache or virtual environment can slip in.
copy_tracked() {
  local target=$1
  shift
  mkdir -p "$target"
  git -C "$root" ls-files -z -- "$@" ':!:*/tests/*' ':!:*.gitkeep' ':!:*README.md' ':!:*.env.example' |
    tar -C "$root" --null --files-from=- -cf - | tar -C "$target" -xf -
  cp "$root/THIRD-PARTY-NOTICES.md" "$target/"
}

web=$out/trustlens
copy_tracked "$web" backend
cp "$root/deploy/trustlens/lab.yml" "$web/"
mkdir -p "$web/$frontend"
cp -r "$root/$frontend/." "$web/$frontend/"

scanner=$out/trustlens-scanner
copy_tracked "$scanner" runner rules infra/wsl
cp "$root/deploy/trustlens-scanner/lab.yml" "$scanner/"

echo "Deploy trees written to $out"
