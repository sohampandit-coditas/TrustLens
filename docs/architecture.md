# TrustLens architecture

Status: approved by the owner on 2026-12-29, with two later conditions: free models only, and separate confirmation before any external deployment, sign-up or transmission of source code. Companion documents: [agents](agents.md), [data and API](data-and-api.md), [security](security.md), [design system](../DESIGN.md), [roadmap](roadmap.md), [skills](skills-register.md).

## Product scope

TrustLens analyses a codebase for vulnerabilities and optimisation opportunities, has specialised agents investigate and challenge each other's findings, reports what is supported by evidence, and answers questions about it by voice. The owner narrowed the scope to this on 2026-12-29; what was set aside is in the [roadmap](roadmap.md#later).

| Who | Can do |
|---|---|
| Visitor | See the sign-in page |
| Coditas employee (`@coditas.com`) | Sign in, add a codebase, investigate, read their own reports, use voice |
| Owner | The same. Invites are off while every employee may check code (`can_add_codebase`) |

| Mode | Where models run | Code leaves the installation |
|---|---|---|
| Hosted | Google Gemini free tier; Cloudflare Workers AI and Groq as optional backups | Only files proven to match a public, open-source commit |
| Local | Ollama beside a self-hosted TrustLens | No |
| Scanners only | Nowhere | No |

There are two installation profiles, fixed by configuration and not by a user setting:

| Profile | Where | Accepts | Modes |
|---|---|---|---|
| `public` | Coditas Lab | Open-source code only, because the Lab is on the internet behind Cloudflare | Hosted, scanners only |
| `private` | Your own machine | Any code, including Coditas and client code | Local, scanners only. No hosted provider can be configured |

| Language | Source analysis | Dependencies | Secrets |
|---|---|---|---|
| Python | Taint rules, Bandit, Ruff security rules | Yes | Yes |
| JavaScript, TypeScript | Taint rules | Yes | Yes |
| C# | Taint rules, smaller set | Yes | Yes |
| Java, Go | None at first | Yes | Yes |
| Others | None | Where a lockfile is recognised | Yes |

Taint tracking works across functions within one file. Paths that cross files are proposed by the Exploitability agent and labelled as interpretation until other evidence supports them.

## Topology

```
 Browser --HTTPS/WS--> Cloudflare --> Lab app 1: trustlens
                                      |- web     FastAPI: API, live stream, built Angular app
                                      |- worker  LangGraph agents, reports --HTTPS--> free model tiers
                                      |- PostgreSQL 16
                                      `- /srv/app/data  redacted snapshots, only while in use
                                             ^
                                             | HTTPS: claim job, send results
                                      Lab app 2: trustlens-scanner  (own container)
                                      |- health  answers "ok" and nothing else
                                      |- scanner one sandbox per tool, one tool at a time, no network
                                      |- downloads one public commit <--HTTPS-- codeload.github.com
                                      `- package names and versions --HTTPS--> api.osv.dev
```

The scanner is its own Lab app, so hostile files are parsed in a different container from the API, the database and the model keys. It holds one runner token. It has no database and no user-facing routes, but the Lab requires every app to have one public port, so it serves `/health` only.

The Lab reads one `lab.yml` per branch root. CI therefore publishes two deploy branches from one repository, one per app.

The scanner starts every connection, so the same code also runs in WSL for development and in the `private` profile, and could move to a VM later with a new token. If no scanner is online, uploads wait and the interface says so.

## What Coditas Lab provides

| Topic | Finding | Consequence |
|---|---|---|
| Runtime | One LXD container per app, Python 3.12 plus Node 22, PostgreSQL 16 | Fits FastAPI. Python is pinned to 3.12 |
| Memory | `small` is 1 GB, shared with PostgreSQL. `medium` is larger, size not documented. `large` needs an admin | See the budget below |
| Processes | Several services; those without a port are workers | `web` and `worker` split |
| Storage | `/srv/app/data` survives deploys. No quota documented | Code is deleted once the report exists; uploads stop when free space is low. No vulnerability databases on the Lab. See below |
| Network | Behind Cloudflare; requests are cut at 100 s | Uploads return 202, work happens in the worker |
| WebSockets | Not mentioned in the spec | Measured by the probe; server-sent events are the fallback |
| Access | Every app is public | TrustLens enforces sign-in itself |
| Sign-in | Potato, an OpenID Connect service. Its published configuration offers `email` and `email_verified` | We check the signature, issuer, audience, `email_verified` and the exact `@coditas.com` domain ourselves. External users later means adding a second provider. You must register a Potato client |
| Email | Sends to `@coditas.com` only | Enough for invites |
| Sandboxing | Not documented. Nested containers are off by default in LXD | Must be tested before the scanner is built for the Lab. See below |
| System packages | `lab.yml` has no field for them | Scanners and bubblewrap must run as downloaded, digest-checked programs without root |

