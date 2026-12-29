"""The scanner's API. It has its own token and no access to anything a person can do."""

import hmac
import time
import uuid
from typing import Annotated, BinaryIO, Literal

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.api.deps import SessionDep, SettingsDep
from app.core.config import Settings
from app.core.security import digest, keyed_digest
from app.db.models import ScanJob
from app.domain.intake import InvestigationStatus, JobStatus, Origin
from app.services import events, intake, jobs, results
from app.services.github import github_client
from app.services.storage import Storage

router = APIRouter(prefix="/runner/v1", tags=["runner"], include_in_schema=False)

LONG_POLL_SECONDS = 25


def runner_token(settings: SettingsDep, authorization: Annotated[str, Header()] = "") -> str:
    expected = settings.runner_token.get_secret_value() if settings.runner_token else None
    scheme, _, supplied = authorization.partition(" ")
    if not expected or scheme != "Bearer" or not hmac.compare_digest(supplied, expected):
        raise HTTPException(401, "Unknown scanner.")
    return expected


TokenDep = Annotated[str, Depends(runner_token)]


def job_token(job_id: uuid.UUID, secret: str) -> str:
    return keyed_digest(str(job_id), secret)


def leased_job(
    job_id: uuid.UUID,
    token: TokenDep,
    session: SessionDep,
    x_job_token: Annotated[str, Header()] = "",
) -> ScanJob:
    """A scanner may touch only a job it was given the token for."""
    if not hmac.compare_digest(x_job_token, job_token(job_id, token)):
        raise HTTPException(403, "That job was not given to you.")
    job = session.get(ScanJob, job_id)
    if job is None:
        raise HTTPException(404, "No such job.")
    return job


JobDep = Annotated[ScanJob, Depends(leased_job)]


class ClaimRequest(BaseModel):
    sandbox: str | None = Field(default=None, max_length=32)
    reason: str | None = Field(default=None, max_length=1000)


class JobOut(BaseModel):
    id: uuid.UUID
    token: str
    origin: str
    owner: str | None = None
    repo: str | None = None
    commit: str | None = None


@router.post("/jobs/claim", response_model=None)
def claim_job(
    body: ClaimRequest,
    token: TokenDep,
    session: SessionDep,
    settings: SettingsDep,
    client: Annotated[httpx.Client, Depends(github_client)],
    wait: Annotated[int, Query(ge=0, le=LONG_POLL_SECONDS)] = LONG_POLL_SECONDS,
) -> JobOut | Response:
    storage = Storage(settings.data_dir)
    jobs.sweep(session, storage)
    deadline = time.monotonic() + wait
    while True:
        intake.resolve_waiting(session, client)
        runner = jobs.seen(session, digest(token), body.sandbox, body.reason)
        job = jobs.claim(session, runner)
        if job:
            codebase = job.investigation.codebase
            owner, _, repo = (codebase.source_repo or "").partition("/")
            out = JobOut(
                id=job.id,
                token=job_token(job.id, token),
                origin=codebase.origin,
                owner=owner or None,
                repo=repo or None,
                commit=codebase.source_commit,
            )
            session.commit()
            return out
        session.commit()
        if time.monotonic() >= deadline:
            return Response(status_code=204)
        time.sleep(1)


@router.get("/jobs/{job_id}/archive")
def read_archive(job: JobDep, settings: SettingsDep) -> FileResponse:
    codebase = job.investigation.codebase
    path = Storage(settings.data_dir).upload(codebase.id)
    if codebase.origin != Origin.ZIP or not path.is_file():
        raise HTTPException(404, "There is no uploaded archive for this job.")
    return FileResponse(path, media_type="application/zip")


@router.post("/jobs/{job_id}/heartbeat", status_code=204)
def heartbeat(job: JobDep, session: SessionDep) -> None:
    jobs.heartbeat(job)
    session.commit()


class Stage(BaseModel):
    stage: Literal["scanning"]


@router.post("/jobs/{job_id}/stage", status_code=204)
def post_stage(body: Stage, job: JobDep, session: SessionDep) -> None:
    """The code has arrived and been unpacked, so the first stage is over."""
    if job.status == JobStatus.LEASED and job.investigation.status == InvestigationStatus.SCANNING:
        events.stage_finished(session, job.investigation, "code")
        session.commit()


class Stored(BaseModel):
    result: str


@router.post("/jobs/{job_id}/result")
async def post_result(
    request: Request, job: JobDep, session: SessionDep, settings: SettingsDep
) -> Stored:
    declared = request.headers.get("content-length", "")
    limit = results.REPORT_LIMIT + results.SNAPSHOT_LIMIT
    if not declared.isdigit() or int(declared) > limit:
        raise HTTPException(413, "The result is too large.")
    async with request.form(max_files=2, max_fields=1) as form:
        report, snapshot = form.get("report"), form.get("snapshot")
        if not isinstance(report, UploadFile):
            raise HTTPException(422, "The report is missing.")
        data = await report.read(results.REPORT_LIMIT + 1)
        if len(data) > results.REPORT_LIMIT:
            raise HTTPException(413, "The report is too large.")
        return await run_in_threadpool(
            _store,
            session,
            settings,
            job.id,
            data,
            snapshot.file if isinstance(snapshot, UploadFile) else None,
        )


def _store(
    session: Session, settings: Settings, job_id: uuid.UUID, data: bytes, snapshot: BinaryIO | None
) -> Stored:
    try:
        report = results.Report.model_validate_json(data)
    except ValidationError as error:
        raise HTTPException(422, "The report is not in the expected form.") from error
    job = jobs.locked(session, job_id)
    if job is None:
        raise HTTPException(404, "No such job.")
    try:
        outcome = jobs.finish(session, Storage(settings.data_dir), job, report, snapshot)
    except results.BadResult as error:
        session.rollback()
        raise HTTPException(422, str(error)) from error
    session.commit()
    return Stored(result=outcome)
