"""From scanner output to a stored report, then the code is deleted.

Four steps, each committed on its own, so a restarted worker carries on where it stopped:
findings (scanning), double-checking by agents (investigating, verifying), the report (reporting),
deletion (purging).
"""

import hashlib
import logging
import uuid
import zipfile
from datetime import UTC, datetime

import httpx
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.db.models import Codebase, CodeFile, Evidence, Finding, Investigation, Report
from app.domain import dependencies, findings
from app.domain.intake import InvestigationStatus, Mode
from app.reports import markdown
from app.services import checking, events, osv
from app.services.storage import Storage

logger = logging.getLogger("trustlens.worker")

CONTEXT = 2
EXCERPT_LINES = 20
LINE_WIDTH = 200
#: Manifests larger than this are not searched for line numbers.
MANIFEST_LIMIT = 8 * 1024 * 1024


CHECKING = (InvestigationStatus.INVESTIGATING, InvestigationStatus.VERIFYING)
NO_SERVICE = "no AI service is set up on this installation."


def run_once(
    session: Session,
    storage: Storage,
    client: httpx.Client,
    checker: checking.Checker | None = None,
) -> bool:
    """Move one investigation forward by one step. False when there is nothing to do."""
    status = Investigation.status
    query = (
        select(Investigation)
        .where(
            ((status == InvestigationStatus.SCANNING) & Investigation.raw.is_not(None))
            | status.in_((*CHECKING, InvestigationStatus.REPORTING, InvestigationStatus.PURGING))
        )
        .order_by(Investigation.updated_at)
        .limit(1)
    )
    investigation = session.scalar(query)
    if investigation is None:
        return False
    identifier, step = investigation.id, investigation.status
    try:
        if step == InvestigationStatus.SCANNING:
            _analyse(session, storage, client, investigation, checker)
        elif step in CHECKING:
            if checker is None:
                raise RuntimeError("No checker for an investigation that is being checked.")
            checker.step(session, storage, investigation)
        elif step == InvestigationStatus.REPORTING:
            _report(session, investigation)
        else:
            _purge(session, storage, investigation)
    except Exception:
        logger.exception("investigation %s failed while %s", identifier, step)
        session.rollback()
        _fail(session, identifier, step)
    return True


def _still(session: Session, investigation: Investigation, status: str) -> bool:
    """Lock the row and confirm nobody stopped it while we were working."""
    session.refresh(investigation, with_for_update={"of": Investigation})
    return investigation.status == status


def _fail(session: Session, identifier: uuid.UUID, step: str) -> None:
    investigation = session.get(Investigation, identifier)
    if investigation is None or not _still(session, investigation, step):
        session.rollback()
        return
    investigation.status = InvestigationStatus.FAILED
    checking.forget(session, [identifier])
    investigation.reason = (
        "The report is saved but the code could not be deleted. It is removed within a day."
        if step == InvestigationStatus.PURGING
        else "The report could not be written. Nothing was deleted; the code is removed in a day."
    )
    events.status_changed(session, investigation)
    session.commit()


# Findings


