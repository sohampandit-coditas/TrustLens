# TrustLens frontend

Angular 22 (standalone, zoneless, signals) with Tailwind CSS 4 and Vitest.

## What exists

Sign-in, the shell, the design gallery at `/gallery` (tokens, core components and the optical bench driven by labelled sample events), the Command Centre (empty until there are investigations), projects, people and a system status screen. `src/app/core/api` is generated from `openapi.json` by [scripts/generate-api.sh](../scripts/generate-api.sh); do not edit it.

## Layout

`src/app/features/<screen>` screens, `src/app/core` app-wide services, `src/app/layout` shell, `src/app/ui` shared components, `src/app/bench` the optical bench.

## The bench

`src/app/bench` draws a list of typed events (`events.ts`). `state.ts` turns them into findings and `beam.ts` into path shapes; the 2D (SVG), 3D (three.js) and text views all read those, so they cannot disagree. three.js is downloaded only when the 3D view opens, and, with Still light on, renders only when something changes. The resting drift is drawn at 30 frames a second at the screen's own resolution; a playing replay aims for 60 and lowers the resolution if it has to. `sample-events.ts` is invented data for the gallery and must always be shown with its label.

## Develop

Start the backend on port 8000, then from this folder:

```bash
npm ci
npm start
```

Open http://localhost:4200. `/api` is proxied to port 8000.

Node 22.22.3 or newer is required. The installer in [infra/wsl](../infra/wsl/README.md) provides one; `. ../scripts/env.sh` puts it on your `PATH`.

Checks: `../scripts/check.sh frontend` (unit tests) and `../scripts/check.sh e2e` (Playwright and axe, in `e2e/`). Production build: `npm run build`, written to `dist/trustlens/browser`.
