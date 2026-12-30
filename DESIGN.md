# TrustLens design system: the spectrum

Status: approved by the owner on 2026-12-30. The app itself is the reference. It replaces the graphite and frosted glass look, which is in `docs/archive/DESIGN-glass-2026-12-30.md`.

**Rule for every screen: one main thing, plain words, nothing that needs explaining.** If a screen needs a legend, it is too complicated.

## Idea

Scientists learn what a star is made of by splitting its light and reading the lines. TrustLens does that to code. White light leaves the button you press, a glass ball splits it, and every finding is one line in the spectrum that comes out.

- **Audience:** developers and security engineers deciding what to fix.
- **Character:** exact, calm, vivid in one place.
- **World:** a dark optics room with solid glass and real light.
- **Signature:** the spectrum. Colour means how serious a finding is, and each codebase has its own pattern of lines.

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

## Colour

Colour belongs to the light. Everything else is ink and white.

| Token | Value | Used for |
|---|---|---|
| `ink` | `#050609` | Page |
| `well` / `raised` | `#0B0D13` / `#171B25` | Code and the result / the selected row |
| `line` / `line-strong` | `rgb(226 232 245 / 13%)` / `42%` | Hairlines / the edge of a field |
| `fg` / `fg-secondary` / `fg-muted` | `#F3F5F9` / `#B7BECB` / `#949CAB` | Text, at least 4.5:1 on every surface |

| Kind of finding | Place in the spectrum |
|---|---|
| Worth a look | Violet |
| Low | Blue |
| Way to make it faster | Green |
| Medium | Yellow |
| High | Orange |
| Critical | Red |

A kind is always named in words next to its colour. The main button is white, because the light leaves it. There is one on each screen.

## Type

- **Mona Sans** for everything, a little wider in the large headings. **Commit Mono** for code and paths only. Both are OFL and self-hosted.
- Headings go from 40 px on a phone to 88 px on a wide screen, at weight 500. Body is 16/24, introductions 20/30.
- Sentence case everywhere. No tracked capitals and no small label above every heading.

## Space and shape

- 4 px grid. Page edges are 48 px, and 20 px on a phone. Touch targets are at least 44 px.
- Radius: 16 for fields, 14 for code, 10 for buttons, 8 for the button inside a field.
- Lists have hairlines, not boxes.
- **Screens fit the window's height.** Below 700 pixels high (a laptop with large text, or a browser zoomed in) the same composition gets closer together. A wide window keeps the wide layout when zoomed.
- **Nothing runs into anything else.** Rays that would land outside their strip are not drawn. The report's beam has a lane of its own at the right, which code cannot scroll into. The browser tests check every screen for words, controls and the beam overlapping.

## The light

- `scene/optics.ts` follows rays of single colours through round glass with the laws of refraction and reflection. The glass is tuned so that each colour lands on its own band of the newest report.
- The glass is lit as a solid: it reflects soft lamps, shows the room upside down through it, and stands on a polished floor where there are no words below it.
- From 1280 px wide the light crosses the screen. Below that it falls down the page, and the reports show their spectrum first. The live check has its lenses side by side from 640 px and one below the other on a phone.
- **It keeps moving.** The ball floats a few pixels, the lamps turn, waves run along the light, and the ball leans towards the pointer. The rays are traced again for each picture, about 30 times a second.
- On a slow computer the picture gets smaller to keep the movement smooth. Without a graphics card it is redrawn a few times a second.

## Motion

- One curve: `cubic-bezier(0.22, 1, 0.36, 1)`. Press 140 ms, layout 320 ms.
- **Stage finished:** the light runs from one lens to the next in 1.4 s. This happens only when a stored event says the stage finished. It never moves on a timer.
- **Stopped or failed:** the light is dim and still. **Connection lost:** it stands still until the connection is back.
- "Still light" in the account menu stops all movement and is remembered. Reduced motion does the same.

## Screens

| Screen | Main job | What is on it |
|---|---|---|
| Home | Start a check | One field for a public GitHub repository (a ZIP on `private`), "Check it", and your reports, each with its spectrum |
| Live check | See where it has got to | Repository, stage name, one line about what is happening, one lens for each stage, "Stop" |
| Result (on the same screen) | Get the report | The spectrum, the numbers, "Read it here", "Download report" |
| Report | Read it | The spectrum and the number of each kind. Choosing a kind lists its findings. The open finding shows the lines, why it matters and how to fix it, and a beam from its line in the spectrum lands on the faulty line of code. Then what it is built with and what was not checked |
| People | Invite colleagues | Hidden while every employee may check code |

The header has the logo, Home, the voice button and the account menu. There is no side menu.

### Voice

"Talk to me" in the header opens a full screen: a glass ball with sheets of coloured light turning inside it, on a floor with a line of light across the whole screen. Below it are one word for what it is doing, the captions, the suggested questions and the field. Everything is centred on the ball.

| State | The ball and the line |
|---|---|
| Listening | Calm. The light rises with your voice and runs in to the ball |
| Thinking | The sheets of light wind tighter and turn faster |
| Speaking | The light rises with the voice and runs out from the ball |
| Reconnecting, or no microphone | Still and dimmed, with one line saying what to do |

- Its movement comes from real sound levels, from the microphone or from the reply. Never from a random pattern.
- The captions have a space of their own between the ball and the questions. A long reply scrolls inside it and follows the voice.
- Tapping the ball, or talking over it, stops the reply. Escape ends the conversation and turns the microphone off.
- Captions are always on. Suggested questions can be tapped, so it works without a microphone.
- Reduced motion: the ball stands still and the line of light follows the sound less.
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

- The light is WebGL 2 with no library. Text is HTML and stays sharp. Drawing stops when the tab is hidden.
- Without WebGL, show the same stages as a plain SVG line with circles.
- Breakpoints: 640, 800, 1100, 1280. Checked from 360 to 2560 px.
- WCAG 2.2 AA. Every action works from the keyboard. A new stage is announced politely, once.

## Review for every screen

Build, run in the browser, take screenshots at 390, 1024, 1536 and 1920 px, then critique with impeccable, clean up with unslop, check with axe and keyboard, and refine.