def _analyse(
    session: Session,
    storage: Storage,
    client: httpx.Client,
    investigation: Investigation,
    checker: checking.Checker | None,
) -> None:
    raw = investigation.raw or {}
    codebase = investigation.codebase
    gaps = list(investigation.gaps)
    packages = [p for p in raw["packages"] if p["version"]]
    advisories: dict[osv.Package, list] = {}
    try:
        advisories = osv.advisories(
            session, client, [(p["ecosystem"], p["name"], p["version"]) for p in packages]
        )
    except osv.Unavailable as error:
        logger.warning("investigation %s: %s", investigation.id, error)
        gaps.append(
            f"Known vulnerabilities in {len(packages)} packages: api.osv.dev could not be reached."
        )
    # Advisory answers are worth keeping whatever happens next.
    session.commit()

    with Snapshot(storage, codebase.id) as snapshot:
        wanted = {p["manifest"] for p in packages} | set(
            (codebase.inventory or {}).get("manifests", [])
        )
        manifests = {
            path: text
            for path in sorted(wanted)
            if not findings.TEST_PATH.search(path)
            and (text := snapshot.text(path, MANIFEST_LIMIT)) is not None
        }
        lines = {}
        for path, text in manifests.items():
            lines |= dependencies.declared_lines(path, text, packages)
        drafts = findings.from_tools(raw["tools"], raw["secrets"])
        drafts += dependencies.vulnerable(packages, advisories, lines)
        drafts += dependencies.unused(manifests, raw["imports"])
        ordered = sorted(findings.merge(drafts), key=findings.order)

        if not _still(session, investigation, InvestigationStatus.SCANNING):
            session.rollback()
            return
        session.execute(delete(Finding).where(Finding.investigation_id == investigation.id))
        for position, draft in enumerate(ordered):
            _keep(session, snapshot, investigation.id, position, draft)

    reason = checker.gateway.why_not(codebase) if checker else NO_SERVICE
    if reason:
        gaps.append(f"AI double-checking: {reason}")
        investigation.mode = Mode.SCANNERS_ONLY
        investigation.status = InvestigationStatus.REPORTING
    elif investigation.mode == Mode.HOSTED:
        investigation.status = InvestigationStatus.INVESTIGATING
    else:
        investigation.status = InvestigationStatus.REPORTING
    investigation.gaps = gaps
    events.stage_finished(session, investigation, "scan")
    events.status_changed(session, investigation)
    session.commit()


def _keep(
    session: Session,
    snapshot: "Snapshot",
    investigation_id: uuid.UUID,
    position: int,
    draft: findings.Draft,
) -> None:
    finding = Finding(
        id=uuid.uuid4(),
        investigation_id=investigation_id,
        position=position,
        category=draft.category,
        kind=draft.kind[:64],
        status=draft.status,
        title=draft.title[:300],
        severity=draft.severity,
        expected_effect=draft.effect,
        description=draft.what,
        impact=draft.why,
        remediation=draft.fix,
        discovered_by=", ".join(f"{tool} ({rule})" for tool, rule in draft.found_by)[:300],
        details=draft.details | {"places": len(draft.places), "basis": draft.basis},
        fingerprint=draft.fingerprint,
    )
    session.add(finding)
    session.flush()
    for number, place in enumerate(draft.places[: markdown.SHOWN_PLACES]):
        first, lines = excerpt(snapshot.text(place.path), place.line, place.end_line)
        session.add(
            Evidence(
                finding_id=finding.id,
                position=number,
                path=place.path,
                line=place.line,
                start_line=first,
                excerpt_redacted=lines,
            )
        )


def excerpt(text: str | None, line: int, end_line: int) -> tuple[int, list[str]]:
    """The cited lines and a little around them, or nothing when the line is not there."""
    lines = text.split("\n") if text else []
    if not 0 < line <= len(lines):
        return 0, []
    first = max(1, line - CONTEXT)
    last = min(len(lines), max(end_line, line) + CONTEXT, first + EXCERPT_LINES - 1)
    cut = [
        shown if len(shown) <= LINE_WIDTH else f"{shown[:LINE_WIDTH]} …"
        for shown in (raw.rstrip("\r").replace("\x00", "") for raw in lines[first - 1 : last])
    ]
    return first, cut


class Snapshot:
    """The redacted code, read one file at a time."""

    def __init__(self, storage: Storage, codebase_id: uuid.UUID) -> None:
        self.path = storage.snapshot(codebase_id)
        self.cache: dict[str, str | None] = {}

    def __enter__(self) -> "Snapshot":
        self.bundle = zipfile.ZipFile(self.path)
        return self

    def __exit__(self, *_: object) -> None:
        self.bundle.close()

    def text(self, path: str, limit: int = MANIFEST_LIMIT) -> str | None:
        if path not in self.cache:
            try:
                info = self.bundle.getinfo(path)
                self.cache[path] = (
                    self.bundle.read(info).decode("utf-8", "replace")
                    if info.file_size <= limit
                    else None
                )
            except KeyError:
                self.cache[path] = None
        return self.cache[path]


