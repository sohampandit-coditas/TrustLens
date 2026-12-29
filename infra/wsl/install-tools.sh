#!/usr/bin/env bash
# Install the tools pinned in tools.lock, plus bandit and ruff, without root.
# Usage: install-tools.sh [name...]   (no names: everything)
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tools_dir=${TRUSTLENS_TOOLS_DIR:-$HOME/.local/share/trustlens/tools}
lock=${TRUSTLENS_TOOLS_LOCK:-$here/tools.lock}
bin_dir=$tools_dir/bin
staging=

trap '[[ -n $staging ]] && rm -rf "$staging"' EXIT

fail() {
  echo "install-tools: $*" >&2
  exit 1
}

[[ $(uname -sm) == "Linux x86_64" ]] || fail "only Linux x86_64 is supported"
mkdir -p "$bin_dir"

install_tool() {
  local name=$1 version=$2 kind=$3 sha256=$4 url=$5
  local target=$tools_dir/$name/$version

  if [[ -d $target ]]; then
    echo "$name $version: already installed"
  else
    staging=$(mktemp -d "$tools_dir/.staging.XXXXXX")
    echo "$name $version: downloading"
    curl --fail --silent --show-error --location --retry 3 --proto '=https,file' \
      --output "$staging/download" "$url" || fail "$name: download failed"
    echo "$sha256  $staging/download" | sha256sum --check --status ||
      fail "$name: SHA-256 of $url does not match tools.lock. Nothing was installed."

    mkdir -p "$staging/root/bin"
    case $kind in
      bin) install -m 755 "$staging/download" "$staging/root/bin/$name" ;;
      tar) tar -xf "$staging/download" -C "$staging/root/bin" "$name" ;;
      uv) tar -xf "$staging/download" -C "$staging/root/bin" --strip-components=1 ;;
      node) tar -xf "$staging/download" -C "$staging/root" --strip-components=1 ;;
      *) fail "$name: unknown kind '$kind'" ;;
    esac

    mkdir -p "$tools_dir/$name"
    mv "$staging/root" "$target"
    rm -rf "$staging"
    staging=
    echo "$name $version: installed"
  fi

  local commands=("$name")
  [[ $kind == uv ]] && commands=(uv uvx)
  [[ $kind == node ]] && commands=(node npm npx)
  local command
  for command in "${commands[@]}"; do
    ln -sfn "$target/bin/$command" "$bin_dir/$command"
  done
}

install_python_tools() {
  local uv=$bin_dir/uv
  [[ -x $uv ]] || uv=$(command -v uv) || fail "python-tools needs uv: install it first"
  # An environment whose Python has gone cannot be repaired by syncing it.
  [[ -x $tools_dir/python-tools/bin/python ]] || rm -rf "$tools_dir/python-tools"
  UV_PROJECT_ENVIRONMENT=$tools_dir/python-tools \
    "$uv" sync --frozen --quiet --project "$here/python-tools"
  ln -sfn "$tools_dir/python-tools/bin/bandit" "$bin_dir/bandit"
  ln -sfn "$tools_dir/python-tools/bin/ruff" "$bin_dir/ruff"
  echo "python-tools: installed (bandit, ruff)"
}

wanted=("$@")
selected() {
  ((${#wanted[@]} == 0)) && return 0
  local item
  for item in "${wanted[@]}"; do
    [[ $item == "$1" ]] && return 0
  done
  return 1
}

known=(python-tools)
# The lock is read on fd 3 so that no command in the loop can consume it.
while read -r name version kind sha256 url <&3; do
  [[ -z $name || $name == \#* ]] && continue
  known+=("$name")
  if selected "$name"; then
    install_tool "$name" "$version" "$kind" "$sha256" "$url"
  fi
done 3<"$lock"

for item in "${wanted[@]}"; do
  [[ " ${known[*]} " == *" $item "* ]] || fail "unknown tool '$item'"
done

if selected python-tools; then
  install_python_tools
fi
