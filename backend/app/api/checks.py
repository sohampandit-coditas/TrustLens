"""A check: one repository, looked at once. What the screens read."""

import asyncio
import uuid
from datetime import datetime
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, HTTPException, Response, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.api.deps import InvestigationDep, IpHashDep, MemberDep, SessionDep, SettingsDep
from app.api.paging import Limit, Page, read_page
from app.core.security import SESSION_COOKIE
from app.db.models import AgentEvent, Codebase, Investigation, Project, Report, User
from app.db.session import get_engine
from app.domain.access import Role, can_add_codebase
from app.domain.intake import RUNNING, BadName, Mode, kept_from_models, parse_repository
from app.services import audit, events, intake, jobs
from app.services.accounts import find_session
from app.services.github import github_client
from app.services.storage import Storage

router = APIRouter(tags=["checks"])

#: How often the stream looks for new events, and says it is still there.
POLL_SECONDS = 0.5
PING_SECONDS = 10


class CheckInput(BaseModel):
    repository: str = Field(min_length=3, max_length=140)


class Counts(BaseModel):
    problems: int
    faster: int
    worth_a_look: int
    false_alarms: int


class Checked(BaseModel):
    checked: int
    total: int


class Stack(BaseModel):
    """What the code is written in and built with, as the scan counted it."""

    #: Language name to number of files.
    languages: dict[str, int]
    frameworks: list[str]
    files: int
    lines: int


class CheckOut(BaseModel):
    id: uuid.UUID
    repository: str
    status: str
    #: Why it failed, or what it is waiting for.
    reason: str | None
    #: Stages that have finished: code, scan, check, report. Only stored events put one here.
    stages: list[str]
    counts: Counts | None
    #: Whether agents double-check this one, and how far they are.
    double_checked: bool
    progress: Checked | None
    stack: Stack | None
    gaps: list[str]
    created_at: datetime
    updated_at: datetime
    last_seq: int


def describe(session: Session, investigation: Investigation) -> CheckOut:
    codebase = investigation.codebase
    last = select(func.max(AgentEvent.seq)).where(AgentEvent.investigation_id == investigation.id)
    progress = session.scalar(
        select(AgentEvent.payload)
        .where(AgentEvent.investigation_id == investigation.id, AgentEvent.type == "check.progress")
        .order_by(AgentEvent.seq.desc())
        .limit(1)
    )
    return CheckOut(
        id=investigation.id,
        repository=codebase.source_repo or codebase.project.name,
        status=investigation.status,
        reason=investigation.reason or codebase.reason,
        stages=events.finished_stages(session, investigation),
        counts=investigation.counts and Counts(**investigation.counts),
        double_checked=investigation.mode == Mode.HOSTED,
        progress=progress and Checked(**progress),
        stack=codebase.inventory
        and Stack(
            languages=codebase.inventory.get("languages", {}),
            frameworks=codebase.inventory.get("frameworks", []),
            files=codebase.inventory.get("file_count", 0),
            lines=codebase.inventory.get("line_count", 0),
        ),
        gaps=investigation.gaps,
        created_at=investigation.created_at,
        updated_at=investigation.updated_at,
        last_seq=session.scalar(last) or 0,
    )


def mine(user: User):
    return (
        select(Investigation)
        .join(Codebase, Codebase.id == Investigation.codebase_id)
        .join(Project)
        .where(Project.owner_id == user.id)
    )


@router.post("/checks", status_code=202)
def start_check(
    body: CheckInput,
    user: MemberDep,
    session: SessionDep,
    settings: SettingsDep,
    client: Annotated[httpx.Client, Depends(github_client)],
    ip_hash: IpHashDep,
) -> CheckOut:
    """One press: the project, the code and the run. A running check is returned, not doubled."""
    if settings.profile != "public":
        raise HTTPException(409, "This installation checks uploaded ZIP files, not repositories.")
    try:
        owner, repo = parse_repository(body.repository)
        name = f"{owner}/{repo}"
        # Two presses at once must not make two projects.
        session.execute(select(User.id).where(User.id == user.id).with_for_update())
        running = session.scalar(
            mine(user).where(
                func.lower(Project.name) == name.lower(), Investigation.status.in_(RUNNING)
            )
        )
        if running:
            return describe(session, running)
        intake.check_allowance(session, user, Storage(settings.data_dir))
        project = session.scalar(
            select(Project)
            .where(Project.owner_id == user.id, func.lower(Project.name) == name.lower())
            .order_by(Project.created_at)
            .limit(1)
        )
        if project is None:
            project = Project(owner_id=user.id, name=name)
            session.add(project)
            session.flush()
        codebase = intake.from_github(session, client, project, name, None, None)
        session.flush()
        # A repository still waiting for GitHub has no licence yet: the worker decides then.
        may = settings.gemini_api_key and (
            codebase.licence is None or not kept_from_models(codebase.origin, codebase.licence)
        )
        mode = Mode.HOSTED if may else Mode.SCANNERS_ONLY
        investigation = jobs.start(session, codebase, user, mode)
    except intake.Refused as refusal:
        raise HTTPException(refusal.status, str(refusal)) from refusal
    except BadName as error:
        raise HTTPException(422, str(error)) from error
    events.status_changed(session, investigation)
    audit.record(session, "check_started", str(investigation.id), ip_hash, user.id)
    session.commit()
    return describe(session, investigation)


