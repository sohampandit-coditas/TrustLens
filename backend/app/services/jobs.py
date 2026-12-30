"""The job queue, in PostgreSQL. A job may be delivered twice; its result is stored once."""

import uuid
from datetime import UTC, datetime, timedelta
from typing import BinaryIO

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.db.models import Codebase, Investigation, Project, Runner, ScanJob, User
from app.domain.intake import (
    RUNNING,
    CodebaseStatus,
    InvestigationStatus,
    JobStatus,
    Mode,
    Origin,
)
from app.services import events, results
from app.services.intake import Refused, reject
from app.services.storage import Storage

LEASE = timedelta(seconds=60)
#: A tool that fails is tried this many times more.
RETRIES = 2
#: A job that keeps taking its scanner down is given up on.
CLAIM_LIMIT = 10
RUNNING_PER_USER = 3
#: A scanner that has not asked for work for this long is shown as offline.
OFFLINE_AFTER = timedelta(seconds=90)
STALE_AFTER = timedelta(hours=24)
ORPHAN_AFTER = timedelta(hours=1)


def start(session: Session, codebase: Codebase, user: User, mode: Mode) -> Investigation:
    """Queue one investigation: one at a time per project, three per person."""
    if mode == Mode.LOCAL:
        raise Refused(422, "Local models are not built.")
    if mode == Mode.HOSTED and codebase.origin != Origin.GITHUB:
        raise Refused(422, "Only public GitHub repositories are sent to an AI service.")
    if codebase.status == CodebaseStatus.REJECTED:
        raise Refused(409, "That codebase was refused and cannot be investigated.")
    used = codebase.status == CodebaseStatus.READY or codebase.purged_at
    if codebase.origin == Origin.ZIP and used:
        raise Refused(409, "The uploaded ZIP has been deleted. Upload it again.")
    # Locks the user's row so two requests cannot both pass the counts.
    session.execute(select(User.id).where(User.id == user.id).with_for_update())
    running = (
        select(func.count())
        .select_from(Investigation)
        .join(Codebase, Codebase.id == Investigation.codebase_id)
        .join(Project)
        .where(Investigation.status.in_(RUNNING))
    )
    if session.scalar(running.where(Codebase.project_id == codebase.project_id)):
        raise Refused(409, "This project already has an investigation running.")
    if (session.scalar(running.where(Project.owner_id == user.id)) or 0) >= RUNNING_PER_USER:
        raise Refused(429, f"You can run {RUNNING_PER_USER} investigations at a time.")

    investigation = Investigation(
        codebase_id=codebase.id,
        codebase_origin=codebase.origin,
        mode=mode,
        status=InvestigationStatus.QUEUED,
    )
    session.add(investigation)
    session.flush()
    session.add(ScanJob(investigation_id=investigation.id, tool="intake", status=JobStatus.QUEUED))
    return investigation


def cancel(session: Session, investigation: Investigation) -> None:
    # Once the report is stored there is nothing left to stop, only to delete.
    if investigation.status not in RUNNING or investigation.status == InvestigationStatus.PURGING:
        raise Refused(409, "That investigation is not running.")
    investigation.status = InvestigationStatus.CANCELLED
    investigation.raw = None
    events.status_changed(session, investigation)
    session.execute(
        update(ScanJob)
        .where(
            ScanJob.investigation_id == investigation.id,
            ScanJob.status.in_((JobStatus.QUEUED, JobStatus.LEASED)),
        )
        .values(status=JobStatus.FAILED, error="Cancelled.")
    )


def seen(session: Session, token_hash: str, sandbox: str | None, refusal: str | None) -> Runner:
    runner = session.scalar(select(Runner).where(Runner.token_hash == token_hash))
    if runner is None:
        runner = Runner(token_hash=token_hash, last_seen_at=datetime.now(UTC))
        session.add(runner)
    runner.last_seen_at = datetime.now(UTC)
    runner.sandbox, runner.refusal = sandbox, refusal
    session.flush()
    return runner


