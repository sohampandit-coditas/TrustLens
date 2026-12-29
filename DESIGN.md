# TrustLens design system: the optical bench

Status: simplified by the owner on 2026-12-29. Reference: `design/simple.html`, a clickable demo of all three screens. It replaces `design/theatre-live.html` and the Agent Operations Theatre; the earlier design is in `docs/archive/DESIGN-theatre-2026-12-29.md`.

**Rule for every screen: one main thing, plain words, nothing that needs explaining.** If a screen needs a legend, it is too complicated.

## Idea

TrustLens is an instrument for bringing a claim into focus. A codebase goes in as light. Four round lenses focus it, one for each stage, and it ends as a narrow bright line in the report.

- **Audience:** developers and security engineers deciding what to fix.
- **Character:** exact, calm, tactile.
- **World:** an optics laboratory. Anodised metal, engraved scales, coated glass, one beam.
- **Signature:** focus means progress. Each finished stage makes the light narrower, and the last lens sends it into the report.

## Words

Use the right-hand column everywhere a person reads, including the report. The left-hand names stay in code and the database.

| In the code | On screen |
|---|---|
| Command Centre | Home |
| Investigation | Check |
| Finding, category `security` | Problem |
| Finding, category `optimisation` | Way to make it faster |
| Validated | Problem to fix |
| Detected, Needs Investigation | Worth a look: we could not confirm it |
| False Positive | False alarm removed |
| Coverage gap | What was not checked |

Names of agents and scanners do not appear on Home or the live check. The report may name the scanner that found a problem.

## Colour tokens

Graphite surfaces are lighter than the near-black that generated dashboards tend to use, so the light has something to fall on. Text on glass sits on a moving background, so it uses the lighter `glass-text` values and is measured on the rendered screen.

| Token | Value | Contrast on `plate` |
|---|---|---|
| `bench` (page) | `#1C1F23` | |
| `plate` (panel) | `#24282D` | |
| `raised` (menu, selected row) | `#2E3339` | |
| `line` / `line-strong` | `#3A4047` / `#6B737D` | 3.1 (`line-strong`) |
| `text` / `text-secondary` / `text-muted` | `#ECEEF0` / `#B6BCC3` / `#959CA5` | 12.7 / 7.7 / 5.3 |
| `glass-text` / `-secondary` / `-muted` | `#F1F3F5` / `#CDD3DA` / `#B4BBC4` | at least 4.5 where measured on glass |
| `beam` | `#6AA5FF` | 6.0 |
| `sev-critical` / `high` / `medium` / `low` | `#FF6B6B` / `#F59A4A` / `#E6C04C` / `#93A9BD` | 5.3 / 6.8 / 8.5 / 6.1 |

Primary button: `text` fill with `bench` text, one per screen. Links and focus rings: `beam`. The light is one colour, blue with a white core. On glass, buttons are raised glass with `glass-text`. All text pairs pass 4.5:1 on all three surfaces.

## Type

- **Sofia Sans** for the interface, with its Semi Condensed width for dense tables. **Commit Mono** for code and paths only. Both are OFL and self-hosted.
- Scale: 12/16, 13/20, 15/22 (body), 18/26, 24/30, 32/36, 48/50. Weights 400, 500 and 600. Tabular figures in tables.
- Sentence case everywhere. No tracked capitals and no small label above every heading.

## Space, shape, depth

- 4 px grid: 4, 8, 12, 16, 24, 32, 48, 64. Rows 36, inputs 40, touch targets at least 44 on touch screens.
- Radius: 14 for glass panels, 8 for controls and rows, 10 for the code well.
- One light source, upper left.

### Glass

At most two plates on a screen: the header, and one panel (your reports, the result, or the report). Everything else sits directly on the scene.

- **Body:** a graphite tint at 30 to 65% over a 26 px backdrop blur, so the scene behind shows as colour and never as detail.
- **Edge:** a 1.5 px rim, bright at the upper left. Where a beam enters a plate, the rim and the glass near that point take the beam's colour.
- **Depth:** one soft neutral shadow under each plate. Code sits in a recessed dark well.
- **Limits:** no glass on glass. Rows, lists and tables inside a plate are flat. Dense tables use an opaque `plate` well.
- **Machined metal** is for things you operate or read off: mounts, rails, engraved scales. It was tried for the panels and competed with the bench.

### Background