### How code gets in

| Profile | Input |
|---|---|
| `public` | A GitHub repository name (`owner/repository`), with an optional branch, tag or commit. There is no file upload |
| `private` | A ZIP file |

On `public`, `worker` asks the GitHub API whether the repository is public and openly licensed and resolves the exact commit. The scanner app then downloads that commit straight from GitHub, so the archive never passes through the app that holds the database and keys. The download counts as untrusted and goes through the same sandboxed extraction as a ZIP.

Tested on 2026-12-29: PyGoat and NodeGoat each took under 2 s to look up and download, and all 463 and 111 files matched their commits. A private repository returned 404.

- No GitHub credential is configured, so private repositories cannot be reached even by mistake.
- Without one, GitHub allows 60 API calls an hour per address. A new codebase uses two, so about 30 an hour, or fewer if Lab apps share an address. When the limit is reached the job waits and the interface says until when.
- GitHub does not announce the download size, so the scanner counts bytes and stops at 50 MB.
- Submodules and Git LFS files are not in the download. They are listed as gaps.

### Sandboxing on the Lab

In order of preference, decided by the test deployment:

1. **bubblewrap with systemd limits**, as tested in WSL.
2. **Landlock with process limits**, if the Lab blocks namespaces. Landlock is a Linux kernel feature that needs no root and no namespaces. Tested in WSL on 2026-12-29: reading outside the permitted folders, writing, and a TCP connection were all refused. It does not cover UDP by itself, so a system-call filter must block other sockets, and memory limits are weaker than systemd's.
3. **Neither works:** stop and bring the owner the options. Hostile uploads are never scanned without a sandbox.

### Disk budget for the scanner app

| Item | Before | Now |
|---|---|---|
| Trivy vulnerability database | 1,900 MB | 0 |
| OSV files for npm and PyPI | 252 MB | 0 |
| Scanner programs | 494 MB | 494 MB |
| One scan in progress | up to 350 MB | up to 350 MB, deleted when the job ends |

Instead of local databases, OSV-Scanner lists the packages inside the sandbox, with no network. The scanner process then sends package names and versions, never code, to the free OSV API and downloads only the advisories that match.

Tested on 2026-12-29 with 532 packages from NodeGoat and PyGoat: the API returned the same 1,053 package-advisory matches as the local database, with none extra and none missing. Matching took under 2 s per project. The 653 advisory texts were 2.8 MB and took 30 s, and are cached. OSV's documentation says the API has no rate limit at present.

- OSV-Scanner lists packages correctly without a database but exits with code 127, so our adapter treats this listing step separately and never reads its empty vulnerability list as a result.
- Packages come from OSV-Scanner and not from Syft, which missed 93 of the vulnerable packages in the samples.
- Trivy stays for configuration checks, which worked with no database (4 findings on a test Dockerfile). Its dependency matching is dropped on the Lab, so there is no second opinion there.
- The `private` profile keeps the 252 MB OSV files, so dependency lists of company projects are not sent out.

### Memory budget

Measured in WSL with the planned versions:

| Process | Peak |
|---|---|
| API stack loaded | 76 MB |
| Worker with LangGraph and the PostgreSQL checkpointer, 20 runs of 6 parallel branches | 122 MB |
| Gitleaks / Bandit / Ruff | 82 / 37 / 22 MB |
| Opengrep with our rules | 163 MB |
| Syft / OSV-Scanner / Trivy | 204 / 178 / 236 MB |
| Angular production build, near-empty app with the planned libraries | Killed at a 700 MB cap, passes at 850 MB |

The scanner app runs one tool at a time, so its largest measured peak is 236 MB plus the scanner process. `web`, `worker` and PostgreSQL should fit in 1 GB, though PostgreSQL and real workloads have not been measured on the Lab. The Angular build does not fit safely beside them. **CI builds the frontend and publishes a deploy branch**, so the Lab only installs Python packages. Request `medium` if the probe shows less than 300 MB free under load.

## Model providers: free only

Rule: no paid plan, no payment card and no prepaid credit. A provider that reaches its free limit stops; it never bills.

