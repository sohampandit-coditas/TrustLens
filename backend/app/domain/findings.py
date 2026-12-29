"""From scanner results to findings, by rules alone. Nothing here touches the database or disk.

A finding is a "problem to fix" only with a traced path, an advisory match or a setting that is
certain on its face. A pattern that merely matched is "worth a look".
"""

import hashlib
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any

from app.domain.catalogue import (
    CERTAIN_CHECKS,
    FASTER,
    GUESSING_SECRET_RULES,
    PYTHON_CHECKS,
    QUIET_CHECKS,
    QUIET_CONFIG,
    RUFF_FASTER,
    SECURITY,
)


class Category(StrEnum):
    SECURITY = "security"
    OPTIMISATION = "optimisation"


class FindingStatus(StrEnum):
    DETECTED = "detected"
    VALIDATED = "validated"
    NEEDS_INVESTIGATION = "needs_investigation"
    FALSE_POSITIVE = "false_positive"


SEVERITIES = ("critical", "high", "medium", "low", "unknown")
EFFECTS = ("large", "moderate", "small")
TEST_PATH = re.compile(
    r"(^|/)(tests?|__tests__|specs?|fixtures?|examples?|e2e)/|[._-](test|spec)\."
)


@dataclass(frozen=True)
class Place:
    path: str
    #: 0 when the scanner names the file and no line.
    line: int = 0
    end_line: int = 0


@dataclass
class Draft:
    category: Category
    kind: str
    title: str
    what: str
    why: str
    fix: str
    status: FindingStatus
    places: list[Place]
    severity: str | None = None
    effect: str | None = None
    #: (tool, rule) pairs that reported it.
    found_by: list[tuple[str, str]] = field(default_factory=list)
    #: How it was established: trace, advisory, configuration or pattern.
    basis: str = "pattern"
    details: dict[str, Any] = field(default_factory=dict)

    @property
    def fingerprint(self) -> str:
        first = self.places[0]
        parts = (self.category, self.kind, first.path, str(first.line), self.details.get("key", ""))
        return hashlib.sha256("\x00".join(parts).encode()).hexdigest()


def place(found: Mapping[str, Any]) -> Place:
    return Place(found["path"], found["line"], max(found["end_line"], found["line"]))


def problem(
    kind: str, at: Place, source: tuple[str, str], certain: bool, basis: str, severity: str = ""
) -> Draft:
    words = SECURITY[kind]
    title = words.title if certain else words.maybe_title or words.title
    what = words.what if certain else words.maybe_what or words.what
    return Draft(
        Category.SECURITY,
        kind,
        title,
        what,
        words.why,
        words.fix,
        FindingStatus.VALIDATED if certain else FindingStatus.NEEDS_INVESTIGATION,
        [at],
        severity=severity or words.severity,
        found_by=[source],
        basis=basis,
    )


def speedup(kind: str, at: Place, source: tuple[str, str], certain: bool = True) -> Draft:
    words = FASTER[kind]
    return Draft(
        Category.OPTIMISATION,
        kind,
        words.title,
        words.what,
        words.why,
        words.fix,
        FindingStatus.VALIDATED if certain else FindingStatus.NEEDS_INVESTIGATION,
        [at],
        effect=words.effect,
        found_by=[source],
    )


def from_opengrep(found: Mapping[str, Any]) -> Draft | None:
    kind, at, source = found.get("kind"), place(found), ("Opengrep", found["rule"])
    if kind in FASTER:
        return speedup(kind, at, source)
    if kind not in SECURITY:
        return None
    certain = not found.get("possible")
    return problem(kind, at, source, certain, "trace" if certain else "pattern")


def from_python_check(tool: str, found: Mapping[str, Any]) -> Draft | None:
    rule, at = found["rule"], place(found)
    if rule in RUFF_FASTER:
        return speedup(RUFF_FASTER[rule], at, (tool, rule))
    match = re.fullmatch(r"[BS](\d{3})", rule)
    if not match:
        return None
    number = int(match[1])
    if number in QUIET_CHECKS:
        return None
    kind = PYTHON_CHECKS.get(number)
    certain = number in CERTAIN_CHECKS
    basis = "configuration" if certain else "pattern"
    if kind:
        return problem(kind, at, (tool, rule), certain, basis)
    # A check we have no words for keeps the scanner's own.
    said = found.get("message") or found.get("title") or rule
    return Draft(
        Category.SECURITY,
        f"check-{number}",
        "A possible weakness",
        str(said),
        "The scanner marks this pattern as risky.",
        "Read the code at this line and decide whether the risk applies.",
        FindingStatus.NEEDS_INVESTIGATION,
        [at],
        severity=str(found.get("severity") or "low").lower(),
        found_by=[(tool, rule)],
    )


