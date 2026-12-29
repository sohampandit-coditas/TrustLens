from typing import Literal

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.api.deps import SettingsDep
from app.api.problems import Problem, problem_response
from app.db.health import database_is_reachable

router = APIRouter(tags=["health"])


class Health(BaseModel):
    status: Literal["ok"] = "ok"
    database: Literal["ok"] = "ok"


@router.get("/health", response_model=Health, responses={503: {"model": Problem}})
def read_health(settings: SettingsDep) -> Health | JSONResponse:
    if database_is_reachable(settings.database_url):
        return Health()
    return problem_response(503, "The database cannot be reached.")
