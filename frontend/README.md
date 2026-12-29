# TrustLens frontend

Angular 22 (standalone, zoneless, signals) with Tailwind CSS 4 and Vitest.

## What exists

Sign-in, the shell, the Command Centre (empty until there are investigations), projects, people and a system status screen. `src/app/core/api` is generated from `openapi.json` by [scripts/generate-api.sh](../scripts/generate-api.sh); do not edit it.

## Layout

`src/app/features/<screen>` screens, `src/app/core` app-wide services, `src/app/layout` shell, `src/app/ui` shared components, `src/app/bench` the optical bench.

## Develop

Start the backend on port 8000, then from this folder:

```bash
npm ci
npm start
```

Open http://localhost:4200. `/api` is proxied to port 8000.

Node 22.22.3 or newer is required. The installer in [infra/wsl](../infra/wsl/README.md) provides one; `. ../scripts/env.sh` puts it on your `PATH`.

Checks: `../scripts/check.sh frontend` (unit tests) and `../scripts/check.sh e2e` (Playwright and axe, in `e2e/`). Production build: `npm run build`, written to `dist/trustlens/browser`.
