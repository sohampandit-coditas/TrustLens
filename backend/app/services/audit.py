import uuid

from sqlalchemy.orm import Session

from app.db.models import AuditLog


def record(
    session: Session, action: str, target: str, ip_hash: str, actor_id: uuid.UUID | None = None
) -> None:
    """Add an audit row to the caller's transaction."""
    session.add(AuditLog(actor_id=actor_id, action=action, target=target[:320], ip_hash=ip_hash))
