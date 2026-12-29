# Build phases 3 and 4: a working scanner without AI

**Changed on 2026-12-29: do phase 3 only, then stop.** The seven fixes are done. The screens are being simplified, so phase 4 is replaced by `phase-4-simple-screens.md`. Ignore the phase 4 section below, and do no more design work.

I approve the look from phase 2 once the seven fixes below are in. It stays dark. The scope is now narrower: vulnerabilities, optimisation suggestions, voice and the Theatre.

By the end of these two phases I want to sign in on my laptop, enter a GitHub repository, watch it being scanned, and read real vulnerabilities and optimisation suggestions with the code beside them. No AI yet.

## Read first

The planning folder is `/mnt/c/Users/soham.pandit_coditas/Desktop/TrustLens`. Copy its `DESIGN.md` and everything in `docs/` over the copies in the repository and commit that first. Then read, in this order:

1. `docs/roadmap.md`: phases 3 and 4, and the "Later" section.
2. `docs/security.md`: all of it.
3. `docs/architecture.md`: profiles, topology and code layout.
4. `docs/data-and-api.md`: tables, status transitions, runner API.
5. `docs/agents.md`: "Finding status rules", "Scanners-only mode" and "Optimisation suggestions".

Build nothing from "Later": no tables, routes, menu items, screens or empty modules. Remove the empty `backend/app/workflows` module. In the sample events, replace the "AI Agent Security" lens with "Optimisation".

If a document contradicts another, or something in them cannot work, stop and ask me.

## First: seven fixes to the Theatre

Do these before phase 3, commit them, and include before and after screenshots at 1536 by 864 in your report.

1. **Agent notes belong to one finding.** With "Untrusted data deserialised" selected, Verification still says "Reproduced a finding" and Exploitability "Refuted a claim". Those come from other findings. Under each lens show only what that agent did for the selected finding, or nothing.
2. **Make the bench bigger.** With a finding selected it fills about 60% of the space between the plates, and the mock-up fills about 90%. Move the colour key to the upper right as in the mock-up, and let the back of the bench reach up behind the title area.
3. **Lens names:** remove the dark boxes behind them and use a soft text shadow. Keep every name readable: at least 4.5:1, measured on the rendered picture.
4. **2D view:** the light line from the menu crosses the text of the findings table. Do not draw it over text. Stop it at the plate's edge.
5. **1024 by 768:** the note under Injection is cut off at the bottom of the window. The menu shows a thick default scrollbar; use a thin one in the glass colours.
6. **Smoothness while playing:** I measured 30 frames a second during a replay in the app's built-in browser, on this laptop, at 1536 by 864. The target is 60. Measure it in Edge and tell me the real number. If it is under 55, find the slowest part before lowering the resolution further. The resting drift may stay at 30.
7. **"Reproduced" is no longer in scope.** Remove it from the sample findings, colour key, status list and gallery. The first sample finding becomes Validated with a sharp blue beam.

## Phase 3: get code in safely

Follow the roadmap. These points matter most:

- **GitHub repository name on `public`, ZIP on `private`.** Each profile refuses the other form.
- **Never run the code being analysed.** No installs, builds or lifecycle scripts, anywhere.
- **The sandbox must fail closed.** Use bubblewrap with systemd limits. If the host cannot provide it, use Landlock with process limits. If neither works, refuse to scan and say why. Never scan without a sandbox.
- **The scanner is a separate process** with only its runner token: no database access, no model or voice keys.
- Redact secrets in the runner, before anything is sent to the backend.

Finish phase 3 with its tests and evidence before starting phase 4. If it misses its acceptance criteria, stop and tell me.

## Phase 4: findings I can use

- **Vulnerabilities:** the scanners and rules listed in the roadmap. A scanner that fails, times out or gives an unreadable report is shown as a gap. It is never shown as "no issues".
- **Optimisation:** the checks in `docs/agents.md`. Each rule needs one case it must catch and one it must leave alone. Suggestions have an expected effect and say "Not measured". They never have a severity.
- **Vulnerabilities and optimisations stay apart** in every list and in the report, vulnerabilities first.
- **Report, then delete.** Write the Markdown report, read it back, then delete the code. If the report fails, delete nothing.
- **Screens:** Command Centre, Code Inspector, Investigation Workspace and Report, in the approved glass look and with real data. The bench shows real scanner events in scanners-only mode, as pipeline stages and never as agents.
- **Report screen:** shows the stored Markdown file as a readable page, with a button to download the `.md`. The page and the file have the same content. Treat text that came from the analysed code as untrusted: no raw HTML, no remote images. Keep it dark for now; a white design for this page comes later.
- Never invent a finding, a line number or scanner output. If a screen has no data, show its empty state.

## Tests that must pass

- Every attack archive in the roadmap is refused with a clear reason.
- Inside the sandbox: no network, no reading of the home folder, no writing outside the output folder, and memory, process and time limits all hold.
- A worker killed halfway through has its job picked up again, and a job delivered twice is stored once.
- PyGoat and NodeGoat both complete. NodeGoat must include the three `eval` findings in `contributions.js`, lines 32 to 34.
- With `api.osv.dev` unreachable, the result is "complete with gaps".
- After a report, no analysed file remains on disk or in the database.
- One user cannot open another user's project, investigation, file or report.

## How to work

- Use the skills named in the roadmap for each phase. Check the installed version of a library before using its API.
- Commit in small steps. Ask me before adding a service, a paid product or an account.
- The only outside addresses the app may call are `api.github.com`, `codeload.github.com` and `api.osv.dev`. To OSV send package names and versions only.
- Run it locally. Do not deploy, push, or create anything on Coditas Lab. Hosting the scanner there waits for a separate test that I have not approved yet.

## Check and show me

Test it yourself in a real browser first, then stop. Do not start phase 5. Give me:

- the command to start it, the local address, and exactly what to click;
- screenshots of each new screen at 390, 1024 and 1440 px, with real results;
- for PyGoat and NodeGoat: vulnerabilities and optimisations found, gaps, and time taken;
- ten findings you checked by hand, saying which were wrong;
- the test results, including any that failed or were skipped;
- anything missing or different from the plan, and why.