def from_secret(secret: Mapping[str, Any]) -> Draft:
    at = Place(secret["path"], secret["start_line"], secret["end_line"])
    certain = secret["rule"] not in GUESSING_SECRET_RULES and not TEST_PATH.search(at.path)
    return problem("hardcoded-secret", at, ("Gitleaks", secret["rule"]), certain, "pattern")


def from_config(found: Iterable[Mapping[str, Any]]) -> list[Draft]:
    """One finding for each configuration check, listing every file it applies to."""
    by_rule: dict[str, Draft] = {}
    for item in found:
        rule = item["rule"]
        if rule in QUIET_CONFIG:
            continue
        if draft := by_rule.get(rule):
            draft.places.append(place(item))
            continue
        severity = str(item.get("severity") or "").lower()
        severity = severity if severity in SEVERITIES else "unknown"
        by_rule[rule] = Draft(
            Category.SECURITY,
            f"config-{rule}",
            str(item.get("title") or rule),
            str(item.get("message") or "A configuration check did not pass."),
            "The way this is configured makes an attack easier or its damage larger.",
            str(item.get("fix") or "Change the setting the check names."),
            FindingStatus.NEEDS_INVESTIGATION if severity == "low" else FindingStatus.VALIDATED,
            [place(item)],
            severity=severity,
            found_by=[("Trivy", rule)],
            basis="configuration",
        )
    return list(by_rule.values())


def merge(drafts: Iterable[Draft]) -> list[Draft]:
    """One finding for one thing at one line, however many scanners saw it."""
    kept: dict[tuple, Draft] = {}
    for draft in drafts:
        first = draft.places[0]
        key = (draft.category, draft.kind, first.path, first.line, draft.details.get("key"))
        other = kept.get(key)
        if other is None:
            kept[key] = draft
            continue
        stronger, weaker = sorted((draft, other), key=lambda d: d.status != FindingStatus.VALIDATED)
        stronger.found_by = list(dict.fromkeys(other.found_by + draft.found_by))
        if weaker.severity and stronger.severity:
            stronger.severity = min(stronger.severity, weaker.severity, key=SEVERITIES.index)
        kept[key] = stronger
    # A query in a loop says more than "something is awaited in a loop" on the same line.
    queries = {
        (d.places[0].path, d.places[0].line) for d in kept.values() if d.kind == "query-in-loop"
    }
    return [
        draft
        for draft in kept.values()
        if not (
            draft.kind == "await-in-loop"
            and (draft.places[0].path, draft.places[0].line) in queries
        )
    ]


def from_tools(tools: Iterable[Mapping[str, Any]], secrets: Iterable[Mapping[str, Any]]) -> list:
    drafts: list[Draft] = [from_secret(secret) for secret in secrets]
    for tool in tools:
        name, found = tool["tool"], tool["findings"]
        if name == "opengrep":
            drafts += filter(None, map(from_opengrep, found))
        elif name in ("bandit", "ruff"):
            label = name.capitalize()
            drafts += filter(None, (from_python_check(label, item) for item in found))
        elif name == "trivy":
            drafts += from_config(found)
    return drafts


def order(draft: Draft) -> tuple:
    """Problems first, the worst first, then by place."""
    rank = (
        SEVERITIES.index(draft.severity)
        if draft.severity in SEVERITIES
        else EFFECTS.index(draft.effect or "small")
    )
    return (
        draft.category != Category.SECURITY,
        rank,
        draft.basis != "trace",
        # What ships comes before what is only used while developing.
        draft.details.get("dev", False),
        TEST_PATH.search(draft.places[0].path) is not None,
        draft.places[0].path,
        draft.places[0].line,
    )
