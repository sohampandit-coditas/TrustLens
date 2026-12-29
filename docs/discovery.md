# TrustLens discovery

Status: first-round findings, 2026-12-29. Your answers and later measurements are in [architecture.md](architecture.md), which takes precedence. The P0 limit suggested below was dropped at your request.

## Environment

| Item | Found |
|---|---|
| Existing TrustLens code | None in this workspace or in the home folder (searched 5 levels deep, AppData excluded) |
| Machine | i7-1185G7, 31 GB RAM, Intel Iris Xe only, 83 GB free disk |
| Python | 3.14.7, plus uv 0.13.13 |
| Node / npm / Angular CLI | 24.19.0 / 11.17.0 / 22.1.3 |
| Installed since, in WSL (`~/.local`) | Bandit 1.9.4, Ruff 0.17.8, Gitleaks 8.30.1, Trivy 0.77.0, OSV-Scanner 2.8.1, Syft 1.58.0, Opengrep 2.2.0, Node 22.24.0 |
| Still missing | PostgreSQL 16 (needs your sudo password), Ollama |
| WSL2 | Ubuntu 26.04 with systemd, bubblewrap and `/dev/kvm`; sees 15 GB RAM |

Sandbox test in WSL: a bubblewrap process ran as uid 65534 with no network and no view of `/home`. A systemd scope with memory and task limits was accepted. Enforcement of those limits has not been tested yet.

## Stack check

The backend packages resolve together for Python 3.12: FastAPI 0.170.1, Pydantic 2.14.4, SQLAlchemy 2.1.10, Alembic 1.20.1, LangGraph 1.3.6 with its Postgres checkpointer 3.3.1.

Frontend: Angular 22.3.4, Tailwind 4.3.5, Three.js 0.188.0, Cytoscape.js 3.35.1, Motion 15.0.3 (all MIT), ECharts 6.1.0 (Apache-2.0).

Scanners: Gitleaks (MIT), Trivy, Syft and OSV-Scanner (Apache-2.0). All are actively maintained.

Sarvam's documentation lists `saaras:v4` and `bulbul:v4-flash` as the model IDs. Its REST example caps clips at 30 seconds, which suits push-to-talk. Both are proprietary hosted services. This came from search extracts, so confirm it against the live docs before the voice phase.

## Gaps in the brief

1. **No listed tool analyses JavaScript, TypeScript or C# source for vulnerabilities.** Bandit and Ruff are Python only. Gitleaks, Trivy, OSV-Scanner and Syft cover secrets and dependencies.
2. **Bandit matches patterns and does not trace data flow.** "Reachable from user input" needs a taint engine.
3. **Proposed addition: Opengrep** (LGPL-2.1, run as a separate process) with rules we write ourselves. It closes both gaps with taint tracking inside a single file. Semgrep's own rule packs are ruled out: their licence forbids offering them as a service.
4. **"Reproduced" needs hostile code to run.** The brief requires VM isolation for that and places it in P2. In P0 the status exists in the data model, is never assigned, and the interface says so.

## Main risks

| Risk | Proposed answer |
|---|---|
| Local inference on this laptop is likely too slow for a live multi-agent run (not measured) | One provider interface with three modes: local Ollama, hosted open-weight model, scanners only |
| Hosted inference sends uploaded code to a third party | Off by default per project, secrets redacted first, disclosed at upload |
| Uploaded code contains prompt injection | Agents get read-only typed tools. Code enters prompts as marked data. Status changes are made by application code that checks evidence |
| Agents look like theatre | Findings change status only through persisted messages with evidence. Test: disabling the verifier must change the results |
| Model invents a file, line or quote | Every citation is checked against the stored file before a finding is saved |
| Scanners need the internet, sandboxes must not have it | A separate job refreshes vulnerability databases and sandboxes mount them read-only |
| Scope: 9 screens, 8 agents, voice and 3D | P0 is one complete path with 6 agents |

Proposed P0 agents: Orchestrator, Injection, Secrets, Dependency, Exploitability, Independent Verification. Architecture and AI Agent Security follow in P1.

## Design direction (proposed): the optical bench

- **Idea.** TrustLens is an instrument that brings a claim into focus. A vulnerability is a path of light from source to sink, and agents are the elements it passes through.
- **Signature.** Focus means verification. An unverified finding's marker is diffuse, each accepted piece of evidence sharpens it, and a rejected claim scatters. The state is always written in text too, and text is never blurred.
- **Material.** Graphite, like anodised metal, with quiet chrome. Blue, violet and teal appear only in the light path, the way coated glass reflects them. Severity has its own separate scale.
- **3D.** The Agent Operations Theatre is the bench itself, driven by stored backend events. Cytoscape handles practical 2D navigation.
- **Avoided.** Purple gradients, neon glow, glass cards, rows of stat tiles, tracked capitals.

Alternatives:

- **Signal box.** A railway interlocking panel. Trust boundaries are track sections and an agent must hold a route before it may act. Strongest for permissions and delegation, more schematic.
- **Case file.** Exhibits, custody and testimony. Strongest for evidence and reports, less suited to 3D.
