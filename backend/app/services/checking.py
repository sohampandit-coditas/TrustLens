"""The double-checking stage: the agents' graph, one superstep at a time."""

import logging
import uuid
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

import psycopg
from langgraph.checkpoint.postgres import PostgresSaver
from psycopg.rows import DictRow, dict_row
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.agents.code import Code
from app.agents.graph import Agents, start_state
from app.agents.protocol import (
    ARCHITECTURE,
    DEPENDENCY,
    INJECTION,
    OPTIMISATION,
    SECRETS,
    SPECIALISTS,
    Budget,
)
from app.db.models import AgentMessage, Evidence, Finding, Investigation
from app.domain.findings import Category, FindingStatus
from app.domain.intake import InvestigationStatus
from app.models.gateway import Gateway
from app.services import events
from app.services.storage import Storage

logger = logging.getLogger("trustlens.worker")

SCHEMA = "agents"
CHECKPOINT_TABLES = ("checkpoints", "checkpoint_blobs", "checkpoint_writes")
VULNERABLE_PACKAGE = "vulnerable-package"
SETTINGS = frozenset({"debug-on", "bind-all"})


def agent_for(category: str, kind: str) -> str:
    if category == Category.OPTIMISATION:
        return OPTIMISATION
    if kind == VULNERABLE_PACKAGE:
        return DEPENDENCY
    if kind == "hardcoded-secret":
        return SECRETS
    if kind in SETTINGS or kind.startswith("config-"):
        return ARCHITECTURE
    return INJECTION


class Checker:
    def __init__(self, gateway: Gateway, database_url: str, budget: Budget | None = None) -> None:
        self.gateway = gateway
        self.database_url = database_url
        self.budget = budget or Budget()
        self._ready = False

    def prepare(self) -> None:
        """Make the checkpoint tables. Not while this process has a transaction open: one of the
        indexes waits for every other transaction to end, so it would wait forever."""
        if not self._ready:
            with self.saver() as saver:
                saver.setup()
            self._ready = True

    @contextmanager
    def saver(self) -> Generator[PostgresSaver]:
        with psycopg.Connection[DictRow].connect(
            self.database_url,
            autocommit=True,
            prepare_threshold=0,
            row_factory=dict_row,
            options=f"-c search_path={SCHEMA}",
        ) as connection:
            yield PostgresSaver(connection)

    def step(self, session: Session, storage: Storage, investigation: Investigation) -> None:
        """Run one superstep, or store what the agents decided once the graph has ended."""
        identifier, status = investigation.id, investigation.status
        code = Code(storage.snapshot(investigation.codebase_id))
        try:
            with self.saver() as saver:
                agents = Agents(self.gateway, investigation.codebase, code, identifier, self.budget)
                graph = agents.graph().compile(checkpointer=saver, interrupt_after="*")
                config: Any = {"configurable": {"thread_id": str(identifier)}}
                snapshot = graph.get_state(config)
                if not snapshot.values:
                    first = start_state(chosen(session, identifier, self.budget))
                    graph.invoke(first, config, durability="sync")
                elif snapshot.next:
                    graph.invoke(None, config, durability="sync")
                snapshot = graph.get_state(config)
                state: Any = snapshot.values
                session.refresh(investigation, with_for_update={"of": Investigation})
                if investigation.status != status:
                    session.rollback()
                    saver.delete_thread(str(identifier))
                    return
                progress(session, investigation, state)
                if snapshot.next:
                    if state["phase"] in ("verify", "rebut") and status != "verifying":
                        investigation.status = InvestigationStatus.VERIFYING
                        events.status_changed(session, investigation)
                    # Another check gets the next turn.
                    investigation.updated_at = datetime.now(UTC)
                    session.commit()
                    return
                keep(session, investigation, state)
                investigation.status = InvestigationStatus.REPORTING
                events.stage_finished(session, investigation, "check")
                events.status_changed(session, investigation)
                session.commit()
                saver.delete_thread(str(identifier))
        finally:
            code.close()