Home and the live check share one scene, so pressing "Check it" starts the light with no page change. The report and People use the same scene, still and out of focus.

## Motion

- One curve: `cubic-bezier(0.22, 1, 0.36, 1)`. Press 140 ms, menus 180 ms, layout 320 ms, focus change 600 ms.
- **Stage finished:** the light runs from one lens to the next in 1.4 s and lights its ring. This happens only when a stored event says the stage finished. It never moves on a timer.
- **Working:** the ring of the current lens breathes slowly and light drifts along the beam.
- **Home, stopped, failed or finished:** nothing pulses.
- A "Still light" control on every screen with moving light stops it and is remembered. It is separate from pausing the investigation.
- All motion stops when the tab is hidden.
- Reduced motion: a still picture. The lens lights up and the words change, with no travel.

## Screens

| Screen | Main job | What is on it |
|---|---|---|
| Home | Start a check | One field for a public GitHub repository (a ZIP on `private`), "Check it", and your reports |
| Live check | See where it has got to | Repository, stage name, one line about what is happening, four lenses, "Stop" |
| Result (on the same screen) | Get the report | Three numbers, "Download report", "Read it here" |
| Report | Read it | The stored Markdown as a page: problems, ways to make it faster, worth a look, what was not checked. Each problem opens to show the lines, why it matters and how to fix it |
| People | Invite colleagues | Owner only, reached from the account menu |

The header has the logo, Home, the voice button and the account menu. There is no side menu. The voice button appears only once voice works (phase 12).

### Voice

"Talk to me" in the header opens a full screen over the blurred scene: a drop of liquid glass with light turning inside it, one word for what it is doing, the caption, and "End conversation". Reference: `design/simple.html`.

| State | The blob |
|---|---|
| Listening | Calm. Ripples move inward with your voice |
| Thinking | Draws in and swirls faster |
| Speaking | Swells and ripples with its own voice |
| Reconnecting, or no microphone | Still and dimmed, with one line saying what to do |

- Its movement comes from real sound levels, from the microphone or from the reply. Never from a random pattern.
- This is the one place with three light colours (blue, teal, violet), so it is the most colourful thing in the app.
- Tapping the blob, or talking over it, stops the reply. Escape ends the conversation and turns the microphone off.
- Captions are always on. Suggested questions can be tapped, so it works without a microphone.
- Reduced motion: the blob keeps its shape and only its brightness follows the sound.
- The voice sounds friendly and speaks in short sentences. It says it is an AI if asked.

### Stages

| Lens | Stored status | Line under the title |
|---|---|---|
| Getting the code | `queued`, then download and unpacking | "Waiting for the scanner" or "Downloading the public copy from GitHub" |
| Scanning | `scanning` | "Looking for security problems and slow code" |
| Double-checking | `investigating`, `verifying` | "3 of 8 possible problems checked", from real counts |
| Writing the report | `reporting`, `purging` | "Putting the results in plain words", then "Deleting the code" |

Without AI there is no double-checking, so that lens is left out and three remain. Never show a stage that will not run.

| When | Title | Line | The light |
|---|---|---|---|
| Finished | Ready | "The code has been deleted. Your report is kept." Only after deletion is confirmed | Reaches the report |
| Finished with gaps | Ready, with gaps | Names what was not checked | Reaches the report |
| AI allowance used up | Paused | When it continues | Stays at the current lens, dimmed |
| Stopped | Stopped | What was kept or deleted | Dimmed |
| Failed | Could not finish | What went wrong and what to do | Dimmed at the lens where it failed |

### Problems and ways to make it faster

Two separate lists, problems first. A problem has a severity word in its severity colour. A way to make it faster has an effect word in plain text and says "Not measured".

## Technical rules

- The scene is Three.js. Targets on Intel Iris Xe: 60 fps at 1080p and under 200 draw calls including the glow passes. The demo measured 60 fps at 1536 by 864 with 191 calls and its resolution at 88%. Resolution never drops below 70%. Text is HTML and stays sharp. Rendering stops when nothing moves.
- Without WebGL, show the same four stages as a plain SVG line with circles.
- Breakpoints: 640, 1024, 1440. On a phone the camera follows the current lens and only its name shows.
- WCAG 2.2 AA. Every action works from the keyboard. A new stage is announced politely, once.

## Review for every screen

Build, run in the browser, take screenshots at 390, 1024 and 1440 px, then critique with impeccable, clean up with unslop, check with axe and keyboard, and refine.
