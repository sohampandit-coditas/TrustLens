# Data model and API contracts

## Tables

All tables have a UUID primary key, `created_at`, and `updated_at` where rows change. Deleting a project cascades to everything under it.

| Table | Key columns | Notes |
|---|---|---|
| `users` | email (unique), display_name, role (`owner`, `member`, `viewer`), status (`active`, `disabled`), identity_provider, identity_subject | `viewer` is a signed-in employee who has not been invited. The provider account is bound at first sign-in |
| `sessions` | user_id, token_hash, csrf_hash, expires_at | Server-side sessions, so sign-out revokes them. Only hashes are stored |
| `invites` | email, token_hash, expires_at, accepted_at | Single use |
| `projects` | owner_id, name | |
| `codebases` | project_id, origin (`github_public`, `zip`), source_repo, source_ref, source_commit, licence, sha256, size, storage_path, status, purged_at | `github_public` requires repo, commit and licence. A `hosted` investigation requires `github_public`. Both are database constraints |
| `code_files` | codebase_id, path, language, sha256, line_count | Unique (codebase_id, path). Text lives in the snapshot on disk |
| `investigations` | codebase_id, mode (`hosted`, `local`, `scanners_only`), status, summary, budget_used, is_recording, published_at | Index (codebase_id, created_at) |
| `scan_jobs` | investigation_id, tool, tool_version, db_version, status, runner_id, lease_expires_at, exit_code, stats, error | Index (status, created_at) |
| `runners` | name, token_hash, last_seen_at, capabilities | |
| `agents` | key, name, role, capabilities | Seeded, read-only at run time |
| `agent_tasks` | investigation_id, agent_key, parent_task_id, goal, capabilities, status, depth, steps_used, tokens_used | |
| `agent_messages` | See the contract in agents.md | Unique (investigation_id, seq) |
| `agent_events` | investigation_id, seq, type, payload (JSONB) | Append-only. Source for the live view and recordings |
| `model_calls` | task_id, provider, model, hosted, file_hashes, tokens_in, tokens_out, latency_ms, status | The transmission log. No prompt text stored |
| `provider_usage` | provider, day, requests, tokens, neurons | Enforces free limits. Unique (provider, day) |
| `findings` | investigation_id, rule_id, title, description, severity, confidence, status, basis, file_id, line, column, component, attack_scenario, impact, remediation, references, discovered_by, verified_by, fingerprint | Unique (investigation_id, fingerprint). Index (investigation_id, status, severity) |
| `evidence` | investigation_id, kind (`scanner`, `trace`, `code`, `advisory`, `ai_reasoning`, `reproduction`), file_id, start_line, end_line, excerpt_redacted, payload | |
| `finding_evidence` | finding_id, evidence_id, stance (`supports`, `refutes`) | |
| `finding_links` | from_id, to_id, relation | Feeds the attack-path graph |
| `validation_attempts` | finding_id, method, status, started_at, finished_at, result, evidence_id | |
| `dependencies` | codebase_id, ecosystem, name, version, direct, licence, manifest_file_id | |
| `dependency_vulnerabilities` | dependency_id, advisory_id, severity, fixed_version | |
| `workflow_definitions` | project_id, adapter, source, graph (JSONB) | |
| `runtime_traces`, `trace_spans` | workflow_id; span_id, parent_id, agent, tool, attributes | |
| `reports` | investigation_id, markdown, sha256, created_at | One per investigation, stored in the database. HTML, JSON and SARIF are generated on request |
| `voice_turns` | user_id, investigation_id, context, seconds, status | No audio. Transcript only if the user opts in |
| `audit_log` | actor_id, action, target, ip_hash | Append-only |

### Status transitions

