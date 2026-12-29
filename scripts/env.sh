# Source this: puts the pinned tools on PATH and checks that they are there.
tools_bin=${TRUSTLENS_TOOLS_DIR:-$HOME/.local/share/trustlens/tools}/bin
[[ -d $tools_bin ]] && PATH=$tools_bin:$PATH
export PATH NG_CLI_ANALYTICS=false

for tool in node uv; do
  if ! command -v "$tool" >/dev/null; then
    echo "$tool not found. Run ./infra/wsl/install-tools.sh" >&2
    return 1
  fi
done

# Create a local database if nothing answers to that name.
ensure_database() {
  psql --dbname="$1" --no-password --command='' >/dev/null 2>&1 && return 0
  createdb --no-password "$1" && return 0
  echo "Could not create database '$1'. See 'Prerequisites' in README.md." >&2
  return 1
}
