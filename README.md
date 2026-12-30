# TrustLens

A multi-agent security analysis platform. You give it a public GitHub repository (or, on a private installation, a ZIP of a codebase or AI-agent system), specialised agents investigate and challenge each other's findings, and TrustLens reports what the evidence supports.

**State: in progress.** You sign in and type the name of a public GitHub repository. A separate scanner process unpacks the code in a sandbox and runs security scanners over it, without installing or running it. If the repository has an approved open-source licence, AI agents then double-check the findings. You read the report in the app or download it as Markdown, and you can talk about it. The code is deleted once the report is ready. See [the roadmap](docs/roadmap.md).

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

The installer downloads Node, uv and the scanners at pinned versions into `~/.local/share/trustlens/tools`, about 800 MB, and refuses any file whose SHA-256 differs from the one in [tools.lock](infra/wsl/tools.lock). It needs no root and leaves your own tools alone. Details are in [infra/wsl](infra/wsl/README.md).

### 3. Start

```bash
./scripts/start.sh
```

This installs locked dependencies, builds the frontend for production, creates the `trustlens` database if it is missing, and serves the whole app. Open **http://localhost:8000** in your Windows browser. Stop it with Ctrl+C.

`start.sh` also starts the scanner in the background, with an empty environment and only the runner token. Uploads and snapshots go to `~/.local/share/trustlens/data`.

Use `PORT=8080 ./scripts/start.sh` if 8000 is taken. `PROFILE=private ./scripts/start.sh` starts the installation that takes ZIP uploads instead of GitHub repositories.

### Adding code

Open **Projects**, create a project, choose **Add code**, type a repository such as `OWASP/NodeGoat` and choose **Add and read**. Any public repository is accepted. Nothing in the code is installed, built or run.

### Signing in locally

Real Coditas sign-in needs a registered Potato client (below). Until then `start.sh` turns on a **local test sign-in**: type any `@coditas.com` address, no password. `owner@coditas.com` is the owner; anyone else can sign in but cannot create projects until the owner creates an invite link for them on the People screen. The app refuses to start with test sign-in on any address that is not this machine, or on Coditas Lab.

### Coditas sign-in

Register a Potato client with:

| Setting | Value |
|---|---|
| Redirect URI for the Lab | `https://trustlens.coditas.net/api/v1/auth/callback` |
| Redirect URI for local use | `http://localhost:8000/api/v1/auth/callback` |
| Scopes | `openid email profile` |
| Client authentication | `client_secret_basic` |

Put the two values it gives you in `backend/.env` (never committed) as `POTATO_CLIENT_ID` and `POTATO_CLIENT_SECRET`, with your own address in `OWNER_EMAILS`.

### 4. Check

```bash
./scripts/check.sh
```

Runs lint, format, type checks and tests for every part, using `trustlens_test` and `trustlens_e2e` databases that it creates. CI calls the same script. To run one part, pass `backend`, `runner`, `frontend`, `e2e` or `repo`.

The `e2e` part drives a real browser, which needs some system libraries once:

```bash
sudo apt install libnss3 libnspr4 libasound2t64 libatk1.0-0t64 libatk-bridge2.0-0t64 libatspi2.0-0t64 libcups2t64 libgbm1 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libpango-1.0-0 libcairo2 fonts-liberation
```

## Layout

| Path | Contents |
|---|---|
| [backend/](backend/README.md) | FastAPI app. It also serves the built frontend |
| [frontend/](frontend/README.md) | Angular app |
| `runner/` | The scanner app: sandbox, extractor, inventory and its client |
| `rules/` | Our Opengrep rules (phase 4) |
| `evals/` | Labelled corpus and model comparison (phase 5) |
| [infra/wsl/](infra/wsl/README.md) | Pinned tool installer |
| [deploy/](deploy/README.md) | `lab.yml` for each Coditas Lab app and how the deploy branches are built |
| `scripts/` | Start, check, deploy-tree and notices scripts |
| [docs/](docs/roadmap.md), [DESIGN.md](DESIGN.md) | Plan, architecture, security model and design system |
| [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) | Licences of everything we depend on |

## Deployment

Nothing is deployed. A phase is run and approved locally before any deployment is considered ([the rule](docs/roadmap.md)).
