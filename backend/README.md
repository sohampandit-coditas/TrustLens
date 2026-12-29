# TrustLens backend

FastAPI on Python 3.12, managed with [uv](https://docs.astral.sh/uv/). It serves the API under `/api/v1` and, when the frontend has been built, the Angular app on `/`.

## What exists

| Routes under `/api/v1` | Who | Behaviour |
|---|---|---|
| `GET /health` | Anyone | 200 after a `SELECT 1`, 503 if PostgreSQL cannot be reached |
| `GET /auth/options`, `/auth/login`, `/auth/callback` | Anyone | OpenID Connect code flow with PKCE |
| `POST /auth/test-login` | This machine only | Password-less sign-in when `TEST_SIGN_IN` is on |
| `POST /auth/logout`, `GET /me` | Signed in | |
| `/projects`, `/projects/{id}` | Members | Each member sees only their own |
| `GET, POST /invites` | Owner | Single-use links that expire after 7 days |

Errors are RFC 9457 problem details and lists use cursor paging. Every unsafe request from a signed-in user needs the `X-XSRF-TOKEN` header. `tests/test_access.py` lists every route with who may call it, and fails when a new route is missing from the list.

## Layout

`app/api` routes, `app/core` settings, `app/db` database access. `domain` holds plain rules such as who may add a codebase, `services` the work behind the routes. `agents`, `models`, `voice`, `workflows` and `reports` are empty until their phase. `domain` must never import from the web, database or model layers.

## Settings

Read from the environment or from `backend/.env`. See [.env.example](.env.example).

| Name | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | `postgresql:///trustlens` | libpq URL. The default uses the local socket as your user |
| `FRONTEND_DIST` | `../frontend/dist/trustlens/browser` | Built frontend. Ignored if the folder is missing |
| `PUBLIC_URL` | `http://localhost:8000` | Address people open |
| `SESSION_SECRET` | random at each start | Signs the sign-in cookie, hashes IPs in the audit log |
| `OWNER_EMAILS` | none | Addresses that become owners |
| `POTATO_CLIENT_ID`, `POTATO_CLIENT_SECRET` | none | Coditas sign-in |
| `TEST_SIGN_IN` | off | Local only |
| `LOG_LEVEL` | `INFO` | Logs are one JSON object per line |

## Database

Alembic migrations are in `migrations/`. `start.sh` and the Lab release step run `alembic upgrade head`. After changing `app/db/models.py`:

```bash
uv run alembic revision --autogenerate -m "what changed"
```

The API client the frontend uses is generated from the OpenAPI schema: run `../scripts/generate-api.sh` after changing a route. The check script fails if it is out of date.

## Develop

With the frontend dev server ([frontend](../frontend/README.md)) in another terminal, run from this folder:

```bash
uv sync
uv run uvicorn app.main:app --reload --port 8000
```

Checks: `../scripts/check.sh backend`. Tests need a real PostgreSQL 16 (`TEST_DATABASE_URL`, default `postgresql:///trustlens_test`).
