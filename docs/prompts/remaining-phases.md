# TrustLens: the remaining phases (5, 6, 7, 12, 14)

Work in WSL at `~/projects/TrustLens`. First run:

    git pull --no-rebase https://github.com/sohampandit-coditas/TrustLens.git main

That brings in the login fix, the new sign-in page, buttons in place of text links, and any public repository being accepted.

The newest plan is in `/mnt/c/Users/soham.pandit_coditas/Desktop/TrustLens`. Read `docs/roadmap.md` (phases 5, 6, 7, 12, 14), `docs/agents.md`, `docs/architecture.md`, `docs/security.md` and `DESIGN.md` there, and copy any that are newer than yours. Where they disagree with this prompt, this prompt wins.

Do the phases in order. Finish one, with its tests passing and commits made, before you start the next. Phases 9, 10, 11 and 13 are not being built: no tables, routes, menu items or empty files for them.

## Rules for every phase

- **Scanning and AI have different rules.** Any public GitHub repository can be scanned. Code goes to Gemini only if the repository also has an approved open-source licence. The old list is in git: `git show 400d11f:backend/app/domain/intake.py` (`OPEN_LICENCES`). For other repositories, finish the report with the scanners and list "AI double-checking" under "What was not checked", with the reason.
- Free models only. Never go past a free limit. No key, a limit reached, a timeout or a bad answer: finish the report without AI and say so in it.
- Redact secrets before every request. Keys stay in the backend. Never print, log or commit one. `GEMINI_API_KEY` is in `backend/.env`; if it is missing, ask me to add it.
- Code, reports and scanner output are untrusted. Mark them as data in every prompt and check every answer against its schema.
- Our code decides a finding's status, never the model. A model cannot add a file, a line, an advisory or a severity. Never make up findings, quotes or test results.
- An agent never gets more permissions than the one that gave it the work.
- Never build, install or run the code being checked.
- Screens stay simple, in plain words, with the glass lenses and moving light. Agents are not shown working. Navigation and actions look like buttons, not underlined text.
- Run it locally and look at every changed screen in a real browser, at 390 px and 1440 px. Do not push or deploy. Pushing to `main` deploys the live site.

## Phase 5: models

Build the provider interface, the Gemini adapter, strict answer schemas, retries and counting against the free limits. If the speed-run AI work is already there, build on it.

Make a small labelled set of true and false findings from NodeGoat and PyGoat, and compare at least two free Gemini models on it. Read Google's current documentation for the model names and limits.

**Done when:** a table gives correct answers, missed problems, false alarms, time and requests used for each model; changing the model only changes configuration; a test proves that no request can pass a free limit or carry code from a repository the AI rule excludes.

## Phase 6: four agents

Use LangGraph for Orchestrator, Injection, Dependency and Verification, as described in `docs/agents.md`: messages between them, permissions, budgets, a challenge round, and carrying on after a crash. Add the "Double-checking" lens with real counts.

**Done when:** a saved check shows a challenge that changed a finding's status; an instruction hidden in the code is ignored; limits on depth and loops hold; a check stopped halfway resumes; and a comparison shows what the agents add: the same labelled set with scanners only, with one agent, and with all four.

**Stop here.** Show me screenshots and the model table, and wait for my yes.

## Phase 7: the full team

Add Secrets and Data, Architecture, Exploitability and Optimisation, and link findings that belong together.

**Done when:** each new agent has its own test cases and finds or disproves at least one thing no other agent did. If one does not, tell me, and do not hide it. Check that a whole run still fits in the free limits.

## Phase 12: talk to the report

Follow `docs/prompts/next-voice.md`: typed questions first, then live voice with the glass blob, captions and interrupting. Voice gets the report's words only, never source code.

**Done when:** on the NodeGoat report these get correct answers by voice: the worst problem, why it is a problem, how to fix it, and the best way to make it faster. "And how do I fix that?" is understood, talking over it stops it, and you have measured the delay before it answers.

**Stop here.** Show me, and wait for my yes.

## Phase 14: ready for use

1. Fix the browser tests. On 2026-12-29, 9 of 15 failed on GitHub:
   - Text too faint (the test wants 4.5): "Use your Coditas account." on the sign-in card, and "problems to fix" and "ways to make it faster" on the result.
   - Two sign-ins timed out, probably because the sign-in page keeps drawing on a computer without a graphics card. When drawing is very slow, show the light already arrived and stop the movement.
   - The movement test after a lost connection, and opening the code of a finding in the report.
   Fix the cause. Do not loosen or skip a test.
2. Measure memory and time with three checks started together. The Lab gives each app a medium container.
3. Check that the code is gone from disk and database after a report, after a failed check and after a stopped one.
4. Go through every screen with the keyboard only, and with reduced motion.
5. Update packages with known problems, and `THIRD-PARTY-NOTICES.md`.
6. Let TrustLens check its own repository, and tell me what it finds.

Then stop. I will have Opus do the security review.

## After each phase, tell me

What works, what does not, what you did not test, and the test numbers. Keep it short and in plain words.
