# TrustLens design system: the optical bench

Status: built in phase 2 and shown at `/gallery`; the look awaits the owner's approval.

## Idea

TrustLens is an instrument for bringing a claim into focus. A vulnerability is a path of light from source to sink, and agents are the elements it passes through.

- **Audience:** developers and security engineers deciding what to fix.
- **Character:** exact, calm, tactile.
- **World:** an optics laboratory. Anodised metal, engraved scales, coated glass, one beam.
- **Signature:** focus means verification.

## Light has a meaning

| Light | Meaning |
|---|---|
| Teal | Deterministic scanner evidence |
| Blue | Traced data flow |
| Violet | AI interpretation |
| White | Reproduced: the colours recombine |

| Finding status | Path | Marker |
|---|---|---|
| Detected | Wide, diffuse | Open ring |
| Needs Investigation | Diffuse, broken where evidence is missing | Half ring |
| Validated | Narrow and sharp | Filled disc |
| Reproduced | Narrow, white | Disc with crosshair |
| False Positive | Scatters and stops at the element that refuted it | Struck ring |

The status word always appears beside the marker. Text is never blurred. Severity has its own scale and never uses beam colours.

## Colour tokens

Graphite surfaces are lighter than the near-black that generated dashboards tend to use, so the light has something to fall on.

| Token | Value | Contrast on `plate` |
|---|---|---|
| `bench` (page) | `#1C1F23` | |
| `plate` (panel) | `#24282D` | |
| `raised` (menu, selected row) | `#2E3339` | |
| `line` / `line-strong` | `#3A4047` / `#6B737D` | 3.1 (`line-strong`) |
| `text` / `text-secondary` / `text-muted` | `#ECEEF0` / `#B6BCC3` / `#959CA5` | 12.7 / 7.7 / 5.3 |
| `beam-scanner` | `#45C4B0` | 6.9 |
| `beam-trace` | `#6AA5FF` | 6.0 |
| `beam-ai` | `#A890FF` | 5.7 |
| `sev-critical` / `high` / `medium` / `low` | `#FF6B6B` / `#F59A4A` / `#E6C04C` / `#93A9BD` | 5.3 / 6.8 / 8.5 / 6.1 |

Primary button: `text` fill with `bench` text. Links and focus rings: `beam-trace`. Beam colours are otherwise reserved for evidence. All text pairs pass 4.5:1 on all three surfaces.

## Type

- **Sofia Sans** for the interface, with its Semi Condensed width for dense tables. **Commit Mono** for code and paths only. Both are OFL and self-hosted.
- Scale: 12/16, 13/20, 15/22 (body), 18/26, 24/30, 32/36, 48/50. Weights 400, 500 and 600. Tabular figures in tables.
- Sentence case everywhere. No tracked capitals and no small label above every heading.

## Space, shape, depth

- 4 px grid: 4, 8, 12, 16, 24, 32, 48, 64. Rows 36, inputs 40, touch targets at least 44 on touch screens.
- Radius: 3 for controls, 6 for panels, 0 for full-height regions. Machined parts have small radii.
- Depth comes from surface steps and one top-edge highlight. One light source, upper left. Glass is used only on lens elements in the bench scene.
- Panels share edges, like plates on a bench. No grid of floating cards.

## Motion

- One curve: `cubic-bezier(0.22, 1, 0.36, 1)`. Press 140 ms, menus 180 ms, layout 320 ms, focus change 600 ms.
- Automatic motion happens only when a backend event arrives. An idle investigation is still.
- Reduced motion: state changes are instant, and the bench uses its 2D view.

## Screens

| Screen | Main job | Key content | Empty or failed state |
|---|---|---|---|
| Security Command Centre | Decide what to look at next | Findings that need a decision, running investigations, coverage gaps, severity over time | Add a GitHub repository or open a recording |
| Agent Operations Theatre | Watch the investigation | Bench scene, message thread, selected agent's task and evidence, timeline scrubber | Scanners-only: pipeline stages, no agents |
| Code Inspector | Read the evidence in place | Source with the path drawn through its lines, step-by-step trace, evidence rail | File too large, or language with limited coverage |
| Agent Architecture Inspector | See what each agent may do | Signal Box diagram, permissions, static and observed findings | Import a definition, with an example |
| Attack Path Explorer | Follow how issues connect | Cytoscape graph, filters, search, evidence drawer, list view | No linked findings |
| Investigation Workspace | Work a finding to a decision | Finding list, claim, evidence for and against, disagreement, status history | Nothing left to decide |
| Threat Laboratory | Test a claim | Validation attempts, method, isolation level, result, logs | Validator offline |
| Security Reports | Hand over results | Summary, findings, coverage and gaps, export to HTML, JSON, SARIF | No completed investigation |
| Voice Analyst | Ask about what is on screen | Push-to-talk dock on every screen, transcript, linked answers | Text input when voice is unavailable |

### Agent Operations Theatre

```
+--------------------------------------------------------------+
| PyGoat, investigation 4    Verifying    18 of 23    Pause     |
+------------------------------------------+-------------------+
|                                          | Verification to   |
|   source o~~~[ Injection ]~~~[ Expl. ]   | Injection         |
|                     \            |       | challenges        |
|          [Secrets]   [ Verification ]    | finding 12        |
|                             |            |-------------------|
|                          sink o          | Evidence          |
|                                          | app.py line 57    |
+------------------------------------------+-------------------+
| timeline  |--.--.-..--|-----.---|     scans, messages, status |
+--------------------------------------------------------------+
```

Agents are lens mounts on a rail. A delegation sends light along the rail, evidence adds its colour, a challenge inserts a filter, and a verdict sharpens or scatters the beam. Every movement maps to a stored event, and clicking it opens that event. Recordings show a permanent "Recording, date" label beside the title.

### Signal Box view (permissions and delegation only)

Trust zones are track sections. An agent holds a route before it can use a tool. States: clear, held, refused. A refused route shows which rule refused it. A delegation chain draws each hand-over with the permissions that were dropped.

## Technical rules

- The bench is Three.js, loaded only on its route, with an equivalent 2D SVG view. Targets on Intel Iris Xe: 60 fps at 1080p, under 150 draw calls. Rendering stops when nothing changes.
- Cytoscape graphs always have a keyboard-accessible list view.
- Breakpoints: 640, 1024, 1440. Below 1024 the theatre becomes the 2D bench above the message thread.
- WCAG 2.2 AA. Every action works from the keyboard. New messages are announced politely, in batches.

## Review for every screen

Build, run in the browser, take screenshots at 390, 1024 and 1440 px, then critique with impeccable, clean up with unslop, check with axe and keyboard, and refine.