def forget(session: Session, investigation_ids: list[uuid.UUID]) -> None:
    """Drop the checkpoints of these investigations, wherever they stopped."""
    for table in CHECKPOINT_TABLES:
        if session.scalar(text("SELECT to_regclass(:name)"), {"name": f"{SCHEMA}.{table}"}):
            session.execute(
                text(f"DELETE FROM {SCHEMA}.{table} WHERE thread_id = ANY(:ids)"),  # noqa: S608
                {"ids": [str(i) for i in investigation_ids]},
            )


def chosen(session: Session, investigation_id: uuid.UUID, budget: Budget) -> dict[str, dict]:
    """The findings the agents look at: "worth a look" first, then the most serious from code."""
    rows = session.execute(
        select(Finding, Evidence)
        .join(Evidence, (Evidence.finding_id == Finding.id) & (Evidence.position == 0))
        .where(Finding.investigation_id == investigation_id)
        .order_by(Finding.status != FindingStatus.NEEDS_INVESTIGATION, Finding.position)
    ).all()
    security = [r for r in rows if r.Finding.category == Category.SECURITY]
    code = [r for r in security if r.Finding.kind != VULNERABLE_PACKAGE and r.Evidence.line]
    packages = [r for r in security if r.Finding.kind == VULNERABLE_PACKAGE][: budget.packages]
    faster = [r for r in rows if r.Finding.category == Category.OPTIMISATION and r.Evidence.line][
        : budget.faster
    ]
    picked = code[: budget.findings - len(packages) - len(faster)] + packages + faster
    found = {}
    for number, (finding, evidence) in enumerate(picked, 1):
        agent = agent_for(finding.category, finding.kind)
        found[f"F{number}"] = {
            "row": str(finding.id),
            "claim": f"{finding.title}. {finding.description}"[:600],
            "path": evidence.path,
            "line": evidence.line,
            "kind": finding.kind,
            "basis": "advisory" if agent == DEPENDENCY else finding.details.get("basis", "pattern"),
            "status": finding.status,
            "agent": agent,
        }
    return found


def progress(session: Session, investigation: Investigation, state: dict) -> None:
    answered = {
        key
        for name, task in state["tasks"].items()
        if name in SPECIALISTS
        for key in task["answers"]
    }
    events.emit(
        session,
        investigation,
        "check.progress",
        {"checked": len(answered), "total": len(state["findings"])},
    )


def keep(session: Session, investigation: Investigation, state: dict) -> None:
    """Statuses and reasons onto the findings, messages into their table, gaps into the report."""
    findings = state["findings"]
    for key, outcome in state["outcomes"].items():
        row = session.get(Finding, uuid.UUID(findings[key]["row"]))
        if row is None:
            continue
        row.status = outcome["status"]
        row.details = row.details | {
            "ai": {k: outcome[k] for k in ("outcome", "challenged", "first", "second", "reach")}
        }
    session.execute(delete(AgentMessage).where(AgentMessage.investigation_id == investigation.id))
    for number, message in enumerate(state["messages"], 1):
        session.add(
            AgentMessage(
                investigation_id=investigation.id,
                seq=number,
                **message,
            )
        )
    checked, total = len(state["outcomes"]), len(findings)
    gaps = list(investigation.gaps)
    short = f"{checked} of {total} chosen findings were double-checked."
    if state["stopped"]:
        gaps.append(f"AI double-checking: {state['stopped']} {short}")
    elif checked < total:
        gaps.append(f"AI double-checking: the agents ran out of steps. {short}")
    investigation.gaps = gaps
    others = session.scalar(
        select(func.count())
        .select_from(Finding)
        .where(Finding.investigation_id == investigation.id)
    )
    if others and others > total:
        investigation.notes = [
            *investigation.notes,
            f"AI double-checking looked at {total} of {others} findings, "
            "to stay within its free limits.",
        ]
