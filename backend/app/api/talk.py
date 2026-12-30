"""Talking about one report: typed questions, and a live voice. Only its owner may."""

import logging
import uuid
from collections.abc import Iterator
from contextlib import suppress
from typing import Annotated, Literal

import httpx
from fastapi import APIRouter, Depends, HTTPException, WebSocket
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.checks import may_watch
from app.api.deps import InvestigationDep, MemberDep, SessionDep, SettingsDep
from app.core.config import Settings, get_settings
from app.core.security import SESSION_COOKIE
from app.db.models import Report
from app.db.session import get_engine
from app.domain.access import Role, can_add_codebase
from app.models.gateway import Gateway, NoAnswer
from app.models.ledger import Ledger, Limits, Spent
from app.models.setup import gateway
from app.services import talk, voice
from app.services.accounts import find_session

router = APIRouter(tags=["talk"])
logger = logging.getLogger(__name__)

NO_SERVICE = "No AI service is set up here, so questions cannot be answered."
#: One conversation at a time for each person. The web app runs as one process.
talking: set[uuid.UUID] = set()


class Turn(BaseModel):
    who: Literal["you", "trustlens"]
    text: str = Field(max_length=1200)


class Question(BaseModel):
    question: str = Field(min_length=1, max_length=voice.QUESTION_LIMIT)
    history: list[Turn] = Field(default=[], max_length=8)


class Reply(BaseModel):
    answer: str = Field(max_length=1200)


class TalkState(BaseModel):
    typed: bool
    voice: bool


def talk_gateway(settings: SettingsDep) -> Iterator[Gateway]:
    chosen = settings.model_copy(update={"model_name": settings.talk_model_name})
    with httpx.Client(base_url=settings.model_url) as client:
        made = gateway(chosen, client)
        made.max_output_tokens = 1200
        yield made


def _enabled(settings: Settings) -> bool:
    return settings.profile == "public" and settings.gemini_api_key is not None


def _written(session: Session, investigation_id: uuid.UUID) -> None:
    query = select(Report.id).where(Report.investigation_id == investigation_id)
    if session.scalar(query) is None:
        raise HTTPException(404, "There is no report yet.")


@router.get("/investigations/{investigation_id}/talk")
def read_talk(investigation: InvestigationDep, settings: SettingsDep) -> TalkState:
    enabled = _enabled(settings)
    return TalkState(typed=enabled, voice=enabled and settings.voice_conversations_per_day > 0)


@router.post("/investigations/{investigation_id}/ask")
def ask_report(
    body: Question,
    investigation: InvestigationDep,
    session: SessionDep,
    model: Annotated[Gateway, Depends(talk_gateway)],
) -> Reply:
    _written(session, investigation.id)
    data = {
        "report": talk.digest(session, investigation.id),
        "conversation_so_far": [turn.model_dump() for turn in body.history],
        "question": body.question,
    }
    identifier = investigation.id
    # Nothing is held open in the database while the model thinks.
    session.commit()
    try:
        return model.about_report(talk.INSTRUCTIONS, data, Reply, identifier)
    except NoAnswer as error:
        raise HTTPException(503, f"No answer: {error}") from error


@router.get("/talk")
def read_talk_all(user: MemberDep, settings: SettingsDep) -> TalkState:
    enabled = _enabled(settings)
    return TalkState(typed=enabled, voice=enabled and settings.voice_conversations_per_day > 0)


@router.post("/talk/ask")
def ask_all(
    body: Question,
    user: MemberDep,
    session: SessionDep,
    model: Annotated[Gateway, Depends(talk_gateway)],
) -> Reply:
    data = {
        "reports": talk.overview(session, user.id),
        "conversation_so_far": [turn.model_dump() for turn in body.history],
        "question": body.question,
    }
    session.commit()
    try:
        return model.about_report(talk.INSTRUCTIONS + talk.ACROSS, data, Reply, None)
    except NoAnswer as error:
        raise HTTPException(503, f"No answer: {error}") from error


def _member(token: str) -> bool:
    with Session(get_engine()) as session:
        login = find_session(session, token)
        return login is not None and can_add_codebase(Role(login.user.role))


def _prepare(
    token: str, investigation_id: uuid.UUID | None, settings: Settings
) -> tuple[uuid.UUID, str]:
    """Who is talking and what the model is told. Counts one conversation."""
    with Session(get_engine()) as session:
        login = find_session(session, token)
        assert login is not None  # noqa: S101  (may_watch has checked)
        user = login.user_id
        if investigation_id is None:
            told = f"{talk.ACROSS}\n\nReports:\n{talk.overview(session, user)}"
        else:
            _written(session, investigation_id)
            told = f"\n\nReport:\n{talk.digest(session, investigation_id)}"
        instructions = talk.INSTRUCTIONS + told
    limits = Limits(3, 60_000, settings.voice_conversations_per_day)
    Ledger(get_engine(), limits).reserve(
        settings.voice_model_name, len(instructions) // 3, 0, investigation_id
    )
    return user, instructions


@router.websocket("/talk")
async def talk_live_all(websocket: WebSocket) -> None:
    await _live(websocket, None)


@router.websocket("/investigations/{investigation_id}/talk")
async def talk_live(websocket: WebSocket, investigation_id: uuid.UUID) -> None:
    await _live(websocket, investigation_id)


async def _live(websocket: WebSocket, investigation_id: uuid.UUID | None) -> None:
    settings = websocket.app.dependency_overrides.get(get_settings, get_settings)()
    origin, host = websocket.headers.get("origin"), websocket.headers.get("host")
    # Browsers do not apply CORS to sockets, so another site's page is turned away here.
    cross = origin is not None and origin.partition("://")[2] != host
    token = websocket.cookies.get(SESSION_COOKIE)
    if investigation_id is None:
        allowed = bool(token) and await run_in_threadpool(_member, token)
    else:
        allowed = bool(token) and await run_in_threadpool(may_watch, token, investigation_id)
    if cross or not token or not allowed:
        await websocket.close(code=4404)
        return
    await websocket.accept()
    user: uuid.UUID | None = None
    try:
        if not _enabled(settings) or settings.gemini_api_key is None:
            await websocket.send_json({"type": "over", "reason": NO_SERVICE})
            return
        user, instructions = await run_in_threadpool(_prepare, token, investigation_id, settings)
        if user in talking:
            user = None
            reason = "You already have a conversation open."
            await websocket.send_json({"type": "over", "reason": reason})
            return
        talking.add(user)
        await voice.converse(
            websocket,
            settings.gemini_api_key.get_secret_value(),
            settings.voice_model_name,
            instructions,
        )
    except (Spent, HTTPException) as error:
        logger.info("voice refused: %s", type(error).__name__)
        reason = "Voice is not available just now. Typed questions may still work."
        await websocket.send_json({"type": "over", "reason": reason})
    finally:
        if user:
            talking.discard(user)
        with suppress(RuntimeError):
            await websocket.close()
