# Security model

## Trust zones

| Zone | Holds | Never holds |
|---|---|---|
| Browser | Session cookie | API keys, raw secrets |
| `web` on Coditas Lab | Session secret, voice provider key | Extracted code from an unvalidated archive |
| `worker` on Coditas Lab | Model key, redacted code snapshot | The ability to run uploaded code |
| Scanner app (separate Lab container) | Runner token | Database credentials, model or voice keys |
| Sandbox | One read-only codebase, one tool, one output folder | Network, credentials, home folder |

Uploaded code, scanner output, model output, and agent messages are all untrusted input.

## Intake and extraction

- `public`: the scanner app downloads a public GitHub commit (see the open-source gate). `private`: the API checks size and ZIP signature, streams the file to storage and never opens it.
- Extraction happens in the sandbox, in our own extractor. Limits: 50 MB compressed, 300 MB extracted, 20,000 files, 10 MB per file, ratio 100:1, path depth 30.
- Rejected: absolute paths, `..`, drive letters, links, devices, duplicate or case-colliding names, encrypted entries. Nested archives are listed and not opened. One rejected entry refuses the whole archive, so a repository that holds a symbolic link cannot be added. The ratio limit applies to files over 1 MB and totals over 10 MB. `.gitleaks.toml` and `.gitleaksignore` are left out, so a repository cannot tell the scanner what to overlook.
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

Where the host does not allow namespaces, the scanner uses Landlock (ABI 6 or newer) with a seccomp filter that refuses sockets, and rlimits. It is weaker in two ways: memory, time and scratch space are enforced by a watchdog that looks every 50 ms, and the process limit counts all processes of the scanner's user. At start the scanner makes each sandbox prove itself by trying to break out. If neither passes, it scans nothing and the app shows why.

This isolates **static scanners reading hostile files**. It shares the host kernel, so it is not used to run hostile code. TrustLens never runs the code it analyses.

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

Redaction removes secrets. It does not make proprietary code safe to send. The `public` profile accepts code in one way only:

1. The user enters `owner/repository`, with an optional branch, tag or commit. The upload route does not exist on this profile.
2. The GitHub API, called without credentials, confirms the repository is public and has an approved open-source licence, and returns the exact commit.
3. The scanner downloads that commit from `codeload.github.com`, also without credentials.

The code is therefore public by construction. The database allows hosted mode only for a codebase with that origin, and every model call checks it again. Anything derived from a codebase (finding text, messages, summaries) follows the same rule. Each transmission is logged with provider, model, file hashes and token count, and shown to the user. Gemini's free tier may use what we send for training and human review, so redaction of secrets and personal data must succeed before a call; if it fails, the call is not made.

Rules for fetching:

- Only `api.github.com` and `codeload.github.com`, over HTTPS. Redirects to any other host are refused.
- Owner, repository and reference are matched against strict patterns and encoded. A user-supplied URL is never fetched.
- 50 MB and 60 s limits, counted while streaming. Then the extraction rules above apply.

Limits: this shows the code is public and licensed. It cannot show that whoever published it had the right to.

## Application controls

- Session cookies: HttpOnly, Secure, SameSite=Lax. CSRF token on state changes. Strict Content Security Policy.
- Ownership is checked in one dependency for every project, investigation and file route, with a test per route.
- Rate limits: 10 new codebases per user per day, 3 running investigations per user, 1 per project. Sign-in routes are limited by IP. Every other route except `/health` needs a session.
- Secrets are redacted in the runner, before anything is uploaded. Redaction runs again before each model call.
- Source snippets are always rendered as text.
- Retention: see below.
- Voice: the user's speech and plain-word facts from the report reach the voice provider, never source code or secrets. With Gemini's free tier, Google may use both to improve its products. A notice says this before first use, and voice is off for `private`. The microphone is on only while the voice screen is open. Report text is untrusted, so the voice model gets read-only functions for one report and nothing else.

## Retention

| Data | Deleted |
|---|---|
| Extracted files in the scanner app | When the scan job ends, whatever the result |
| Downloaded or uploaded archive | When the scan results are stored |
| Redacted snapshot, symbol index, agent checkpoints | As soon as the Markdown report is stored |
| Markdown report, findings, redacted excerpts they cite, agent messages | Kept until the project is deleted |

- The report is written and read back before anything is deleted, so a failed report never costs the user their results.
- A failed, cancelled or stuck investigation is cleared after 24 hours. One paused for the free model allowance is kept for up to 7 days.
- Excerpts are at most 20 lines each. After deletion only these excerpts remain, in the report.
- Deletion is recorded in the audit log. An hourly job removes anything that was missed, and uploads are refused below 1 GB of free disk.
- Lab backups are not documented. Until we know, we do not promise that deleted code is also gone from backups.
