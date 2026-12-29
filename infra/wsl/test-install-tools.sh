#!/usr/bin/env bash
# Offline test: a wrong digest is refused, a right one installs.
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

printf '#!/bin/sh\necho fake\n' >"$work/fake"
good=$(sha256sum "$work/fake" | cut -d' ' -f1)
bad=$(printf '%064d' 0)

run() {
  echo "fake 1.0 bin $1 file://$work/fake" >"$work/tools.lock"
  TRUSTLENS_TOOLS_DIR=$work/tools TRUSTLENS_TOOLS_LOCK=$work/tools.lock \
    "$here/install-tools.sh" fake >"$work/log" 2>&1
}

if run "$bad"; then
  echo "FAIL: a wrong digest was accepted" >&2
  exit 1
fi
grep -q "does not match" "$work/log"
[[ ! -e $work/tools/fake && ! -e $work/tools/bin/fake ]]
[[ -z $(find "$work/tools" -name '.staging.*') ]]

run "$good"
[[ $("$work/tools/bin/fake") == fake ]]

echo "installer: wrong digest refused, right digest installed"
