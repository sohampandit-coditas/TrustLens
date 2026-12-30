import uuid
from datetime import datetime
from enum import StrEnum
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Changing, Record
from app.domain.access import Role, UserStatus
from app.domain.findings import EFFECTS, SEVERITIES, Category, FindingStatus
from app.domain.intake import CodebaseStatus, InvestigationStatus, JobStatus, Mode, Origin


def one_of(column: str, values: type[StrEnum]) -> str:
    return f"{column} IN ({', '.join(repr(value.value) for value in values)})"


class User(Changing):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(one_of("role", Role), name="role"),
        CheckConstraint(one_of("status", UserStatus), name="status"),
    )

    email: Mapped[str] = mapped_column(String(254), unique=True)
    display_name: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), default=UserStatus.ACTIVE)
    # The account at the provider that first signed in with this address.
    identity_provider: Mapped[str] = mapped_column(String(32))
    identity_subject: Mapped[str] = mapped_column(String(255))


class UserSession(Record):
    __tablename__ = "sessions"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    csrf_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[datetime]

    user: Mapped[User] = relationship(lazy="joined")


class Invite(Record):
    __tablename__ = "invites"

    email: Mapped[str] = mapped_column(String(254), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime]
    accepted_at: Mapped[datetime | None]


class Project(Changing):
    __tablename__ = "projects"
    __table_args__ = (Index(None, "owner_id", "created_at"),)

    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    name: Mapped[str] = mapped_column(String(120))


class AuditLog(Record):
    """Append-only. Application code never updates or deletes a row."""

    __tablename__ = "audit_log"

    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(64), index=True)
    target: Mapped[str] = mapped_column(String(320))
    ip_hash: Mapped[str] = mapped_column(String(64))


class Codebase(Changing):
    __tablename__ = "codebases"
    __table_args__ = (
        CheckConstraint(one_of("origin", Origin), name="origin"),
        CheckConstraint(one_of("status", CodebaseStatus), name="status"),
        # A public repository is only ever taken in with its exact commit and licence. One that
        # is still waiting for GitHub has neither, and nothing may scan it yet.
        CheckConstraint(
            "origin <> 'github_public' OR status IN ('waiting', 'rejected') OR "
            "(source_repo IS NOT NULL AND source_commit IS NOT NULL AND licence IS NOT NULL)",
            name="github_is_resolved",
        ),
        UniqueConstraint("id", "origin"),
        UniqueConstraint("project_id", "idempotency_key"),
        Index(None, "project_id", "created_at"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    origin: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16))
    #: Why it was rejected, or what it is waiting for.
    reason: Mapped[str | None] = mapped_column(String(500))
    source_repo: Mapped[str | None] = mapped_column(String(160))
    source_ref: Mapped[str | None] = mapped_column(String(200))
    source_commit: Mapped[str | None] = mapped_column(String(40))
    licence: Mapped[str | None] = mapped_column(String(64))
    sha256: Mapped[str | None] = mapped_column(String(64))
    size: Mapped[int | None] = mapped_column(BigInteger)
    retry_at: Mapped[datetime | None]
    #: Languages, frameworks, manifests, secrets found and what was left out.
    inventory: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    idempotency_key: Mapped[str | None] = mapped_column(String(64))
    purged_at: Mapped[datetime | None]

    project: Mapped[Project] = relationship()


class CodeFile(Record):
    __tablename__ = "code_files"
    __table_args__ = (UniqueConstraint("codebase_id", "path"),)

    codebase_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("codebases.id", ondelete="CASCADE"))
    path: Mapped[str] = mapped_column(Text)
    language: Mapped[str | None] = mapped_column(String(32))
    sha256: Mapped[str] = mapped_column(String(64))
    line_count: Mapped[int]
    #: Binary and very large files are listed and not kept.
    stored: Mapped[bool]


class Investigation(Changing):
    __tablename__ = "investigations"
    __table_args__ = (
        CheckConstraint(one_of("mode", Mode), name="mode"),
        CheckConstraint(one_of("status", InvestigationStatus), name="status"),
        # Hosted models may only ever see code fetched from a public repository.
        CheckConstraint("mode <> 'hosted' OR codebase_origin = 'github_public'", name="hosted"),
        ForeignKeyConstraint(
            ["codebase_id", "codebase_origin"],
            ["codebases.id", "codebases.origin"],
            ondelete="CASCADE",
        ),
        Index(None, "codebase_id", "created_at"),
    )

    codebase_id: Mapped[uuid.UUID]
    codebase_origin: Mapped[str] = mapped_column(String(16))
    mode: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(24))
    reason: Mapped[str | None] = mapped_column(String(500))
    gaps: Mapped[list[str]] = mapped_column(JSONB, default=list)
    #: What this kind of check never looks at. Listed in the report, not a gap.
    notes: Mapped[list[str]] = mapped_column(JSONB, default=list, server_default="[]")
    #: The scanners' output, held only until the report is written.
    raw: Mapped[dict[str, Any] | None] = mapped_column(JSONB(none_as_null=True))
    #: The numbers on the result screen.
    counts: Mapped[dict[str, int] | None] = mapped_column(JSONB(none_as_null=True))

    codebase: Mapped[Codebase] = relationship(lazy="joined")