# The report


def entries_of(session: Session, investigation_id: uuid.UUID) -> list[markdown.Entry]:
    listed = session.scalars(
        select(Finding)
        .where(Finding.investigation_id == investigation_id)
        .order_by(Finding.position)
    ).all()
    cited: dict[uuid.UUID, list[markdown.Excerpt]] = {}
    query = (
        select(Evidence)
        .join(Finding)
        .where(Finding.investigation_id == investigation_id)
        .order_by(Evidence.position)
    )
    for row in session.scalars(query):
        cited.setdefault(row.finding_id, []).append(
            markdown.Excerpt(row.path, row.line, row.start_line, tuple(row.excerpt_redacted))
        )
    return [
        markdown.Entry(
            category=row.category,
            status=row.status,
            kind=row.kind,
            title=row.title,
            what=row.description,
            why=row.impact,
            fix=row.remediation,
            severity=row.severity,
            effect=row.expected_effect,
            found_by=row.discovered_by,
            excerpts=tuple(cited[row.id]),
            details=row.details,
        )
        for row in listed
    ]


def _report(session: Session, investigation: Investigation) -> None:
    codebase = investigation.codebase
    entries = entries_of(session, investigation.id)
    summary = markdown.Summary(
        repository=codebase.source_repo or "Uploaded code",
        commit=codebase.source_commit or "",
        licence=codebase.licence or "not stated",
        checked=datetime.now(UTC),
        gaps=investigation.gaps,
        notes=investigation.notes,
    )
    text = markdown.render(summary, entries)
    digest = hashlib.sha256(text.encode()).hexdigest()
    if not _still(session, investigation, InvestigationStatus.REPORTING):
        session.rollback()
        return
    session.execute(delete(Report).where(Report.investigation_id == investigation.id))
    session.add(Report(investigation_id=investigation.id, markdown=text, sha256=digest))
    session.flush()
    # Read back from the database: nothing is deleted unless this is exactly what was written.
    stored = session.scalar(
        select(Report.markdown).where(Report.investigation_id == investigation.id)
    )
    if stored is None or hashlib.sha256(stored.encode()).hexdigest() != digest:
        raise RuntimeError("The stored report is not what was written.")
    investigation.counts = markdown.groups(entries)
    investigation.status = InvestigationStatus.PURGING
    events.status_changed(session, investigation)
    session.commit()


# Deletion


def delete_code(session: Session, storage: Storage, codebase: Codebase) -> None:
    """Every copy of the analysed files. Cited excerpts live with the findings."""
    storage.remove(codebase.id)
    checking.forget(
        session,
        list(
            session.scalars(
                select(Investigation.id).where(Investigation.codebase_id == codebase.id)
            )
        ),
    )
    if (storage.root / "codebases" / str(codebase.id)).exists():
        raise OSError("The code folder is still there.")
    session.execute(delete(CodeFile).where(CodeFile.codebase_id == codebase.id))
    codebase.purged_at = datetime.now(UTC)


def _purge(session: Session, storage: Storage, investigation: Investigation) -> None:
    if not _still(session, investigation, InvestigationStatus.PURGING):
        session.rollback()
        return
    delete_code(session, storage, investigation.codebase)
    investigation.raw = None
    investigation.status = (
        InvestigationStatus.COMPLETE_WITH_GAPS
        if investigation.gaps
        else InvestigationStatus.COMPLETE
    )
    events.stage_finished(session, investigation, "report")
    events.status_changed(session, investigation)
    session.commit()
