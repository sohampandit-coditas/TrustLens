# TrustLens frontend

Angular 22 (standalone, zoneless, signals) with Tailwind CSS 4 and Vitest.

## What exists

One screen at `/` that asks `GET /api/v1/health` and says whether the API and the database are reachable. The colours are the surface tokens from [DESIGN.md](../DESIGN.md). Type, components and the bench arrive in phase 2.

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

Checks: `../scripts/check.sh frontend`. Production build: `npm run build`, written to `dist/trustlens/browser`.
