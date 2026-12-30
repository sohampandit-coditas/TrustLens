"""agent messages, the two checking statuses and a schema for graph checkpoints"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None

OLD = (
    "queued",
    "scanning",
    "reporting",
    "purging",
    "complete",
    "complete_with_gaps",
    "failed",
    "cancelled",
)
NEW = (*OLD[:2], "investigating", "verifying", *OLD[2:])


def allow(statuses: tuple[str, ...]) -> None:
    # Autogenerate does not notice a changed check constraint.
    name = op.f("ck_investigations_status")
    op.drop_constraint(name, "investigations")
    op.create_check_constraint(name, "investigations", f"status IN {statuses!r}")


def upgrade() -> None:
    allow(NEW)
    # LangGraph makes and migrates its own tables here.
    op.execute("CREATE SCHEMA IF NOT EXISTS agents")
    op.create_table(
        "agent_messages",
        sa.Column("investigation_id", sa.Uuid(), nullable=False),
        sa.Column("seq", sa.Integer(), nullable=False),
        sa.Column("from_agent", sa.String(length=32), nullable=False),
        sa.Column("to_agent", sa.String(length=32), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("reason", sa.String(length=300), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("finding_ids", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("granted", postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column("outcome", sa.String(length=16), nullable=False),
        sa.Column("depth", sa.Integer(), nullable=False),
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
            name=op.f("fk_agent_messages_investigation_id_investigations"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_agent_messages")),
        sa.UniqueConstraint(
            "investigation_id", "seq", name=op.f("uq_agent_messages_investigation_id_seq")
        ),
    )


def downgrade() -> None:
    op.drop_table("agent_messages")
    op.execute("DROP SCHEMA IF EXISTS agents CASCADE")
    op.execute("DELETE FROM investigations WHERE status IN ('investigating', 'verifying')")
    allow(OLD)
