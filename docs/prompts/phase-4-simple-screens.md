# Build phase 4: the scanner results, on simple screens

I looked at the Theatre and it is too complicated. The app becomes three simple screens. By the end of this phase I want to type a GitHub repository, watch the light pass through the lenses, and download a real report. No AI yet.

Phase 3 is approved. If anything from it is unfinished or a test is failing, tell me first.

## Read first

The planning folder is `/mnt/c/Users/soham.pandit_coditas/Desktop/TrustLens`. Copy its `DESIGN.md`, `docs/` and `design/simple.html` with `design/simple-source/` into the repository and commit that first. If you changed a document in the repository during phase 3, merge your change and do not overwrite it. Then read:

1. `DESIGN.md`: all of it. It has changed a lot.
2. `design/simple.html`: open it in a browser and click through Home, the check, the result and the report. This is the look I want. The source is in `design/simple-source/`.
3. `docs/roadmap.md`: phase 4 and "Later".
4. `docs/agents.md`: "Finding status rules", "Scanners-only mode" and "Optimisation suggestions".
5. `docs/security.md` and `docs/data-and-api.md`.

If a document contradicts another, or something cannot work, stop and ask me.

## Part 1: the simple screens

- **Home:** one field for the repository, "Check it", and my reports. Pressing "Check it" starts the light on the same screen, with no page change. Create the project for a repository automatically the first time it is checked.
- **Live check:** the round lenses in one row, the stage name, one line about what is happening, and "Stop". In this phase there is no AI, so there are three lenses: Getting the code, Scanning, Writing the report.
- **Result:** three numbers, "Download report" and "Read it here". If something could not be confirmed, add a fourth line, "worth a look".
- **Report:** the stored Markdown shown as a page, with the same content as the downloaded file. Text from the analysed code is untrusted: no raw HTML, no remote images.
- **People** stays for the owner, reached from the account menu with "Sign out", "Still light" and "System status".
- Use the plain words from `DESIGN.md`. No agent names, colour key, timeline, 2D and 3D switch or side menu.
- **Reuse** your scene, lens and glass code. Then remove what nothing uses any more: the back row of lenses, exchange, timeline, sample agent events, the text and table views, the Theatre and the design gallery, with their tests. List what you removed.
- Hide the voice button until voice works. The voice screen in the demo is for phase 12, so do not build it now.

**The light must be honest.** A lens lights up only when a stored event says its stage finished. No timers and no made-up percentages. Build every row of the "When" table in `DESIGN.md`: finished, finished with gaps, stopped and failed. "Paused" comes with the AI in phase 5.

## Part 2: real results

- **Security problems:** the scanners and rules listed in the roadmap. A scanner that fails, times out or gives an unreadable result is listed under "What was not checked". It is never shown as "no problems".
- **Ways to make it faster:** the checks in `docs/agents.md`. Each rule needs one case it must catch and one it must leave alone. They have an effect, no severity, and say "Not measured".
- Keep the two lists apart, problems first, on the page and in the file.
- Each problem says in plain words what is wrong, where (file and line, with the code), why it matters and how to fix it.
- **Report, then delete.** Write the Markdown report, read it back, then delete the code. If the report fails, delete nothing.
- Never invent a problem, a line number or scanner output.

## Tests that must pass

- PyGoat and NodeGoat both complete. NodeGoat must include the three `eval` problems in `contributions.js`, lines 32 to 34.
- With `api.osv.dev` unreachable, the result is "Ready, with gaps".
- After a report, no analysed file remains on disk or in the database.
- One user cannot open another user's check or report.
- Reloading the page during a check shows the right stage. Losing the connection stops the movement until it is back.
- Reduced motion, keyboard use, an axe check, and text contrast of at least 4.5:1 measured on the rendered screens.
- 60 frames a second in Edge on this laptop at 1536 by 864. Tell me the real number.

## How to work

- Use the skills named in the roadmap. Check the installed version of a library before using its API.
- Commit in small steps. Ask me before adding a service, a paid product or an account.
- The only outside addresses the app may call are `api.github.com`, `codeload.github.com` and `api.osv.dev`. To OSV send package names and versions only.
- Run it locally. Do not deploy, push or create anything on Coditas Lab.

## Check and show me

Test it yourself in a real browser first, then stop. Do not start phase 5. Give me:

- the command to start it, the local address, and exactly what to click;
- screenshots of each screen at 390, 1024 and 1440 px, with real results;
- the two downloaded reports, for PyGoat and NodeGoat, and how long each check took;
- ten problems you checked by hand, saying which were wrong;
- the test results, including any that failed or were skipped;
- anything missing or different from the plan, and why.