**Gemini is the main hosted model** (owner's decision, 2026-12-29). Cloudflare and Groq are optional backups: the product must work with only a Gemini key.

| | Google Gemini API, free tier | Cloudflare Workers AI, free plan | Groq, free plan | Ollama |
|---|---|---|---|---|
| Role | Main | Optional backup | Optional backup | `private` installations |
| Models | Flash-Lite for most steps; Flash for a few important ones | `gpt-oss-120b`, `gpt-oss-20b`, `glm-4.7-flash`, `qwen3-30b-a3b` | `gpt-oss-120b`, `gpt-oss-20b` | Any that fits in memory |
| Free limit | Shown only in the owner's AI Studio account | 10,000 neurons a day, then requests fail | 10 requests/min, 100 requests/day, 8K tokens/min, 200K tokens/day | None |
| Retention and training | **Used to improve Google's products, and people may read it** | Not retained, not used for training | Not retained by default; logs up to 30 days for abuse or faults, with an opt-out | Stays on the machine |
| JSON schema | To confirm in phase 5 | Accepted, not guaranteed | Guaranteed (`strict`) | Supported |

Read on the providers' own pages on 2026-12-29. Rejected: Z.ai's free GLM-4.7-Flash (the owner chose Gemini), Cerebras (a one-time $5 credit), OpenRouter free models (50 requests a day), Hugging Face (free accounts have no hosted credit) and Mistral (its pages disagree on whether free API use exists).

### Rules for Gemini's free tier

- **Public open-source code only.** Google's terms say not to send sensitive, confidential or personal information. The open-source gate and secret redaction both run before every call.
- **The project must have no billing account.** With billing on, calls can cost money. The app also stops at its own daily limit.
- **The interface says so** before a hosted run: "Google may use this code to improve its products, and people may read it."
- **Not for users in the EEA, Switzerland or the UK.** Google requires a paid plan to offer an app there. Hosted runs are meant for Coditas staff elsewhere; since 2026-12-30 every employee may start one and nothing checks where they are. Replaying a finished investigation makes no model calls.

### What free hosting can do

Estimated size of a full investigation: 120 steps, about 709,000 tokens in and 107,000 out. The **compact profile** is 35 steps covering the eight most important findings. Neither has been measured.

| Model | Limit used here | Full investigations a day | Compact a day |
|---|---|---|---|
| Gemini Flash-Lite | 500 requests a day, 15 a minute | 4, at least 8 minutes each | 14, at least 3 minutes each |
| Gemini Flash | 20 requests a day | None | None; use it for the hardest verdicts |
| `glm-4.7-flash` on Cloudflare | Published | 1 | 8 |

The Gemini limits are what developers reported for their own accounts in autumn 2026. Google does not publish them. **Replace them with the numbers in the owner's account before phase 5**; they are settings, not constants.

Requests are the scarce resource on Gemini, not tokens. So one step may ask for several files or searches at once, and our code returns them together. Agents share one queue that respects the per-minute limit.

How the product stays convincing within that:

1. **Demo investigations** are full runs on open-source projects, kept for signed-in users to replay. An investigation can pause when the allowance runs out and resume the next day from its checkpoint. Replaying one costs nothing.
2. **Live hosted runs** use the compact profile. The remaining allowance is shown before a run starts.
3. **Findings the agents did not reach** keep their scanner result and are labelled "Not examined by agents".
4. When the allowance is gone, scanners-only mode still works.

One account per provider. We do not rotate accounts to get around limits.

The interface is one method: `complete(messages, schema, limits) -> action`. Each adapter declares whether its schema support is guaranteed. Every reply is validated by our code; an invalid one gets one repair attempt and then fails visibly. Model choice per agent is configuration. Phase 5 compares models before one is fixed. Local model speed on this laptop has not been measured: WSL lost its network connection and the download was too slow, so it moves to phase 5.

## Voice

A spoken conversation about one report. **Proposed on 2026-12-29, waiting for the owner's approval:** Gemini 4 Live (`gemini-4-live`) in place of Sarvam, because one model listens and speaks, can be interrupted, and has a free tier.

- The browser streams the microphone to `web` over a WebSocket, and `web` passes it to Gemini and returns the speech. The Gemini key stays in `web`. Audio is 16-bit PCM, 16 kHz in and 24 kHz out.
- Gemini answers from the stored report through read-only functions in `web`: list the problems, open one problem, list the ways to make it faster, say what was not checked. `web` fixes the report for the conversation, so the model cannot ask for another one. The functions never return source code or secrets.
- If the report does not contain the answer, it says so.
- **Limits:** Google's page lists 65,000 tokens a minute on the free tier and "Not set" for requests per minute and per day, and says actual capacity may vary. Audio sessions are limited to 15 minutes. We stop at 5 minutes, one conversation per user. When the service is busy, the same questions work as text.
- Google uses free-tier content to improve its products, so voice is off for the `private` profile.
- If WebSockets do not work on the Lab, the fallback is a short-lived Gemini token that lets the browser connect directly. That needs a security review first.
- **Sarvam** (`saaras:v4`, `bulbul:v4-flash`) remains possible behind the same interface, for example for Marathi or Hindi voices. Its voice agent costs ₹3.50 a minute and new accounts get ₹100 once, about 28 minutes in total.

Prices and limits were read on 2026-12-29 from Google's and Sarvam's documentation.

## Code layout

```
backend/app/   api  core  db  domain  services  agents  models  voice  reports
runner/        client  sandbox  extract  inventory  scanners
rules/         our Opengrep rules, with test cases
frontend/src/app/   core  layout  ui  bench  features/<screen>
evals/         labelled corpus and model comparison
```

`domain` holds plain types and rules and imports nothing from the web, database or model layers. Interfaces exist only where there are two real implementations: model providers, voice, scanners.

## Decisions

| # | Decision | Reason | Rejected |
|---|---|---|---|
| 1 | Scanning runs in a second Lab app that pulls jobs | Owner's decision; hostile files stay away from the API, database and keys | Scanning beside the API; the owner's laptop as the always-on worker |
| 2 | bubblewrap and systemd limits | Already in Ubuntu, no daemon, tested | Docker, Podman |
| 3 | Add Opengrep with our own rules | Only listed way to trace data flow, and covers JavaScript, TypeScript and C#. Tested: 5 correct traced findings in each sample app | Bandit alone; Semgrep's rules (licence forbids offering them as a service) |
| 4 | PostgreSQL for queue, events and checkpoints | One service fewer in 1 GB | Redis, Celery |
| 5 | One JSON action per step | Same behaviour on every provider | Provider-native tool calling |
| 6 | LangGraph directly | Explicit control of state and authority | Deep Agents and its filesystem tools |
| 7 | Frontend built in CI | Measured memory | Building on the Lab |
| 8 | Replay uses stored events | Nothing can be faked | Scripted demo data |
| 9 | Free models only, Gemini first | Owner's decision | Paid plans; Z.ai's free GLM-4.7-Flash |
| 10 | Hosted AI only for code fetched from a public, openly licensed GitHub commit | Redaction is not permission to send proprietary code | A consent checkbox alone |
| 11 | Separate `public` and `private` installations | Company code never reaches an installation that can call a hosted model | One installation with a per-project switch |
| 12 | Repository in WSL at `~/projects/TrustLens`, planning originals on the Desktop | 3,000 small files took 0.13 s on the WSL disk and 15.9 s on the Windows disk | Developing on the Desktop |
| 13 | Code is deleted after the report | Owner's decision; the Lab's storage is limited | Keeping snapshots for 30 days |
| 14 | OSV API in place of local databases on `public` | Saves 2.2 GB with identical results in our test | Keeping Trivy's and OSV's databases on the Lab |
| 15 | `public` takes a GitHub repository name, not a ZIP | Owner's decision; simpler, and company code cannot be uploaded to the Lab by mistake | ZIP upload matched file by file against a commit |
| 16 | Scope narrowed to vulnerabilities, optimisation, voice and the Theatre | Owner's decision | Agent-system analysis, Threat Laboratory, Attack Path Explorer and public recordings for now |
| 17 | One simple progress screen, agents not shown | Owner's decision: the Theatre was too complex | Agent Operations Theatre |
| 18 | Proposed: Gemini 4 Live for voice | Natural two-way conversation, free tier | Sarvam: separate listening and speaking, ₹100 of credit |

Opengrep is LGPL-2.1 and runs as a separate, unmodified program.

## Risks

| Risk | Response |
|---|---|
| Lab limits differ from the documentation | Probe in phase 0, before anything depends on them |
| The Lab blocks both kinds of sandbox, or lacks about 1 GB of disk | Known before the scanner is built, from the test deployment. Development continues in WSL meanwhile |
| The scanner app restarts or loses its connection | Jobs wait without using up retries and resume later |
| Code is gone after the report, so an investigation cannot be reopened | Said before the investigation starts. The repository name and commit are kept, so on `public` it can be fetched again with one action |
| Free limits change or shrink | Limits are configuration; replays and scanners-only mode do not depend on them |
| The model misses or invents issues | Evaluation corpus, citation checks, evidence rules |
| Taint rules are ours to maintain | Start with injection classes, each rule with positive and negative tests |
| The OSV API is down, slow or starts limiting requests | Retry, then mark dependency results as a gap, never as clean. Answers are cached in PostgreSQL for 24 hours. The local OSV files remain a configuration option |
| Company or client code sent to a hosted model | Impossible by configuration on `private`; blocked file by file on `public` |