class Runner(Record):
    __tablename__ = "runners"

    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    last_seen_at: Mapped[datetime]
    #: The sandbox it proved, or why it has none.
    sandbox: Mapped[str | None] = mapped_column(String(32))
    refusal: Mapped[str | None] = mapped_column(String(1000))


class ScanJob(Changing):
    __tablename__ = "scan_jobs"
    __table_args__ = (
        CheckConstraint(one_of("status", JobStatus), name="status"),
        Index(None, "status", "created_at"),
    )

    investigation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("investigations.id", ondelete="CASCADE"), index=True
    )
    tool: Mapped[str] = mapped_column(String(32))
    status: Mapped[str] = mapped_column(String(16))
    runner_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("runners.id", ondelete="SET NULL")
    )
    lease_expires_at: Mapped[datetime | None]
    #: Times a tool failed. A lease lost with a scanner that went away is not one.
    failures: Mapped[int] = mapped_column(default=0)
    claims: Mapped[int] = mapped_column(default=0)
    stats: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    error: Mapped[str | None] = mapped_column(String(500))

    investigation: Mapped[Investigation] = relationship()


class AgentEvent(Record):
    """Append-only. What happened, in order, for the live view."""

    __tablename__ = "agent_events"
    __table_args__ = (UniqueConstraint("investigation_id", "seq"),)

    investigation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("investigations.id", ondelete="CASCADE")
    )
    seq: Mapped[int]
    type: Mapped[str] = mapped_column(String(32))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)


class Finding(Record):
    __tablename__ = "findings"
    __table_args__ = (
        CheckConstraint(one_of("category", Category), name="category"),
        CheckConstraint(one_of("status", FindingStatus), name="status"),
        CheckConstraint(f"severity IN {SEVERITIES!r}", name="severity"),
        CheckConstraint(f"expected_effect IN {EFFECTS!r}", name="expected_effect"),
        # A problem has a severity and a speed-up an expected effect. Never both, never neither.
        CheckConstraint(
            "(category = 'security') = (severity IS NOT NULL) AND "
            "(category = 'optimisation') = (expected_effect IS NOT NULL)",
            name="severity_or_effect",
        ),
        UniqueConstraint("investigation_id", "fingerprint"),
    )

    investigation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("investigations.id", ondelete="CASCADE")
    )
    #: Order in the report: worst first.
    position: Mapped[int]
    category: Mapped[str] = mapped_column(String(16))
    kind: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(String(300))
    severity: Mapped[str | None] = mapped_column(String(16))
    expected_effect: Mapped[str | None] = mapped_column(String(16))
    description: Mapped[str] = mapped_column(Text)
    impact: Mapped[str] = mapped_column(Text)
    remediation: Mapped[str] = mapped_column(Text)
    discovered_by: Mapped[str] = mapped_column(String(300))
    details: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict)
    fingerprint: Mapped[str] = mapped_column(String(64))


class Evidence(Record):
    """The cited lines, kept after the code is deleted."""

    __tablename__ = "evidence"

    finding_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("findings.id", ondelete="CASCADE"), index=True
    )
    position: Mapped[int]
    path: Mapped[str] = mapped_column(Text)
    line: Mapped[int]
    start_line: Mapped[int]
    excerpt_redacted: Mapped[list[str]] = mapped_column(JSONB, default=list)


class Report(Record):
    __tablename__ = "reports"

    investigation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("investigations.id", ondelete="CASCADE"), unique=True
    )
    markdown: Mapped[str] = mapped_column(Text)
    sha256: Mapped[str] = mapped_column(String(64))


class OsvCache(Record):
    """api.osv.dev answers, kept for a day. Public data only."""

    __tablename__ = "osv_cache"

    key: Mapped[str] = mapped_column(Text, unique=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB)
    fetched_at: Mapped[datetime]


class ModelCall(Record):
    """One request to a hosted model, written before it is sent. Counted against the limits."""

    __tablename__ = "model_calls"
    __table_args__ = (Index(None, "model", "sent_at"),)

    model: Mapped[str] = mapped_column(String(80))
    sent_at: Mapped[datetime]
    tokens: Mapped[int]
    outcome: Mapped[str] = mapped_column(String(16))
    #: Not a foreign key: the count must outlive the investigation.
    investigation_id: Mapped[uuid.UUID | None]


class AgentMessage(Record):
    """What one agent sent another, blocked messages included. Kept for testing and review."""

    __tablename__ = "agent_messages"
    __table_args__ = (UniqueConstraint("investigation_id", "seq"),)

    investigation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("investigations.id", ondelete="CASCADE")
    )
    seq: Mapped[int]
    from_agent: Mapped[str] = mapped_column(String(32))
    to_agent: Mapped[str] = mapped_column(String(32))
    kind: Mapped[str] = mapped_column(String(16))
    reason: Mapped[str] = mapped_column(String(300))
    body: Mapped[str] = mapped_column(Text)
    finding_ids: Mapped[list[str]] = mapped_column(JSONB)
    granted: Mapped[list[str]] = mapped_column(JSONB)
    outcome: Mapped[str] = mapped_column(String(16))
    depth: Mapped[int]
