from typing import Annotated, Literal

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.core.config import Settings, get_settings
from app.db.health import database_is_reachable

router = APIRouter()

SettingsDep = Annotated[Settings, Depends(get_settings)]


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    database: Literal["ok"] = "ok"


class Problem(BaseModel):
    """RFC 9457 problem details."""

    type: str = "about:blank"
    title: str
    status: int
    detail: str


@router.get("/health", response_model=Health, responses={503: {"model": Problem}})
def read_health(settings: SettingsDep) -> Health | JSONResponse:
    if database_is_reachable(settings.database_url):
        return Health()
    problem = Problem(
        title="Service Unavailable", status=503, detail="The database cannot be reached."
    )
    return JSONResponse(problem.model_dump(), 503, media_type="application/problem+json")
