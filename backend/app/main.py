from fastapi import APIRouter, FastAPI, HTTPException
from fastapi.routing import APIRoute

from app.api import auth, checks, codebases, health, invites, me, projects, runner, talk
from app.api.middleware import register_middleware
from app.api.problems import register_problem_handlers
from app.core.config import get_settings
from app.core.logging import configure_logging

settings = get_settings()
configure_logging(settings.log_level)


def operation_id(route: APIRoute) -> str:
    """Route function names become the method names of the generated client."""
    return route.name


# The interactive docs load their scripts from a public CDN, so they stay off.
app = FastAPI(
    title="TrustLens",
    openapi_url="/api/v1/openapi.json",
    docs_url=None,
    redoc_url=None,
    generate_unique_id_function=operation_id,
)
register_problem_handlers(app)
register_middleware(app)

api = APIRouter(prefix="/api/v1")
for module in (health, auth, me, invites, projects, codebases, checks, talk):
    api.include_router(module.router)
app.include_router(api)
app.include_router(runner.router, prefix="/api")


@app.get("/api/{path:path}", include_in_schema=False)
def unknown_api_path() -> None:
    """Without this, a browser asking for a missing API path gets the frontend shell."""
    raise HTTPException(404)


if settings.frontend_dist.is_dir():
    app.frontend("/", directory=settings.frontend_dist, fallback="index.html")
