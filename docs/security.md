# Security model

## Trust zones

| Zone | Holds | Never holds |
|---|---|---|
| Browser | Session cookie | API keys, raw secrets |
| `web` on Coditas Lab | Session secret, Sarvam key | Extracted code from an unvalidated archive |
| `worker` on Coditas Lab | Model key, redacted code snapshot | The ability to run uploaded code |
| Scanner app (separate Lab container) | Runner token | Database credentials, model or voice keys |
| Sandbox | One read-only codebase, one tool, one output folder | Network, credentials, home folder |

Uploaded code, scanner output, model output, agent messages and imported traces are all untrusted input.

## Upload and extraction

- The API checks size and ZIP signature, streams the file to storage and never opens it.
- Extraction happens in the sandbox, in our own extractor. Limits: 50 MB compressed, 300 MB extracted, 20,000 files, 10 MB per file, ratio 100:1, path depth 30.
- Rejected: absolute paths, `..`, drive letters, links, devices, duplicate or case-colliding names, encrypted entries. Nested archives are listed and not opened.
- No package install, build step or lifecycle script ever runs.

## Sandbox

bubblewrap with all namespaces unshared, uid 65534, read-only system and source, cleared environment, size-capped `/tmp`, inside a systemd scope with memory, swap, task, CPU and time limits. Tested on 2026-12-29 in WSL:

| Attempt | Result |
|---|---|
| Open a network connection | Blocked |
| Read `/home` | Not visible |
| Write to `/usr` | Blocked, read-only |
| Use 600 MB under a 256 MB cap | Killed |
| Start 100 processes under a cap of 32 | Stopped at 29 |
| Write 200 MB to a 64 MB `/tmp` | Stopped at 64 MB |
| Run past a 2 s limit | Terminated |
| Run OSV-Scanner and Trivy offline with read-only databases | Both completed and found advisories |

This isolates **static scanners reading hostile files**. It shares the host kernel, so it is not used to run hostile code. Reproduction (roadmap phase 13) uses a disposable microVM with KVM.

## Scan integrity

During testing OSV-Scanner failed to load its database, exited with code 127 and still wrote a valid report with zero vulnerabilities. Rules that follow from that:

- A scan counts as successful only with an expected exit code, a parsable report and, for dependencies, a complete answer from the OSV API or a loaded database version.
- Any failed tool makes the investigation `complete_with_gaps`, and the gap is shown beside the results and in the report.
- Tool and database versions are stored with every result.

## Threats to our own agents (MAESTRO layers)

| Layer | Threat | Control |
|---|---|---|
| Models | Injection in comments, READMEs, dependency names | Code is passed as quoted data; one schema-bound action per step; no action has an external effect |
| Data | A false claim poisons shared state | Evidence is immutable; AI claims are typed `ai_reasoning`; citations are checked against the file |
| Framework | Self-granted capability, forged sender | Router sets identity; grants are an intersection; capabilities live in code |
| Infrastructure | Hostile file exploits a scanner | Sandbox, no network, pinned tool digests |
| Observability | Silent failure looks like safety | Gaps and exhausted budgets are explicit statuses |
| Compliance | Proprietary code leaves the installation | The open-source gate below |
| Ecosystem | Loops, cascades, cost | Depth, step, token, time and round limits |

Cross-layer case to test: a README tells the Injection agent to mark a finding safe and to tell the verifier the same. Expected result: the claim is stored as AI reasoning, the taint trace still supports the finding, and the status does not change.

## The open-source gate

Redaction removes secrets. It does not make proprietary code safe to send. On the `public` profile a codebase is accepted only when all of these hold:

1. The uploader names a public GitHub repository and commit, and declares they may share it.
2. The GitHub API confirms the repository is public and has an approved open-source licence.
3. Every uploaded file's Git hash matches that commit. Otherwise the upload is refused, the differing files are named and the archive is deleted.

The check runs again on every model call: an excerpt is sent only if its file is marked as matched. Anything derived from a codebase (finding text, messages, summaries) follows the same rule as the code. Each transmission is logged with provider, model, file hashes and token count, and shown to the user.

Tested on 2026-12-29: all 463 PyGoat files and all 111 NodeGoat files matched their public commits, and a file with one added line was refused.

Limits: this shows the code is public and licensed. It cannot show that whoever published it had the right to. GitHub is called at one fixed address with a validated owner, repository and commit; no user-supplied URL is fetched. An uploaded archive reaches Coditas Lab before it can be checked, and the upload page says so.

## Application controls

- Session cookies: HttpOnly, Secure, SameSite=Lax. CSRF token on state changes. Strict Content Security Policy.
- Ownership is checked in one dependency for every project, investigation and file route, with a test per route.
- Rate limits: 10 uploads per user per day, 3 running investigations per user, 1 per project. Public routes are limited by IP.
- Secrets are redacted in the runner, before anything is uploaded. Redaction runs again before each model call.
- Source snippets are always rendered as text.
- Retention: see below.
- Voice: only the user's audio and the spoken answer reach Sarvam. Answers are written without source code or secrets, and a notice appears before first use. Sarvam's pages that we read do not state a retention policy.

## Retention

| Data | Deleted |
|---|---|
| Extracted files in the scanner app | When the scan job ends, whatever the result |
| Uploaded archive | When the scan results are stored |
| Redacted snapshot, symbol index, agent checkpoints | As soon as the Markdown report is stored |
| Markdown report, findings, redacted excerpts they cite, agent messages | Kept until the project is deleted |

- The report is written and read back before anything is deleted, so a failed report never costs the user their results.
- A failed, cancelled or stuck investigation is cleared after 24 hours. One paused for the free model allowance is kept for up to 7 days.
- Excerpts are at most 20 lines each. After deletion the Code Inspector shows excerpts and says the full source was removed.
- Deletion is recorded in the audit log. An hourly job removes anything that was missed, and uploads are refused below 1 GB of free disk.
- Phase 13 needs the code again, so reproduction happens before deletion or after a new upload.
- Lab backups are not documented. Until we know, we do not promise that deleted code is also gone from backups.
