from fastapi import FastAPI, HTTPException

from app.api import health
from app.core.config import get_settings

# The interactive docs load their scripts from a public CDN, so they stay off.
app = FastAPI(title="TrustLens", openapi_url="/api/v1/openapi.json", docs_url=None, redoc_url=None)
app.include_router(health.router, prefix="/api/v1")


@app.get("/api/{path:path}", include_in_schema=False)
def unknown_api_path() -> None:
    """Without this, a browser asking for a missing API path gets the frontend shell."""
    raise HTTPException(404)


frontend_dist = get_settings().frontend_dist
if frontend_dist.is_dir():
    app.frontend("/", directory=frontend_dist, fallback="index.html")
