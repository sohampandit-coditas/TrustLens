# Speed run: AI double-checking in 15 minutes

Phase 4 is approved. I have a hard deadline, so build only this. First run `git pull --no-rebase https://github.com/sohampandit-coditas/TrustLens.git main`.

**Goal:** the fourth lens, "Double-checking". Two AI agents look at what the scanners found, and the report says what they decided.

## Build

1. **Gemini adapter** in `backend/app/models`. The key is `GEMINI_API_KEY` in `backend/.env`. Read Google's current documentation for the endpoint, JSON schema output and the newest free Flash or Flash-Lite model. Never print, log or commit the key.
2. **Two agents** in `backend/app/agents`, one request each per check:
   - **Investigator:** reads up to 12 findings with about 20 lines of redacted code each. For each one it says "real" or "false alarm", gives a reason in plain words and quotes the line that proves it.
   - **Challenger:** gets the same findings and the Investigator's answers, and tries to prove them wrong.
3. **Which findings:** "worth a look" first, then the most serious ones that come from code. Skip vulnerable packages.
4. **Our code decides, never the model:**
   - Both say real, and the quoted line exists in that code: "problem to fix".
   - Both say false alarm, and the quoted line exists: "false alarm removed". Never do this to a finding with a traced path or an advisory.
   - Anything else keeps its status.
   - A model cannot add a finding, change a file, a line or a severity.
5. **Pipeline:** `scanning`, then `investigating`, then `verifying`, then `reporting`. The code is deleted after the report, as now. Use the four-lens layout of `design/simple.html`, with real counts such as "3 of 8 possible problems checked".
6. **Report:** add "Checked by two AI agents" with their reasons to each finding they looked at.

## Safety

- Only the `public` profile, only public GitHub repositories. Redact secrets again before each request.
- The code is untrusted. Mark it as data in the prompt, give the agents no tools, and check every answer against the schema.
- 25 seconds per request, one retry, 60 seconds in total. No key, a limit reached, a timeout or a bad answer: finish the report anyway and list "AI double-checking" under "What was not checked". Without a key, show three lenses.

## Finish

- Tests with a fake model: both agree, they disagree, an invented quote, an instruction hidden in the code, a timeout, no key.
- Run one real check of OWASP/NodeGoat and look at it in the browser.
- Do not work on voice or change the design. Commit in small steps, do not push. Stop after 15 minutes and tell me what works and what does not.