- Investigation: `queued -> scanning -> investigating -> verifying -> reporting -> purging -> complete`. `paused` applies while waiting for the free model allowance. Any state can move to `failed` or `cancelled`. `complete_with_gaps` applies when a scanner failed or a budget ran out.
- Scan job: `queued -> leased -> running -> succeeded | failed | timed_out`. An expired lease returns to `queued`. A lease lost because the worker went offline does not count as a failure; a tool that crashes is retried twice. Results are saved in one transaction keyed by job id, so a job that runs twice is stored once.

## Processes and events

`web` and `worker` are separate processes that share PostgreSQL. The worker writes an `agent_events` row and issues `NOTIFY` with the investigation id and `seq`. The web process reads the row and sends it to subscribers. Jobs are claimed with `FOR UPDATE SKIP LOCKED`. There is no Redis.

## REST API (`/api/v1`)

| Method and path | Purpose | Access |
|---|---|---|
| `GET /auth/options`, `/auth/login`, `/auth/callback`; `POST /auth/logout` | OIDC sign-in | Public |
| `POST /auth/test-login` | Password-less local sign-in, off unless configured | Loopback only |
| `GET /me` | Current user and enabled features | Any |
| `POST /invites`, `GET /invites` | Invite people | Owner |
| `GET, POST /projects`; `GET, PATCH, DELETE /projects/{id}` | Projects | Member |
| `POST /projects/{id}/codebases` | `public`: JSON with `repository` and optional `ref`. `private`: ZIP upload. Returns 202. The other form is refused | Member |
| `POST /codebases/{id}/investigations` | Start, with a mode | Member |
| `GET /investigations/{id}` | Status, coverage, counts | Member, or public if a recording |
| `POST /investigations/{id}/cancel` | Cancel | Member |
| `GET /investigations/{id}/events?after=` | Event history | Same as investigation |
| `GET /investigations/{id}/findings` | Filter by status, severity, agent; cursor paging | Same |
| `GET /findings/{id}` | Full finding with evidence and thread | Same |
| `GET /investigations/{id}/files/{file_id}` | Redacted source; after deletion, only the cited excerpts | Same |
| `GET /investigations/{id}/graph` | Attack-path nodes and edges | Same |
| `POST /findings/{id}/validations` | Request a validation | Member |
| `POST /projects/{id}/workflows`, `POST /workflows/{id}/traces` | Import definitions and traces | Member |
| `GET /workflows/{id}/graph` | Permission and delegation graph | Member |
| `GET /investigations/{id}/report?format=` | Markdown by default; HTML, JSON, SARIF | Same as investigation |
| `POST /investigations/{id}/publish` | Publish as a recording | Owner |
| `GET /recordings` | Public list | Public |
| `POST /voice/turns` | Audio in; transcript, answer, audio out | Member |
| `GET /health` | Checks the database | Public |

Errors use RFC 9457 problem details. Lists use cursor paging. Uploads and starting an investigation accept an `Idempotency-Key`.

## Live stream

`WS /api/v1/investigations/{id}/stream?after={seq}`

The server sends stored events in order: `{ "seq": 118, "type": "message.sent", "at": "...", "data": { } }`. Event types: `investigation.status`, `scan.started`, `scan.finished`, `scan.failed`, `task.created`, `task.status`, `message.sent`, `message.blocked`, `evidence.added`, `finding.created`, `finding.status`, `budget.updated`. A client that reconnects sends its last `seq` and misses nothing. A ping goes out every 25 seconds. Recordings play the same events with their original timing.

## Runner API (`/api/runner/v1`, separate token)

| Call | Purpose |
|---|---|
| `POST /jobs/claim` | Long poll up to 25 s; returns a job and a job-scoped token |
| `GET /jobs/{id}/archive` | Download the ZIP (`private` only). On `public` the job carries owner, repository and commit |
| `POST /jobs/{id}/heartbeat` | Extends the 60 s lease |
| `POST /jobs/{id}/result` | Normalised results, tool versions, exit codes, redacted snapshot |

The runner only makes outbound HTTPS calls, so it works behind NAT. Results are validated against Pydantic models with size limits and are treated as untrusted.
