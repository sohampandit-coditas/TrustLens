# TrustLens backend

FastAPI on Python 3.12, managed with [uv](https://docs.astral.sh/uv/). It serves the API under `/api/v1` and, when the frontend has been built, the Angular app on `/`.

## What exists

| Route | Behaviour |
|---|---|
| `GET /api/v1/health` | 200 `{"status": "ok", "database": "ok"}` after a `SELECT 1`. 503 problem details if PostgreSQL cannot be reached |

## Layout

`app/api` routes, `app/core` settings, `app/db` database access. `domain`, `services`, `agents`, `models`, `voice`, `workflows` and `reports` are empty until their phase. `domain` must never import from the web, database or model layers.

## Settings

Read from the environment or from `backend/.env`. See [.env.example](.env.example).

| Name | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql:///trustlens` | libpq URL. The default uses the local socket as your user |
| `FRONTEND_DIST` | `../frontend/dist/trustlens/browser` | Built frontend. Ignored if the folder is missing |

## Develop

With the frontend dev server ([frontend](../frontend/README.md)) in another terminal, run from this folder:

```bash
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Checks: `../scripts/check.sh backend`. Tests need a real PostgreSQL 16 (`TEST_DATABASE_URL`, default `postgresql:///trustlens_test`).
