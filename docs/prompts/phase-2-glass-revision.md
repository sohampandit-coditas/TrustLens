# Revise phase 2: the glass look

I have seen a new direction for the look and want it across the whole app. Redo the visual part of phase 2 to match it. Do not start phase 3. If you have already started it, commit that work on its own branch first and tell me.

## Read first

The planning folder is `/mnt/c/Users/soham.pandit_coditas/Desktop/TrustLens`. Copy its `DESIGN.md` and `docs/roadmap.md` over the ones in the repository; they replace the older versions. Then look at these files in its `design` folder:

- `theatre-glass.png`: the target, as a still.
- `theatre-live.html`: the target, moving. One file that opens in any browser. Take your own screenshots of it to compare against.
- `theatre-live-source/main.js` and `page.html`: the readable source. It is a mock-up: take the lighting, materials, beam shaders, camera fitting and glass CSS from it, and write proper typed Angular code around them. Do not paste it in whole, and do not copy its page zoom.

## Build

1. **Tokens and glass.** Update `styles.css` with the glass colours, radii and one glass panel class from `DESIGN.md`. It replaces `.panel`. Use it for every main region, never inside another glass panel.
2. **Shell.** The left menu becomes a glass plate floating over the background. When a project is open, the menu lists its findings, each with a small beam shaped by its status. Do not show menu items for screens that do not exist yet.
3. **Bench scene.** Replace the contents of `bench/scene.ts` with the scene in the mock-up: breadboard table, two rails with engraved scales, round lens mounts, flowing beams, light on the table, glow. It shows the selected finding's beam; the other findings are chosen from the list beside it.
4. **Mounts come from data.** The scene takes a list of mounts (id, label, state, front or back row). Scanners-only mode passes the four existing stations. The agent investigation in phase 6 and later passes the agents. Extend the event types for agents without breaking the existing ones.
5. **Light fibre.** One component draws the light from the selected row to the bench, and from the bench to the line of code it is about. It must follow resizing and scrolling, and it is hidden from screen readers.
6. **Exchange and timeline.** Build the message exchange and the engraved timeline as components, driven by the event list.
   The header names the current stage beside the step count, as in the `DESIGN.md` layout ("Verifying", then "18 of 23"). The mock-up leaves the stage name out by mistake. The stage, the step count, the line under each lens, the finding's status and the timeline marks all come from events and update as events arrive. None of it is fixed text. Scrubbing the timeline back shows what each of them said at that moment.
7. **Every existing screen.** Apply the look to sign-in, Command Centre, Projects, People, System status and the gallery, using the rules for screens without a bench. Keep their content, features and order.
8. **Gallery.** Show the full Theatre layout there with sample events, permanently labelled as sample data. The real Theatre is still phase 8.

## Rules that must hold

- The bench draws nothing that no stored event says happened. Keep `events.ts`, `state.ts` and their tests as the source of truth. All five finding states must still read correctly in 3D, 2D and text, including broken light for Needs Investigation and scattered light for False Positive. The mock-up only shows Validated, so design the other four and show me each one.
- White light means Reproduced only. Beam colours are for evidence only.
- Slow drift shows direction. Bright pulses travel only while an investigation is running.
- A "Still light" control stops all moving light and is remembered. Reduced motion does the same and starts in 2D. Everything stops when the tab is hidden.
- Text is HTML, never drawn in the canvas. Measure its contrast on the rendered glass, at the brightest place it can sit, and keep it at 4.5:1 or better.
- Everything works from the keyboard, and the layout works at 390, 1024 and 1440 px. Below 1024 px, use the 2D bench above the messages.
- Without WebGL or backdrop blur, the app stays readable: solid panels and the 2D bench.

## Speed

Target 60 frames a second on this laptop's Intel Iris Xe at 1080p, and under 200 draw calls. The mock-up reaches 60 in a 1536 × 730 window, but only by lowering its 3D resolution to between 72% and 85%, and it uses about 280 draw calls. What I learned from measuring it:

- The glow was the largest cost. Run it at under half resolution.
- Backdrop blur made no measurable difference.
- A mirrored copy of the scene for reflections cost frames and added little. Leave it out.
- Merge the still parts (table, rails, mounts) and use instancing for repeated ones.
- Render shadows once, not every frame.

Load Three.js only when the bench opens, as now.

## Check and show me

Run the existing tests, add tests for the new components, "Still light" and reduced motion, and run axe on every screen. Then run it locally and stop. Do not deploy or push. Give me:

- the local address and what to click;
- screenshots of every screen at 390, 1024 and 1440 px, and the bench in all five states;
- measured frame rate, resolution and draw calls;
- the lowest contrast you measured and where;
- anything you left out or that differs from the mock-up, and why.

Commit in small steps. Wait for my approval of the look before phase 3.
