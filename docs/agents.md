# Agents and communication

## Principle

An agent is a bounded worker with its own capabilities, evidence sources and output contract. Deterministic code owns every state change. A model proposes and application code decides whether the proposal is allowed and supported.

## Roster

| Agent | Deterministic work | Model reasoning | Capabilities |
|---|---|---|---|
| Orchestrator | Builds the task plan from detected languages, manifests and scanner results; enforces budgets | Orders priorities, settles escalated disputes, writes the summary | `task.delegate`, `finding.read` |
| Injection | Opengrep taint results, Bandit injection rules | Reviews traces for sanitisers and context | `code.read`, `scanner.read`, `finding.propose` |
| Secrets and Data | Gitleaks results (already redacted), logging sinks | Judges test fixtures against live credentials | `code.read`, `scanner.read`, `finding.propose` |
| Dependency | OSV-Scanner package list, OSV advisories, Syft SBOM | Whether the vulnerable package is imported and used | `dependency.read`, `code.read`, `finding.propose` |
| Architecture | Route and auth-decorator inventory from Tree-sitter, Trivy misconfiguration | Missing access checks, trust boundaries | `code.read`, `scanner.read`, `finding.propose` |
| Optimisation | Results of the optimisation checks below | Whether the pattern matters here, and what to change | `code.read`, `scanner.read`, `finding.propose` |
| Exploitability | Call-graph reachability from entry points | Source-to-sink argument, preconditions | `code.read`, `scanner.read` |
| Independent Verification | Citation check, duplicate detection | Tries to refute each finding | `code.read`, `scanner.read`, `finding.decide` |

Only the verifier holds `finding.decide`, and it can never decide on a finding it proposed.

## Execution

LangGraph `StateGraph` with the PostgreSQL checkpointer, so a restarted worker resumes an investigation.

```
plan -> dispatch (Send, up to 6 in parallel) -> specialist subgraphs -> route messages
     -> verify -> [challenge -> respond]* max 2 rounds -> exploitability -> correlate -> report
```

Each specialist runs a step loop. On each step the model returns **one JSON action** that matches a strict schema: `read_code`, `search_code`, `find_references`, `get_trace`, `list_results`, `propose_finding`, `send_message` or `finish`. Our code checks the capability and budget, runs the action and appends the result.

We do not use provider-native tool calling. Groq's documentation says tool use cannot be combined with structured output, and there are reports of small local models returning tool calls as plain text. One JSON action per step works the same on every provider. The three reading actions (`read_code`, `search_code`, `find_references`) accept a list of up to five targets, because Gemini's free tier limits requests more tightly than tokens. The capability check runs on each target.

## Message contract

| Field | Notes |
|---|---|
| `id`, `investigation_id`, `seq` | `seq` is increasing and unique per investigation |
| `from_agent`, `to_agent` | `from_agent` is set by the router from the running task. The model cannot supply it |
| `kind` | `delegate`, `request_info`, `respond`, `evidence`, `challenge`, `rebut`, `verdict`, `escalate` |
| `task_id`, `parent_message_id` | Threads a conversation |
| `reason`, `body` | At most 300 and 2,000 characters |
| `evidence_ids`, `finding_ids` | Must exist in this investigation |
| `granted_capabilities` | Only on `delegate`; equals requested ∩ sender's own |
| `outcome` | `accepted`, `rejected`, `escalated` or empty |

Rejected messages (bad schema, missing capability, unknown evidence) are stored too, and shown as blocked.

## Limits (configurable defaults)

| Limit | Value |
|---|---|
| Delegation depth | 2 |
| Steps per task | 12 |
| Tokens per task / investigation | 60,000 / 1,000,000 |
| Challenge rounds per finding | 2, then escalate |
| Compact profile (free hosted models) | 8 findings (6 security, 2 optimisation; unused places go to security), 35 steps, 105,000 tokens, 1 challenge round |
| Model retries | 2, honouring `retry-after` |
| Task / investigation time | 4 min / 20 min |
| Parallel tasks | 6, further limited by the shared token-per-minute budget |

Hitting a limit ends the task as `budget_exhausted`, which the interface shows. It is never reported as "nothing found".

## Finding status rules

| Status | Required |
|---|---|
| Detected | A scanner result, or a proposal whose citation matches the stored file |
| Validated | At least one piece of non-AI evidence (taint trace, advisory match, or rule-checked configuration) **and** acceptance by the verifier |
| Reproduced | Reserved for the Threat Laboratory ([later](roadmap.md#later)). Nothing sets it now, and the interface does not mention it |
| False Positive | A verifier decision with a stated reason and evidence |
| Needs Investigation | Everything else, including AI-only claims and unresolved disputes |

AI reasoning alone can never reach Validated.

People see plainer words: Validated is a "problem to fix", Detected and Needs Investigation are "worth a look", and False Positive is only counted as a "false alarm removed". Agent names and messages are stored for testing and review, and are not shown on screen.

## Scanners-only mode

The same pipeline runs without model calls. Rules handle planning, citation checks, de-duplication, taint-backed validation, correlation and reporting. The live check then shows three stages, without Double-checking.

## Optimisation suggestions

A finding has a category: `security` or `optimisation`. Vulnerabilities always come first: they are verified first and listed first.

| Pattern | Found by |
|---|---|
| Database query or network call inside a loop | Our Opengrep rules |
| Blocking call inside async code or a request handler | Ruff `ASYNC` rules for Python; our rules for JavaScript, TypeScript and C# |
| Awaiting independent calls one after another in a loop | Our rules |
| Needless copying or list building | Ruff `PERF` rules |
| Query with no limit that returns rows to a user | Our rules |
| Package listed but never imported | Manifest compared with the import index. Always Needs Investigation, because plugins and build tools are often loaded by name |

- Each suggestion points to a file and line, says why it may be slow, and proposes a change.
- It has an expected effect (`large`, `moderate`, `small`) and no severity.
- **Validated** means the pattern is really there and can run repeatedly. It never means a speed-up was measured. The interface and the report say "Not measured".
- The Optimisation agent reads the surrounding code to drop suggestions that do not matter, such as a loop over three fixed items. The verifier challenges it like any other agent.

