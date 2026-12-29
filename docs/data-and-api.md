# Data model and API contracts

## Tables

All tables have a UUID primary key, `created_at`, and `updated_at` where rows change. Deleting a project cascades to everything under it.

| Table | Key columns | Notes |
|---|---|---|
| `users` | email (unique), display_name, role (`owner`, `member`), status | |
| `invites` | email, token_hash, expires_at, accepted_at | Single use |
| `projects` | owner_id, name | |
| `codebases` | project_id, origin (`github_public`, `zip`), source_repo, source_ref, source_commit, licence, sha256, size, storage_path, status, purged_at | `github_public` requires repo, commit and licence. A `hosted` investigation requires `github_public`. Both are database constraints |
| `code_files` | codebase_id, path, language, sha256, line_count | Unique (codebase_id, path). Text lives in the snapshot on disk |
| `investigations` | codebase_id, mode (`hosted`, `local`, `scanners_only`), status, summary, budget_used | Index (codebase_id, created_at) |
| `scan_jobs` | investigation_id, tool, tool_version, db_version, status, runner_id, lease_expires_at, exit_code, stats, error | Index (status, created_at) |
| `runners` | name, token_hash, last_seen_at, capabilities | |
| `agents` | key, name, role, capabilities | Seeded, read-only at run time |
| `agent_tasks` | investigation_id, agent_key, parent_task_id, goal, capabilities, status, depth, steps_used, tokens_used | |
| `agent_messages` | See the contract in agents.md | Unique (investigation_id, seq) |
| `agent_events` | investigation_id, seq, type, payload (JSONB) | Append-only. Source for the live view and replay |
| `model_calls` | task_id, provider, model, hosted, file_hashes, tokens_in, tokens_out, latency_ms, status | The transmission log. No prompt text stored |
| `provider_usage` | provider, model, day, requests, tokens, neurons | Enforces free limits. Unique (provider, model, day). Gemini's day starts at midnight Pacific time |
| `findings` | investigation_id, category (`security`, `optimisation`), rule_id, title, description, severity, expected_effect, confidence, status, file_id, line, column, component, attack_scenario, impact, remediation, references, discovered_by, verified_by, fingerprint | Unique (investigation_id, fingerprint). Index (investigation_id, category, status, severity). A constraint requires severity for `security` and expected_effect for `optimisation`, never both |
| `evidence` | investigation_id, kind (`scanner`, `trace`, `code`, `advisory`, `ai_reasoning`), file_id, start_line, end_line, excerpt_redacted, payload | |
| `finding_evidence` | finding_id, evidence_id, stance (`supports`, `refutes`) | |
| `finding_links` | from_id, to_id, relation | Shown as "Related findings" |
| `dependencies` | codebase_id, ecosystem, name, version, direct, licence, manifest_file_id | |
| `dependency_vulnerabilities` | dependency_id, advisory_id, severity, fixed_version | |
| `reports` | investigation_id, markdown, sha256, created_at | One per investigation, stored in the database. Markdown only for now |
| `voice_sessions` | user_id, investigation_id, seconds, status | No audio. Transcript only if the user opts in |
| `audit_log` | actor_id, action, target, ip_hash | Append-only |

### Status transitions

- Investigation: `queued -> scanning -> investigating -> verifying -> reporting -> purging -> complete`. `paused` applies while waiting for the free model allowance. Any state can move to `failed` or `cancelled`. `complete_with_gaps` applies when a scanner failed or a budget ran out.
- Codebase: `queued -> ready`, or `rejected`. `waiting` means GitHub's hourly limit is used up and the open-source checks have not run yet.
- Scan job: `queued -> leased -> running -> succeeded | failed | timed_out`. An expired lease returns to `queued`. A lease lost because the worker went offline does not count as a failure; a tool that crashes is retried twice. Results are saved in one transaction keyed by job id, so a job that runs twice is stored once.

## Processes and events

`web` and `worker` are separate processes that share PostgreSQL. The worker writes an `agent_events` row and issues `NOTIFY` with the investigation id and `seq`. The web process reads the row and sends it to subscribers. Jobs are claimed with `FOR UPDATE SKIP LOCKED`. There is no Redis.

## REST API (`/api/v1`)

| Method and path | Purpose | Access |
|---|---|---|
| `GET /auth/login`, `/auth/callback`; `POST /auth/logout` | OIDC sign-in | Public |
| `GET /me` | Current user and enabled features | Any |
| `POST /invites`, `GET /invites` | Invite people | Owner |
| `GET, POST /projects`; `GET, PATCH, DELETE /projects/{id}` | Projects | Member |
| `POST /projects/{id}/codebases` | `public`: JSON with `repository` and optional `ref`. `private`: ZIP upload. Returns 202. The other form is refused | Member |
| `POST /codebases/{id}/investigations` | Start, with a mode | Member |
| `GET /projects/{id}/codebases` | Code in a project, each with what was found and its latest investigation | Member |
| `GET /scanner` | Whether the scanner is running, and why it refuses to scan if it does | Member |
| `GET /investigations/{id}` | Status and gaps | Member |
| `POST /investigations/{id}/cancel` | Cancel | Member |
| `GET /investigations/{id}/events?after=` | Event history | Same as investigation |
| `GET /investigations/{id}/findings` | Filter by category, status, severity, agent; cursor paging | Same |
| `GET /findings/{id}` | Full finding with evidence and thread | Same |
| `GET /investigations/{id}/files/{file_id}` | Redacted source; after deletion, only the cited excerpts | Same |
| `GET /investigations/{id}/report` | The Markdown report | Same as investigation |
| `WS /investigations/{id}/voice` | Two-way audio and captions about one report | Same as investigation |
| `GET /health` | Checks the database | Public |

Errors use RFC 9457 problem details. Lists use cursor paging. Uploads and starting an investigation accept an `Idempotency-Key`.

## Live stream

`WS /api/v1/investigations/{id}/stream?after={seq}`

The server sends stored events in order: `{ "seq": 118, "type": "message.sent", "at": "...", "data": { } }`. Event types: `investigation.status`, `scan.started`, `scan.finished`, `scan.failed`, `task.created`, `task.status`, `message.sent`, `message.blocked`, `evidence.added`, `finding.created`, `finding.status`, `budget.updated`. A client that reconnects sends its last `seq` and misses nothing. A ping goes out every 25 seconds. Replays play the same events with their original timing.

## Runner API (`/api/runner/v1`, separate token)

| Call | Purpose |
|---|---|
| `POST /jobs/claim` | Long poll up to 25 s; returns a job and a job-scoped token |
| `GET /jobs/{id}/archive` | Download the ZIP (`private` only). On `public` the job carries owner, repository and commit |
| `POST /jobs/{id}/heartbeat` | Extends the 60 s lease |
| `POST /jobs/{id}/result` | Multipart: a JSON report (file list, symbols, secret locations, or the reason for refusal) and the redacted snapshot |

The runner only makes outbound HTTPS calls, so it works behind NAT. Results are validated against Pydantic models with size limits and are treated as untrusted.
