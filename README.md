# TrustLens

A multi-agent security analysis platform. You upload a codebase or an AI-agent system, specialised agents investigate and challenge each other's findings, and TrustLens reports what the evidence supports.

**State: phase 0 (foundations).** The app starts and reports whether its API and database are reachable. It has no sign-in, upload or analysis yet. See [the roadmap](docs/roadmap.md).

## Run it locally

Everything runs inside WSL (Ubuntu). Keep the repository on the Linux disk, for example `~/projects/TrustLens`, not under `/mnt/c`.

### 1. Prerequisites (once per machine)

`git`, `curl`, `tar` and `xz`, plus PostgreSQL 16. Ubuntu releases that ship a newer PostgreSQL need the [PostgreSQL apt repository](https://www.postgresql.org/download/linux/ubuntu/) first.

```bash
sudo apt install git curl xz-utils postgresql-16
```

Create a database role for your Linux user. The app connects over the local socket, so there is no database password.

```bash
sudo -u postgres createuser --createdb "$USER"
```

### 2. Get the code and tools

```bash
git clone <repository> TrustLens
cd TrustLens
./infra/wsl/install-tools.sh
```

The installer downloads Node, uv and the scanners at pinned versions into `~/.local/share/trustlens/tools`, about 600 MB, and refuses any file whose SHA-256 differs from the one in [tools.lock](infra/wsl/tools.lock). It needs no root and leaves your own tools alone. Details are in [infra/wsl](infra/wsl/README.md).

### 3. Start

```bash
./scripts/start.sh
```

This installs locked dependencies, builds the frontend for production, creates the `trustlens` database if it is missing, and serves the whole app. Open **http://localhost:8000** in your Windows browser. Stop it with Ctrl+C.

Use `PORT=8080 ./scripts/start.sh` if 8000 is taken.

### 4. Check

```bash
./scripts/check.sh
```

Runs lint, format, type checks and tests for every part, using a `trustlens_test` database that it creates if missing. CI calls the same script. To run one part, pass `backend`, `runner`, `frontend` or `repo`.

## Layout

| Path | Contents |
|---|---|
| [backend/](backend/README.md) | FastAPI app. It also serves the built frontend |
| [frontend/](frontend/README.md) | Angular app |
| `runner/` | The scanner app. For now only its health endpoint |
| `rules/` | Our Opengrep rules (phase 4) |
| `evals/` | Labelled corpus and model comparison (phase 5) |
| [infra/wsl/](infra/wsl/README.md) | Pinned tool installer |
| [deploy/](deploy/README.md) | `lab.yml` for each Coditas Lab app and how the deploy branches are built |
| `scripts/` | Start, check, deploy-tree and notices scripts |
| [docs/](docs/roadmap.md), [DESIGN.md](DESIGN.md) | Plan, architecture, security model and design system |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Licences of everything we depend on |

## Deployment

Nothing is deployed. A phase is run and approved locally before any deployment is considered ([the rule](docs/roadmap.md)).