@router.get("/checks")
def list_checks(
    user: MemberDep, session: SessionDep, cursor: str | None = None, limit: Limit = 20
) -> Page[CheckOut]:
    rows, next_cursor = read_page(session, mine(user), Investigation, cursor, limit)
    return Page(items=[describe(session, row) for row in rows], next_cursor=next_cursor)


@router.get("/checks/{investigation_id}")
def read_check(investigation: InvestigationDep, session: SessionDep) -> CheckOut:
    return describe(session, investigation)


@router.get(
    "/investigations/{investigation_id}/report",
    response_class=Response,
    responses={200: {"content": {"text/markdown": {"schema": {"type": "string"}}}}},
)
def read_report(
    investigation: InvestigationDep, session: SessionDep, download: bool = False
) -> Response:
    text = session.scalar(
        select(Report.markdown).where(Report.investigation_id == investigation.id)
    )
    if text is None:
        raise HTTPException(404, "There is no report yet.")
    headers = {}
    if download:
        # Repository names hold only letters, digits, dot, dash and underscore.
        name = (investigation.codebase.source_repo or "code").rsplit("/", 1)[-1]
        headers["Content-Disposition"] = f'attachment; filename="{name}-report.md"'
    return Response(text, media_type="text/markdown; charset=utf-8", headers=headers)


def may_watch(token: str | None, investigation_id: uuid.UUID) -> bool:
    with Session(get_engine()) as session:
        login = find_session(session, token) if token else None
        if login is None or not can_add_codebase(Role(login.user.role)):
            return False
        query = mine(login.user).where(Investigation.id == investigation_id)
        return session.scalar(query) is not None


def events_after(investigation_id: uuid.UUID, seq: int) -> list[dict[str, Any]]:
    with Session(get_engine()) as session:
        query = (
            select(AgentEvent)
            .where(AgentEvent.investigation_id == investigation_id, AgentEvent.seq > seq)
            .order_by(AgentEvent.seq)
        )
        return [
            {
                "seq": event.seq,
                "type": event.type,
                "at": event.created_at.isoformat(),
                "data": event.payload,
            }
            for event in session.scalars(query)
        ]


@router.websocket("/investigations/{investigation_id}/stream")
async def stream(websocket: WebSocket, investigation_id: uuid.UUID, after: int = 0) -> None:
    """Stored events in order. A client that reconnects with `after` misses nothing."""
    origin, host = websocket.headers.get("origin"), websocket.headers.get("host")
    # Browsers do not apply CORS to sockets, so another site's page is turned away here.
    cross = origin is not None and origin.partition("://")[2] != host
    token = websocket.cookies.get(SESSION_COOKIE)
    if cross or not await run_in_threadpool(may_watch, token, investigation_id):
        await websocket.close(code=4404)
        return
    await websocket.accept()
    closed = asyncio.create_task(_until_closed(websocket))
    quiet = 0.0
    try:
        while not closed.done():
            found = await run_in_threadpool(events_after, investigation_id, after)
            for event in found:
                await websocket.send_json(event)
                after = event["seq"]
            quiet = 0.0 if found else quiet + POLL_SECONDS
            if quiet >= PING_SECONDS:
                await websocket.send_json({"type": "ping"})
                quiet = 0.0
            await asyncio.wait({closed}, timeout=POLL_SECONDS)
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        closed.cancel()


async def _until_closed(websocket: WebSocket) -> None:
    try:
        while True:
            await websocket.receive_text()
    except (WebSocketDisconnect, RuntimeError, KeyError):
        return
