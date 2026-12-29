"""Adding code to a project, and following what happens to it."""

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import delete, select
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.api.deps import (
    CodebaseDep,
    InvestigationDep,
    IpHashDep,
    MemberDep,
    ProjectDep,
    SessionDep,
    SettingsDep,
)
from app.api.paging import Limit, Page, read_page
from app.db.models import Codebase, Finding, Investigation, Project, Report, Runner
from app.domain.intake import BadName, Mode
from app.services import audit, intake, jobs, pipeline
from app.services.github import github_client
from app.services.storage import Storage

router = APIRouter(tags=["codebases"])

GithubDep = Annotated[httpx.Client, Depends(github_client)]
IdempotencyKey = Annotated[str | None, Header(alias="Idempotency-Key", max_length=64)]


class RepositoryInput(BaseModel):
    repository: str = Field(min_length=3, max_length=140)
    ref: str | None = Field(default=None, max_length=200)


class InvestigationInput(BaseModel):
    mode: Mode = Mode.SCANNERS_ONLY


class InvestigationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    codebase_id: uuid.UUID
    mode: Mode
    status: str
    reason: str | None
    gaps: list[str]
    created_at: datetime
    updated_at: datetime


class Summary(BaseModel):
    """What the scanner saw, once it has."""

    file_count: int
    line_count: int
    languages: dict[str, int]
    frameworks: list[str]
    symbol_count: int
    secret_count: int


class CodebaseOut(BaseModel):
    id: uuid.UUID
    origin: str
    status: str
    reason: str | None
    repository: str | None
    ref: str | None
    commit: str | None
    licence: str | None
    retry_at: datetime | None
    created_at: datetime
    summary: Summary | None
    investigation: InvestigationOut | None


class ScannerState(BaseModel):
    online: bool
    #: Why an online scanner cannot scan.
    refusal: str | None


def describe(codebase: Codebase, investigation: Investigation | None) -> CodebaseOut:
    found = codebase.inventory
    return CodebaseOut(
        id=codebase.id,
        origin=codebase.origin,
        status=codebase.status,
        reason=codebase.reason,
        repository=codebase.source_repo,
        ref=codebase.source_ref,
        commit=codebase.source_commit,
        licence=codebase.licence,
        retry_at=codebase.retry_at,
        created_at=codebase.created_at,
        summary=found and Summary(secret_count=len(found["secrets"]), **found),
        investigation=investigation and InvestigationOut.model_validate(investigation),
    )


def latest(session: SessionDep, codebase_id: uuid.UUID) -> Investigation | None:
    query = select(Investigation).where(Investigation.codebase_id == codebase_id)
    return session.scalar(query.order_by(Investigation.created_at.desc()).limit(1))


@router.get("/scanner")
def read_scanner(user: MemberDep, session: SessionDep) -> ScannerState:
    runner = session.scalar(select(Runner).order_by(Runner.last_seen_at.desc()).limit(1))
    online = runner is not None and datetime.now(UTC) - runner.last_seen_at < jobs.OFFLINE_AFTER
    return ScannerState(online=online, refusal=runner.refusal if runner and online else None)


@router.get("/projects/{project_id}/codebases")
def list_codebases(
    project: ProjectDep, session: SessionDep, cursor: str | None = None, limit: Limit = 25
) -> Page[CodebaseOut]:
    query = select(Codebase).where(Codebase.project_id == project.id)
    rows, next_cursor = read_page(session, query, Codebase, cursor, limit)
    items = [describe(row, latest(session, row.id)) for row in rows]
    return Page(items=items, next_cursor=next_cursor)


# The body differs by installation, so it is read by hand and described here.
BODY: dict[str, Any] = {
    "requestBody": {
        "required": True,
        "content": {"application/json": {"schema": RepositoryInput.model_json_schema()}},
    }
}


