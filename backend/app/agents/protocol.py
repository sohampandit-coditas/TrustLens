"""Who may do what, what one step of an agent looks like, and how messages are routed.

Nothing here touches the model, the database or the disk, so every rule can be tested alone.
"""

from dataclasses import dataclass
from typing import Any, Literal

from pydantic import BaseModel, Field

from app.agents.answers import Verdict

ORCHESTRATOR = "orchestrator"
INJECTION = "injection"
DEPENDENCY = "dependency"
VERIFICATION = "verification"
SECRETS = "secrets"
ARCHITECTURE = "architecture"
EXPLOITABILITY = "exploitability"
OPTIMISATION = "optimisation"
#: The agents that give the first answer on a finding.
SPECIALISTS = (INJECTION, SECRETS, DEPENDENCY, ARCHITECTURE, OPTIMISATION)

#: The orchestrator holds whatever it hands out, so a grant can never exceed the giver's own.
CAPABILITIES: dict[str, frozenset[str]] = {
    ORCHESTRATOR: frozenset(
        {
            "task.delegate",
            "finding.read",
            "code.read",
            "scanner.read",
            "dependency.read",
            "finding.propose",
            "finding.decide",
        }
    ),
    INJECTION: frozenset({"code.read", "scanner.read", "finding.propose"}),
    DEPENDENCY: frozenset({"dependency.read", "code.read", "finding.propose"}),
    VERIFICATION: frozenset({"code.read", "scanner.read", "finding.decide"}),
    SECRETS: frozenset({"code.read", "scanner.read", "finding.propose"}),
    ARCHITECTURE: frozenset({"code.read", "scanner.read", "finding.propose"}),
    EXPLOITABILITY: frozenset({"code.read", "scanner.read"}),
    OPTIMISATION: frozenset({"code.read", "scanner.read", "finding.propose"}),
}
#: What an action needs.
NEEDS = {"read_code": "code.read", "search_code": "code.read"}


@dataclass(frozen=True)
class Budget:
    """The compact profile of docs/agents.md, for free hosted models."""

    findings: int = 8
    #: Of those, places kept for speed suggestions; unused ones go to security.
    faster: int = 2
    #: And at most this many vulnerable packages.
    packages: int = 2
    steps_per_task: int = 6
    steps_in_all: int = 35
    challenge_rounds: int = 1
    depth: int = 2
    messages_per_agent: int = 3


class Target(BaseModel):
    file: str = Field(max_length=500)
    line: int = 1


class Note(BaseModel):
    to_agent: str = Field(max_length=32)
    kind: Literal["request_info", "respond", "delegate"]
    reason: str = Field(max_length=300)
    body: str = Field(default="", max_length=2000)


class Action(BaseModel):
    """One step. The model names it; our code decides whether it happens."""

    action: Literal["read_code", "search_code", "send_message", "finish"]
    targets: list[Target] = Field(default=[], max_length=5, description="For read_code.")
    words: list[str] = Field(default=[], max_length=5, description="For search_code.")
    message: Note | None = Field(default=None, description="For send_message.")
    answers: list[Verdict] = Field(default=[], max_length=16, description="For finish.")


def message(
    sender: str,
    to: str,
    kind: str,
    reason: str,
    body: str = "",
    findings: list[str] | None = None,
    depth: int = 1,
    outcome: str = "accepted",
    granted: list[str] | None = None,
) -> dict[str, Any]:
    return {
        "from_agent": sender,
        "to_agent": to,
        "kind": kind,
        "reason": reason[:300],
        "body": body[:2000],
        "finding_ids": findings or [],
        "depth": depth,
        "outcome": outcome,
        "granted": granted or [],
    }


def grant(sender: str, requested: frozenset[str]) -> list[str]:
    """Never more than the one giving the work has."""
    return sorted(requested & CAPABILITIES[sender])


def route(sender: str, note: Note, sent_before: int, depth: int, budget: Budget) -> dict[str, Any]:
    """A message an agent asked to send. The sender is set here, never by the model."""
    refusal = ""
    if note.to_agent not in CAPABILITIES or note.to_agent == sender:
        refusal = "There is no such agent to write to."
    elif note.kind == "delegate" and "task.delegate" not in CAPABILITIES[sender]:
        refusal = "This agent may not give out work."
    elif depth + 1 > budget.depth:
        refusal = "Too many messages in a chain."
    elif sent_before >= budget.messages_per_agent:
        refusal = "This agent has sent all the messages it may."
    return message(
        sender,
        note.to_agent[:32],
        note.kind,
        refusal or note.reason,
        note.body,
        depth=depth + 1,
        outcome="rejected" if refusal else "accepted",
    )
