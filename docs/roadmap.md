# Implementation roadmap

**Scope, narrowed by the owner on 2026-12-29:** find vulnerabilities, suggest optimisations, answer questions by voice, and show progress on one simple screen. Later the same day the owner replaced the Theatre with that screen (`design/simple.html`): the agents work in the background and are not shown. Phases 9, 10, 11 and 13 move to [Later](#later). Phase numbers do not change. The earlier plan is in `archive/roadmap-full-scope-2026-12-29.md`.

Phases follow dependencies. Quality is not cut for a deadline.

**Definition of done, every phase:** acceptance criteria shown working, tests pass, `code-unslop` applied to the change, UI reviewed in a real browser with the DESIGN.md loop, docs updated, THIRD-PARTY-NOTICES updated for new dependencies, phase report delivered, commit made.

**Local first, every phase (owner's rule, 2026-12-29).** Nothing is deployed until these are done in order:

1. The whole app runs in WSL with one documented command, using the same production build that would be deployed.
2. The implementer checks every changed screen in a real browser, at desktop and mobile widths, and shares screenshots.
3. The owner opens it at `http://localhost:<port>` in a Windows browser and approves how it looks and works.
4. The owner separately approves that deployment.
5. After deploying, the same checks are repeated on the live address.

Tested on 2026-12-29: a page served from WSL opens from Windows at `localhost`.

**Batches.** Phase 0 runs on its own. The owner then sends the remaining phases to the implementer in five groups. Phase 8 is gone: its remaining work is in phases 4 and 6.

| Batch | Phases | Needed from the owner first | Ends with |
|---|---|---|---|
| 1 | 1, 2 | Phase 0 report reviewed | Approval of the look |
| 2 | 3, then 4 | Phase 3 reviewed before phase 4 | A working scanners-only product: vulnerabilities, optimisation suggestions, report |
| 3 | 5, 6 | A free Gemini API key with no billing, and its limits from AI Studio | Model comparison, four agents collaborating |
| 4 | 7 | Approval of batch 3 | Full team of agents |
| 5 | 12, 14 | Choice of voice provider; switch to Opus for the review part | Voice, then ready for use |

Inside a batch, phases run in order. Each one ends with its tests, evidence, commits and a short report. If a phase misses its acceptance criteria, work stops there and the next phase does not start. The full report and the owner's local check come at the end of the batch.

**Skills by default:** backend work uses `fastapi` and `astral`; LangGraph work uses `langchain-build-agent`; frontend work uses `angular-developer`; UI uses `frontend-design`, `ui-ux-pro-max`, then `impeccable`, then `unslop`. Extra skills are named per phase.

## 0. Foundations

**Start here (Sonnet).** The plan was approved on 2026-12-29. Read `architecture.md`, then `security.md`. Work in WSL at `~/projects/TrustLens` and copy `DESIGN.md` and `docs/` into it as the first commit. PostgreSQL 16 must be installed by the owner first. Ask the owner before any deployment, push, sign-up or sending source code out. The Lab test deployment has not been confirmed.

- **Objective:** a working repository in WSL. The Lab test is separate and needs its own confirmation ([details](lab-test-deployment.md)).
- **Modules:** repo root, `backend/`, `frontend/`, `infra/wsl/`, `lab.yml`, CI.
- **Depends on:** plan approval, PostgreSQL 16 installed.
- **Steps:** repo and READMEs; pinned tool installer with digests; CI for lint, types, tests; CI job that builds Angular and publishes two deploy branches (`trustlens`, `trustlens-scanner`). Pushing to GitHub needs the owner's approval first.
- **Skills:** coditas-lab.
- **Tests:** CI green; `lab.yml` checker passes.
- **Accept when:** a fresh WSL checkout installs, starts and passes all checks from the README alone. If the Lab test is confirmed, its measurements are recorded before the first deployment. It must be settled before phase 3 fixes the scanner's sandbox.

## 1. Application skeleton
- **Objective:** sign in and see an empty product, running locally.
- **Modules:** `backend/app/{api,core,db,services}`, `frontend/src/app/{core,layout}`.
- **Depends on:** 0.
- **Steps:** settings, logging, database session, first migration; OIDC, sessions, invites; Angular shell, routes, API client generated from OpenAPI; health check.
- **Tests:** migration up and down; auth and ownership tests per route; shell keyboard test.
- **Accept when:** a Coditas employee can sign in, only an invited one can add a codebase, and any other email is refused. Shown locally with a test sign-in that cannot be enabled outside a local address; with real Coditas sign-in once a Potato client is registered.

## 2. Design system and Optical Bench prototype
- **Objective:** prove the visual identity before building screens on it.
- **Modules:** `frontend/src/app/ui`, `frontend/src/app/bench`, tokens.
- **Depends on:** 1.
- **Steps:** tokens, type, core components; bench scene in Three.js and 2D SVG, driven by a typed event list; component gallery page.
- **Revision:** the first build used flat panels. It is redone in the glass direction of `DESIGN.md` before phase 3 starts, across the shell and every existing screen.
- **Tests:** component and axe tests; text contrast measured on rendered glass; frame-rate measurement on this laptop; reduced-motion and "Still light" tests.
- **Accept when:** all five finding states read correctly in 3D, 2D and text, and **you approve the look**.

## 3. Code intake, runner and sandbox
- **Objective:** a hostile repository or ZIP goes in and a safe, redacted snapshot comes out.
- **Modules:** `backend/app/services/intake`, `runner/{client,sandbox,extract,inventory}`.
- **Depends on:** 1.
- **Steps:** GitHub repository form and fetch (`public`); streamed ZIP upload (`private`); job queue; runner protocol; sandbox profile; extractor; language, framework and manifest detection; Tree-sitter symbol index; redaction; open-source gate; `public` and `private` profiles; the scanner as its own Lab app, after the test deployment has confirmed a sandbox and disk space.
- **Skills:** sharp-edges.
- **Tests:** archive attack corpus (traversal, links, bombs, collisions, encrypted); every sandbox limit; ownership; open-source gate with a private, a missing, an unlicensed and an oversized repository, a redirect to another host, malformed names, and the GitHub limit reached; ZIP upload refused on `public`; hosted mode refused for a ZIP; worker stopped mid-job and restarted; one job delivered twice.
- **Accept when:** every attack archive is refused with a clear reason, and a killed runner's job is picked up again.

## 4. Scanners, findings and scanners-only mode
- **Objective:** a complete, useful product with no AI, covering vulnerabilities and optimisation.
- **Modules:** `runner/scanners/*`, `rules/`, `backend/app/domain/findings`, Home, live check and Report.
- **Depends on:** 2, 3.
- **Steps:** adapters for Opengrep, Bandit, Ruff security rules, Gitleaks, OSV-Scanner, Trivy, Syft; our own taint rules for Python, JavaScript, TypeScript and C#; optimisation checks ([list](agents.md#optimisation-suggestions)); OSV API client with cache; local OSV files for the `private` profile; normalising, fingerprints, de-duplication, status rules; event log and live stream; Markdown report, then deletion of the code; the simple screens of `DESIGN.md` (Home, live check, Report) in place of the side menu, the Theatre and the design gallery.
- **Skills:** fp-check, security-review.
- **Tests:** golden results on PyGoat and NodeGoat; one positive and one negative case per optimisation rule; a scanner failure must show as a gap; stream reconnect; after a report no uploaded file remains on disk or in the database, and a failed report deletes nothing.
- **Accept when:** a lens lights up only after its stage has finished, the page and the downloaded report have the same content, both sample apps complete with traceable findings, optimisation suggestions are listed apart from vulnerabilities and never carry a severity, and making the OSV API unreachable gives "complete with gaps" and never "no issues".

## 5. Model providers and evaluation
- **Objective:** choose models on evidence.
- **Modules:** `backend/app/models/{base,openai_compatible,ollama}`, `evals/`.
- **Depends on:** 4.
- **Steps:** provider interface, strict schemas, free-limit accounting per provider, retries, Gemini adapter first, then Cloudflare and Groq as optional backups, compact profile, notice shown before a hosted run; labelled corpus with true and false findings; compare at least two Gemini models and two local ones, plus the backups if the owner has created those accounts. Needs a free Gemini key, created by the owner.
- **Tests:** recorded-response contract tests; rate-limit simulation; schema validity rate.
- **Accept when:** the report gives precision, recall, cost and time per model, switching provider changes configuration only, and a test proves no request can go beyond a free limit or carry an unmatched file.

## 6. Agent engine
- **Objective:** real collaboration with four agents: Orchestrator, Injection, Dependency, Verification.
- **Modules:** `backend/app/agents/{graph,router,policy,budget,actions,roles}`.
- **Depends on:** 5.
- **Steps:** graph and checkpointer; message router; capability policy; budgets; step loop; challenge rounds; the Double-checking lens with real counts.
- **Skills:** ai-security-skills (agentic-ai-risk-assess, prompt-injection-test).
- **Tests:** permission boundaries, depth and loop limits, resume after a crash, injected instructions, the ablation tests in agents.md.
- **Accept when:** a stored investigation shows a challenge that changed a finding's status, and the ablation tests pass.

## 7. Full specialist team
- **Objective:** add Secrets and Data, Architecture, Exploitability and Optimisation, and link related findings.
- **Depends on:** 6.
- **Tests:** one labelled case set per agent; correlation test needing two agents.
- **Accept when:** each agent contributes at least one correct finding or refutation that no other agent produced on the corpus.

## 12. Voice conversation
- **Objective:** talk about a report the way you would with a colleague.
- **Depends on:** 7, the owner's choice of voice provider, and the WebSocket result from the Lab test.
- **Steps:** voice adapter; the glass blob from `design/simple.html`, moved by real sound levels; captions; interrupting; read-only report functions; the same questions as text.
- **Tests:** no source code or secrets in any request to the provider; one user cannot talk about another user's report; an instruction hidden in a report is not followed; no key, no microphone permission, service busy, connection lost.
- **Accept when:** four spoken questions (the worst problem, why it is a problem, how to fix it, the best way to make it faster) get correct answers on a real report, a follow-up such as "and how do I fix that?" is understood, talking over it stops it, and the delay before it answers is measured and reported.

## 14. Hardening, then Phase C review with Opus
- **Objective:** ready for public use.
- **Depends on:** all.
- **Steps:** load and memory tests on the Lab, dependency and licence audit, accessibility pass, backup and deletion checks, TrustLens scanning itself.
- **Skills:** code-review, security-review, fp-check, impeccable, unslop.

## Later

Not being built now. Do not create tables, routes, menu items, screens or empty modules for these.

### 9. Attack Path Explorer
- **Objective:** follow how findings connect.
- **Depends on:** 7.
- **Tests:** graph queries; list-view parity; 500-node performance.
- **Accept when:** a multi-step path on a sample app can be followed from entry point to impact with evidence at each step.

### 10. Orchestration security analyser
- **Objective:** inspect other people's agent systems.
- **Modules:** `backend/app/workflows/{adapters,rules}`, Agent Architecture Inspector with the Signal Box view.
- **Depends on:** 7.
- **Steps:** JSON adapter, then LangGraph, CrewAI and AutoGen source, then OpenTelemetry traces; permission graph; rules; static and observed labels.
- **Skills:** ai-security-skills (agent-security-audit, multi-agentic-threat-model).
- **Tests:** one vulnerable and one safe fixture per rule and adapter.
- **Accept when:** TrustLens analyses its own agent definition, and no static result is worded as observed behaviour.

### 11. Reports and recordings
- **Objective:** shareable results and a public site.
- **Depends on:** 8, 9.
- **Steps:** HTML, JSON and SARIF versions of the report, with coverage and gaps; publish flow; public gallery; onboarding.
- **Tests:** SARIF schema; anonymous access tests on every route.
- **Accept when:** a signed-out visitor can explore a labelled recording and nothing else.

### 13. Threat Laboratory and reproduction
- **Objective:** make "Reproduced" real.
- **Depends on:** 7, and a runner host with KVM. The Lab is not expected to offer it. This laptop has it inside WSL (`/dev/kvm`, nested virtualisation on), but your user must join the `kvm` group and no VM has been started yet. Many cloud VMs do not offer it, so check before choosing one.
- **First step:** start a minimal microVM and measure its memory and start time. Stop and report if that fails.
- **Steps:** disposable microVM; validation recipes for injection, traversal and deserialisation; evidence capture; laboratory screen.
- **Tests:** VM destroyed after each run; no network; timeout.
- **Accept when:** one known flaw in a sample app is reproduced with stored evidence, and a patched copy is not.

## Testing approach

pytest with a real PostgreSQL 16 for unit, API and integration tests. Vitest for components. Playwright and axe for end-to-end and accessibility. Models are replaced by recorded responses in CI; a separate evaluation run uses real ones. Independent suites run in parallel.