@router.post("/projects/{project_id}/codebases", status_code=202, openapi_extra=BODY)
async def add_codebase(
    request: Request,
    project: ProjectDep,
    user: MemberDep,
    session: SessionDep,
    settings: SettingsDep,
    client: GithubDep,
    ip_hash: IpHashDep,
    key: IdempotencyKey = None,
) -> CodebaseOut:
    """A repository name on the public profile, a ZIP file on the private one. Never both."""
    storage = Storage(settings.data_dir)
    content_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
    wanted = "application/json" if settings.profile == "public" else "multipart/form-data"
    if content_type != wanted:
        raise HTTPException(
            415,
            "This installation takes a public GitHub repository name, not a file."
            if settings.profile == "public"
            else "This installation takes a ZIP file, not a repository name.",
        )

    repeated = await run_in_threadpool(intake.existing, session, project, key)
    if repeated:
        return await run_in_threadpool(describe, repeated, latest(session, repeated.id))

    try:
        await run_in_threadpool(intake.check_allowance, session, user, storage)
        if settings.profile == "public":
            body = RepositoryInput.model_validate_json(await request.body())
            codebase = await run_in_threadpool(
                intake.from_github, session, client, project, body.repository, body.ref, key
            )
        else:
            codebase = await _upload(request, session, storage, project, key)
    except intake.Refused as refusal:
        raise HTTPException(refusal.status, str(refusal)) from refusal
    except BadName as error:
        raise HTTPException(422, str(error)) from error
    except ValidationError as error:
        raise HTTPException(422, "Send a repository as owner/repository.") from error

    def save() -> CodebaseOut:
        session.flush()
        audit.record(session, "codebase_added", str(codebase.id), ip_hash, user.id)
        session.commit()
        return describe(codebase, None)

    return await run_in_threadpool(save)


async def _upload(
    request: Request, session: SessionDep, storage: Storage, project: Project, key: str | None
) -> Codebase:
    # Refused on the declared size, before anything is read to disk.
    declared = request.headers.get("content-length", "")
    if not declared.isdigit():
        raise HTTPException(411, "The upload must say how large it is.")
    if int(declared) > intake.UPLOAD_LIMIT + 4096:
        raise HTTPException(413, f"The ZIP is larger than {intake.UPLOAD_LIMIT >> 20} MB.")
    async with request.form(max_files=1, max_fields=1) as form:
        upload = form.get("archive")
        if not isinstance(upload, UploadFile):
            raise HTTPException(422, "Send the ZIP as the form field `archive`.")
        return await run_in_threadpool(
            intake.from_upload, session, storage, project, upload.file, key
        )


@router.post("/codebases/{codebase_id}/investigations", status_code=202)
def start_investigation(
    body: InvestigationInput,
    codebase: CodebaseDep,
    user: MemberDep,
    session: SessionDep,
    ip_hash: IpHashDep,
) -> InvestigationOut:
    try:
        investigation = jobs.start(session, codebase, user, body.mode)
    except intake.Refused as refusal:
        raise HTTPException(refusal.status, str(refusal)) from refusal
    audit.record(session, "investigation_started", str(investigation.id), ip_hash, user.id)
    session.commit()
    return InvestigationOut.model_validate(investigation)


@router.get("/investigations/{investigation_id}")
def read_investigation(investigation: InvestigationDep) -> InvestigationOut:
    return InvestigationOut.model_validate(investigation)


@router.post("/investigations/{investigation_id}/cancel")
def cancel_investigation(
    investigation: InvestigationDep, session: SessionDep, settings: SettingsDep
) -> InvestigationOut:
    """Stop it. Nothing of the run is kept and the code is deleted at once."""
    # Locked so the worker cannot move it on between the check and the change.
    session.refresh(investigation, with_for_update={"of": Investigation})
    try:
        jobs.cancel(session, investigation)
    except intake.Refused as refusal:
        raise HTTPException(refusal.status, str(refusal)) from refusal
    session.execute(delete(Finding).where(Finding.investigation_id == investigation.id))
    session.execute(delete(Report).where(Report.investigation_id == investigation.id))
    pipeline.delete_code(session, Storage(settings.data_dir), investigation.codebase)
    session.commit()
    session.refresh(investigation)
    return InvestigationOut.model_validate(investigation)
