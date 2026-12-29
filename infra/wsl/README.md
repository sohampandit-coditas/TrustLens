# Pinned tools

`install-tools.sh` installs every program TrustLens needs that is not a project dependency. It runs without root.

```bash
./infra/wsl/install-tools.sh            # everything
./infra/wsl/install-tools.sh node uv    # only these
```

Files go to `$TRUSTLENS_TOOLS_DIR`, by default `~/.local/share/trustlens/tools`, with links in its `bin/` folder. Nothing outside that folder is changed.

## How a download is verified

[tools.lock](tools.lock) has one line per tool: name, version, kind, SHA-256 and URL. The installer downloads into a temporary folder, compares the digest, and only then unpacks. A mismatch stops the install and nothing from that file is kept.

`bandit` and `ruff` are Python packages. They are installed from [python-tools/uv.lock](python-tools/uv.lock), and uv checks the hash of every file against it.

## Updating a tool

1. Read the release notes and check the project for security advisories.
2. Take the SHA-256 from the project's published checksums and compare it with the digest GitHub shows for the asset.
3. Change the line in `tools.lock`, run the installer, then `. scripts/env.sh`, `python3 scripts/notices.py` and `./scripts/check.sh repo`.

`test-install-tools.sh` proves that a wrong digest is refused. It runs offline as part of `check.sh repo`.
