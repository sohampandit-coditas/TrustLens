"""What happened to an investigation, in order. The live view reads nothing else."""

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.models import AgentEvent, Investigation

STAGES = ("code", "scan", "check", "report")


def emit(session: Session, investigation: Investigation, kind: str, data: dict[str, Any]) -> None:
    """Add the next event. The investigation is locked so two writers cannot share a number."""
    session.execute(
        select(Investigation.id)
        .where(Investigation.id == investigation.id)
        .with_for_update(key_share=True)
    )
    latest = select(func.max(AgentEvent.seq)).where(AgentEvent.investigation_id == investigation.id)
    seq = (session.scalar(latest) or 0) + 1
    session.add(AgentEvent(investigation_id=investigation.id, seq=seq, type=kind, payload=data))
    session.flush()


def status_changed(session: Session, investigation: Investigation) -> None:
    emit(session, investigation, "investigation.status", {"status": investigation.status})


def stage_finished(session: Session, investigation: Investigation, stage: str) -> None:
    """Said once for each stage, however often it is reported."""
    if stage not in finished_stages(session, investigation):
        emit(session, investigation, "stage.finished", {"stage": stage})


def finished_stages(session: Session, investigation: Investigation) -> list[str]:
    query = select(AgentEvent.payload).where(
        AgentEvent.investigation_id == investigation.id, AgentEvent.type == "stage.finished"
    )
    done = {payload["stage"] for payload in session.scalars(query)}
    return [stage for stage in STAGES if stage in done]
