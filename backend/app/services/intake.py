"""Taking code in: a public GitHub repository, or a ZIP on a private installation."""

import hashlib
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import BinaryIO

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import Codebase, Investigation, Project, User
from app.domain.intake import (
    RUNNING,
    CodebaseStatus,
    InvestigationStatus,
    Origin,
    check_reference,
    parse_repository,
)
from app.services import events, github
from app.services.storage import Storage

logger = logging.getLogger(__name__)

UPLOAD_LIMIT = 50 * 1024 * 1024
DAILY_CODEBASES = 10
ZIP_SIGNATURES = (b"PK\x03\x04", b"PK\x05\x06")


class Refused(Exception):
    """The request is turned away; `status` is the HTTP status it deserves."""

    def __init__(self, status: int, message: str) -> None:
        super().__init__(message)
        self.status = status


def existing(session: Session, project: Project, key: str | None) -> Codebase | None:
    """A repeated request with the same Idempotency-Key gets the first one's answer."""
    if not key:
        return None
    query = select(Codebase).where(
        Codebase.project_id == project.id, Codebase.idempotency_key == key
    )
    return session.scalar(query)


def check_allowance(session: Session, user: User, storage: Storage) -> None:
    since = datetime.now(UTC) - timedelta(days=1)
    added = session.scalar(
        select(func.count())
        .select_from(Codebase)
        .join(Project)
        .where(Project.owner_id == user.id, Codebase.created_at > since)
    )
    if added and added >= DAILY_CODEBASES:
        raise Refused(429, f"You can add {DAILY_CODEBASES} codebases a day. Try again tomorrow.")
    if not storage.has_room():
        raise Refused(507, "The server is low on disk space, so nothing new can be added.")


def from_github(
    session: Session,
    client: httpx.Client,
    project: Project,
    repository: str,
    ref: str | None,
    key: str | None,
) -> Codebase:
    owner, repo = parse_repository(repository)
    ref = check_reference(ref) if ref and ref.strip() else None
    codebase = Codebase(
        project_id=project.id,
        origin=Origin.GITHUB,
        status=CodebaseStatus.QUEUED,
        source_repo=f"{owner}/{repo}",
        source_ref=ref,
        idempotency_key=key,
    )
    try:
        _fill(codebase, github.resolve(client, owner, repo, ref))
    except github.LimitReached as limit:
        _wait(codebase, limit.until)
    except github.NotAllowed as error:
        raise Refused(422, str(error)) from error
    except github.Unreachable as error:
        raise Refused(502, str(error)) from error
    session.add(codebase)
    return codebase


def from_upload(
    session: Session, storage: Storage, project: Project, stream: BinaryIO, key: str | None
) -> Codebase:
    """Store a ZIP. It is checked for size and signature and never opened here."""
    codebase = Codebase(
        id=uuid.uuid4(),
        project_id=project.id,
        origin=Origin.ZIP,
        status=CodebaseStatus.QUEUED,
        idempotency_key=key,
    )
    head = stream.read(4)
    if head not in ZIP_SIGNATURES:
        raise Refused(422, "That is not a ZIP file.")
    stream.seek(0)
    path, digest, size = storage.upload(codebase.id), hashlib.sha256(), 0
    with path.open("wb") as out:
        while chunk := stream.read(1 << 20):
            size += len(chunk)
            if size > UPLOAD_LIMIT:
                out.close()
                storage.remove(codebase.id)
                raise Refused(413, f"The ZIP is larger than {UPLOAD_LIMIT >> 20} MB.")
            digest.update(chunk)
            out.write(chunk)
    codebase.sha256, codebase.size = digest.hexdigest(), size
    session.add(codebase)
    return codebase


def resolve_waiting(session: Session, client: httpx.Client) -> None:
    """Run the GitHub checks for codebases that were waiting for the hourly limit."""
    query = (
        select(Codebase)
        .where(Codebase.status == CodebaseStatus.WAITING, Codebase.retry_at <= datetime.now(UTC))
        .with_for_update(skip_locked=True)
        .limit(5)
    )
    for codebase in session.scalars(query):
        owner, repo = parse_repository(codebase.source_repo or "")
        try:
            _fill(codebase, github.resolve(client, owner, repo, codebase.source_ref))
        except github.LimitReached as limit:
            _wait(codebase, limit.until)
        except github.Unreachable:
            _wait(codebase, datetime.now(UTC) + timedelta(minutes=1))
        except github.NotAllowed as error:
            reject(session, codebase, str(error))
        session.commit()


def reject(session: Session, codebase: Codebase, reason: str) -> None:
    codebase.status, codebase.reason = CodebaseStatus.REJECTED, reason[:500]
    codebase.retry_at = None
    running = select(Investigation).where(
        Investigation.codebase_id == codebase.id, Investigation.status.in_(RUNNING)
    )
    for investigation in session.scalars(running):
        investigation.status = InvestigationStatus.FAILED
        investigation.reason = reason[:500]
        events.status_changed(session, investigation)


def _fill(codebase: Codebase, found: github.Repository) -> None:
    codebase.status = CodebaseStatus.QUEUED
    codebase.source_repo, codebase.source_ref = found.full_name, found.ref
    codebase.source_commit, codebase.licence = found.commit, found.licence
    codebase.retry_at = codebase.reason = None


def _wait(codebase: Codebase, until: datetime) -> None:
    codebase.status, codebase.retry_at = CodebaseStatus.WAITING, until
    codebase.reason = "GitHub's hourly limit is used up. This starts when it frees."