def claim(session: Session, runner: Runner) -> ScanJob | None:
    """Lease the oldest job that is ready. A scanner without a sandbox is given nothing."""
    if runner.sandbox is None:
        return None
    now = datetime.now(UTC)
    # Leases nobody renewed: the scanner was killed or lost its connection.
    session.execute(
        update(ScanJob)
        .where(ScanJob.status == JobStatus.LEASED, ScanJob.lease_expires_at < now)
        .values(status=JobStatus.QUEUED, lease_expires_at=None, runner_id=None)
    )
    query = (
        select(ScanJob)
        .join(Investigation)
        .join(Codebase, Codebase.id == Investigation.codebase_id)
        .where(ScanJob.status == JobStatus.QUEUED, Codebase.status != CodebaseStatus.WAITING)
        .order_by(ScanJob.created_at)
        .limit(1)
        .with_for_update(of=ScanJob, skip_locked=True)
    )
    while job := session.scalar(query):
        if job.claims >= CLAIM_LIMIT:
            _give_up(session, job, f"The scanner stopped {job.claims} times while working on this.")
            session.flush()
            continue
        job.status, job.runner_id = JobStatus.LEASED, runner.id
        job.lease_expires_at = now + LEASE
        job.claims += 1
        if job.investigation.status == InvestigationStatus.QUEUED:
            job.investigation.status = InvestigationStatus.SCANNING
            events.status_changed(session, job.investigation)
        return job
    return None


def heartbeat(job: ScanJob) -> None:
    if job.status == JobStatus.LEASED:
        job.lease_expires_at = datetime.now(UTC) + LEASE


def locked(session: Session, job_id: uuid.UUID) -> ScanJob | None:
    """The job, held until commit so two deliveries of one result take turns."""
    query = select(ScanJob).where(ScanJob.id == job_id).with_for_update()
    return session.scalar(query.execution_options(populate_existing=True))


def finish(
    session: Session,
    storage: Storage,
    job: ScanJob,
    report: results.Report,
    snapshot: BinaryIO | None,
) -> str:
    """Record a result. Returns "stored", or "ignored" for one that is no longer wanted."""
    if job.status in (JobStatus.SUCCEEDED, JobStatus.FAILED):
        return "ignored"
    investigation = job.investigation
    codebase = investigation.codebase
    job.lease_expires_at = None
    job.stats = {"sandbox": report.sandbox}
    if report.outcome == "succeeded":
        if snapshot is None:
            raise results.BadResult("A successful result needs its snapshot.")
        results.store(session, storage, codebase, report, snapshot)
        job.status = JobStatus.SUCCEEDED
        codebase.status, codebase.reason = CodebaseStatus.READY, None
        # Still "scanning": the worker adds the advisories, writes the report and finishes.
        investigation.gaps = results.gaps_of(report)
        investigation.notes = results.notes_of(report)
        investigation.raw = results.raw_of(report)
        session.add_all(
            ScanJob(
                investigation_id=investigation.id,
                tool=found.tool,
                status=JobStatus.SUCCEEDED if found.status == "succeeded" else JobStatus.FAILED,
                stats={"version": found.version, "exit_code": found.exit_code},
                error=found.reason and found.reason[:500],
            )
            for found in report.tools
        )
        # The archive is no longer needed once the results are stored.
        storage.upload(codebase.id).unlink(missing_ok=True)
    elif report.outcome == "refused":
        reason = (report.reason or "Refused.")[:500]
        job.status, job.error = JobStatus.FAILED, reason
        reject(session, codebase, reason)
        storage.remove(codebase.id)
    else:
        job.failures += 1
        reason = (report.reason or "The scanner failed.")[:500]
        job.error = reason
        if job.failures > RETRIES:
            _give_up(session, job, reason)
        else:
            job.status, job.runner_id = JobStatus.QUEUED, None
    return "stored"


def sweep(session: Session, storage: Storage) -> None:
    """Delete code that nothing needs: failed or cancelled a day ago, or left behind."""
    cutoff = datetime.now(UTC) - STALE_AFTER
    stale = Investigation.status.in_(
        (InvestigationStatus.FAILED, InvestigationStatus.CANCELLED)
    ) & (Investigation.updated_at <= cutoff)
    wanted = set(
        session.scalars(
            select(Codebase.id)
            .outerjoin(Investigation, Investigation.codebase_id == Codebase.id)
            .where(Codebase.status != CodebaseStatus.REJECTED)
            .where(Investigation.id.is_(None) | ~stale)
        )
    )
    stored = storage.stored()
    if not stored:
        return
    known = set(session.scalars(select(Codebase.id).where(Codebase.id.in_(stored))))
    for codebase_id in stored:
        if codebase_id in wanted:
            continue
        # A folder with no row yet may be an upload that is still arriving.
        if codebase_id in known or storage.age(codebase_id) > ORPHAN_AFTER:
            storage.remove(codebase_id)


def _give_up(session: Session, job: ScanJob, reason: str) -> None:
    job.status, job.error = JobStatus.FAILED, reason[:500]
    job.investigation.status = InvestigationStatus.FAILED
    job.investigation.reason = reason[:500]
    events.status_changed(session, job.investigation)
