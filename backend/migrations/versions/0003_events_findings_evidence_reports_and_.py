"""events findings evidence reports and the osv cache"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


OLD = ("queued", "scanning", "complete_with_gaps", "failed", "cancelled")
NEW = ("queued", "scanning", "reporting", "purging", "complete", *OLD[2:])


def allow(statuses: tuple[str, ...]) -> None:
    # Autogenerate does not notice a changed check constraint.
    name = op.f("ck_investigations_status")
    op.drop_constraint(name, "investigations")
    op.create_check_constraint(name, "investigations", f"status IN {statuses!r}")


def upgrade() -> None:
    allow(NEW)
    op.create_table(
        "osv_cache",
        sa.Column("key", sa.Text(), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("fetched_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_osv_cache")),
        sa.UniqueConstraint("key", name=op.f("uq_osv_cache_key")),
    )
    op.create_table(
        "agent_events",
        sa.Column("investigation_id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("type", sa.String(length=32), nullable=False),
        sa.Column("payload", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["investigation_id"],
            ["investigations.id"],
            name=op.f("fk_agent_events_investigation_id_investigations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_agent_events")),
        sa.UniqueConstraint(
            "investigation_id", "seq", name=op.f("uq_agent_events_investigation_id_seq")
        ),
    )
    op.create_table(
        "findings",
        sa.Column("investigation_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("category", sa.String(length=16), nullable=False),
        sa.Column("kind", sa.String(length=64), nullable=False),
        sa.Column("status", sa.String(length=24), nullable=False),
        sa.Column("title", sa.String(length=300), nullable=False),
        sa.Column("severity", sa.String(length=16), nullable=True),
        sa.Column("expected_effect", sa.String(length=16), nullable=True),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("impact", sa.Text(), nullable=False),
        sa.Column("remediation", sa.Text(), nullable=False),
        sa.Column("discovered_by", sa.String(length=300), nullable=False),
        sa.Column("details", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("fingerprint", sa.String(length=64), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(category = 'security') = (severity IS NOT NULL) AND (category = 'optimisation') = (expected_effect IS NOT NULL)",
            name=op.f("ck_findings_severity_or_effect"),
        ),
        sa.CheckConstraint(
            "category IN ('security', 'optimisation')", name=op.f("ck_findings_category")
        ),
        sa.CheckConstraint(
            "expected_effect IN ('large', 'moderate', 'small')",
            name=op.f("ck_findings_expected_effect"),
        ),
        sa.CheckConstraint(
            "severity IN ('critical', 'high', 'medium', 'low', 'unknown')",
            name=op.f("ck_findings_severity"),
        ),
        sa.CheckConstraint(
            "status IN ('detected', 'validated', 'needs_investigation', 'false_positive')",
            name=op.f("ck_findings_status"),
        ),
        sa.ForeignKeyConstraint(
            ["investigation_id"],
            ["investigations.id"],
            name=op.f("fk_findings_investigation_id_investigations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_findings")),
        sa.UniqueConstraint(
            "investigation_id", "fingerprint", name=op.f("uq_findings_investigation_id_fingerprint")
        ),
    )
    op.create_table(
        "reports",
        sa.Column("investigation_id", sa.Uuid(), nullable=False),
        sa.Column("markdown", sa.Text(), nullable=False),
        sa.Column("sha256", sa.String(length=64), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["investigation_id"],
            ["investigations.id"],
            name=op.f("fk_reports_investigation_id_investigations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_reports")),
        sa.UniqueConstraint("investigation_id", name=op.f("uq_reports_investigation_id")),
    )
    op.create_table(
        "evidence",
        sa.Column("finding_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("path", sa.Text(), nullable=False),
        sa.Column("line", sa.Integer(), nullable=False),
        sa.Column("start_line", sa.Integer(), nullable=False),
        sa.Column("excerpt_redacted", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("clock_timestamp()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["finding_id"],
            ["findings.id"],
            name=op.f("fk_evidence_finding_id_findings"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_evidence")),
    )
    op.create_index(op.f("ix_evidence_finding_id"), "evidence", ["finding_id"], unique=False)
    op.add_column(
        "investigations",
        sa.Column(
            "notes", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False
        ),
    )
    op.add_column(
        "investigations", sa.Column("raw", postgresql.JSONB(astext_type=sa.Text()), nullable=True)
    )
    op.add_column(
        "investigations",
        sa.Column("counts", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
    )


def downgrade() -> None:
    op.execute(
        "UPDATE investigations SET status = 'failed' WHERE status IN ('reporting', 'purging')"
    )
    op.execute("UPDATE investigations SET status = 'complete_with_gaps' WHERE status = 'complete'")
    allow(OLD)
    op.drop_column("investigations", "counts")
    op.drop_column("investigations", "raw")
    op.drop_column("investigations", "notes")
    op.drop_index(op.f("ix_evidence_finding_id"), table_name="evidence")
    op.drop_table("evidence")
    op.drop_table("reports")
    op.drop_table("findings")
    op.drop_table("agent_events")
    op.drop_table("osv_cache")
