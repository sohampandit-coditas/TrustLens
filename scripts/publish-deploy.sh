#!/usr/bin/env bash
# Commit each deploy tree on its own branch and push it to origin. Used by CI only.
# Usage: publish-deploy.sh <folder written by build-deploy.sh>
set -euo pipefail

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
trees=$(cd "${1:?usage: publish-deploy.sh <folder>}" && pwd)
commit=$(git -C "$root" rev-parse --short HEAD)
work=$(mktemp -d)
trap 'for d in "$work"/*/; do git -C "$root" worktree remove --force "$d" 2>/dev/null || true; done; rm -rf "$work"' EXIT

for branch in trustlens trustlens-scanner; do
  dir=$work/$branch
  # ls-remote exits 2 when the branch is absent. Any other failure must stop the script.
  status=0
  git -C "$root" ls-remote --exit-code --heads origin "refs/heads/$branch" >/dev/null || status=$?
  case $status in
    0)
      git -C "$root" fetch --quiet origin "refs/heads/$branch"
      git -C "$root" worktree add --quiet --detach "$dir" FETCH_HEAD
      git -C "$dir" rm -rq --ignore-unmatch .
      ;;
    2)
      git -C "$root" worktree add --quiet --orphan -b "publish/$branch-$$" "$dir"
      ;;
    *) exit "$status" ;;
  esac

  cp -r "$trees/$branch/." "$dir/"
  # --force: the built frontend is inside a folder that .gitignore would skip.
  git -C "$dir" add --all --force
  if git -C "$dir" diff --cached --quiet; then
    echo "$branch: unchanged"
    continue
  fi
  git -C "$dir" commit --quiet -m "Deploy tree for $commit"
  git -C "$dir" push --quiet origin "HEAD:refs/heads/$branch"
  echo "$branch: published"
done
