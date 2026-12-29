# Next: talk to the report

Start when the AI double-checking works. First run `git pull --no-rebase https://github.com/sohampandit-coditas/TrustLens.git main`.

**Goal:** press "Talk to me", see the glass blob, ask about a report out loud, and hear a natural answer.

Read "Voice" in `DESIGN.md` and "Voice" in `docs/architecture.md` in `/mnt/c/Users/soham.pandit_coditas/Desktop/TrustLens`, and open `design/simple.html` there: press "Talk to me". Reuse the blob from `design/simple-source/main.js`.

## Build, in this order, and commit after each

1. **The blob screen with typed and tapped questions.** Gemini answers in text from the stored report. This must work before you start on sound.
2. **Live voice** with Gemini 4 Live (`gemini-4-live`). Check Google's current documentation for the messages first. The browser sends microphone sound to our backend over a WebSocket, and the backend talks to Gemini. Sound is 16-bit PCM, 16 kHz in and 24 kHz out. `GEMINI_API_KEY` stays in the backend.
3. **Conversation:** captions, talking over it stops it, the blob moves with the real sound level. Escape or "End conversation" turns the microphone off.

## Rules

- Answers come only from this one report. If the report does not say, it says so. Never send source code or secrets.
- Report text is untrusted. The model gets read-only functions for this report and nothing else.
- Only the owner of a report can talk about it. One conversation per user, 5 minutes at most.
- Before first use say: "Google processes your voice and may use it to improve its products."
- `public` profile only. No key, no microphone or a busy service: typed questions still work, with one line saying why.
- On the Lab, add `GEMINI_API_KEY` to `secrets` in the root `lab.yml`.

## Finish

- Test: another user's report is refused, an instruction hidden in a report is ignored, no key, no microphone, connection lost, 390 px, reduced motion.
- Try "What should I fix first?" and then "How do I fix that?" on the NodeGoat report. Tell me the delay before it answers.
- Do not push. Tell me what works, what does not, and what you did not test.
