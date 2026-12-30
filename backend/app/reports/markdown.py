"""The report. The page shows exactly this text, so what it says is decided here alone.

Everything that came from the analysed code or from an advisory is escaped or fenced.
"""

import re
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field, replace
from datetime import datetime
from typing import Any

SHOWN_PLACES = 10


@dataclass(frozen=True)
class Excerpt:
    path: str
    line: int
    first_line: int
    #: Redacted code, one string for each line.
    lines: tuple[str, ...] = ()


@dataclass(frozen=True)
class Entry:
    category: str
    status: str
    kind: str
    title: str
    what: str
    why: str
    fix: str
    severity: str | None
    effect: str | None
    found_by: str
    excerpts: tuple[Excerpt, ...]
    details: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True)
class Summary:
    repository: str
    commit: str
    licence: str
    checked: datetime
    #: What should have been checked and was not. Non-empty means "with gaps".
    gaps: Sequence[str]
    #: What this kind of check never looks at.
    notes: Sequence[str]


def plain(text: str) -> str:
    """One line of text that cannot turn into markup."""
    text = " ".join(str(text).split())
    return re.sub(r"([\\`*_\[\]<>#!|])", r"\\\1", text)


def code_span(text: str) -> str:
    return "`" + " ".join(str(text).split()).replace("`", "'") + "`"


def counted(number: int, one: str, many: str) -> str:
    return f"{number} {one if number == 1 else many}"


def groups(entries: Iterable[Entry]) -> dict[str, int]:
    """The numbers on the result screen and in the report's summary."""
    listed = list(entries)
    confirmed = [e for e in listed if e.status == "validated"]
    return {
        "problems": sum(e.category == "security" for e in confirmed),
        "faster": sum(e.category == "optimisation" for e in confirmed),
        "worth_a_look": sum(e.status in ("detected", "needs_investigation") for e in listed),
        "false_alarms": sum(e.status == "false_positive" for e in listed),
    }


#: Findings this many lines apart in one file are shown as belonging together.
NEAR = 10


def related(entries: Sequence[Entry]) -> list[Entry]:
    """Each entry told which other kinds of finding sit next to it."""
    placed: dict[str, list[tuple[int, Entry]]] = {}
    for entry in entries:
        if entry.status != "false_positive" and entry.excerpts and entry.excerpts[0].line:
            placed.setdefault(entry.excerpts[0].path, []).append((entry.excerpts[0].line, entry))
    out = []
    for entry in entries:
        near: list[str] = []
        first = entry.excerpts[0] if entry.excerpts else None
        if first and first.line and entry.status != "false_positive":
            near = [
                f"{other.title}, line {line}"
                for line, other in placed.get(first.path, [])
                if other.kind != entry.kind and abs(line - first.line) <= NEAR
            ]
        if near:
            linked = list(dict.fromkeys(near))[:3]
            entry = replace(entry, details=entry.details | {"related": linked})
        out.append(entry)
    return out


def render(summary: Summary, entries: Sequence[Entry]) -> str:
    entries = related(entries)
    counts = groups(entries)
    confirmed = [e for e in entries if e.status == "validated"]
    problems = [e for e in confirmed if e.category == "security"]
    faster = [e for e in confirmed if e.category == "optimisation"]
    unsure = [e for e in entries if e.status in ("detected", "needs_investigation")]
    out = [
        f"# TrustLens report: {plain(summary.repository)}",
        f"Checked {summary.checked.day} {summary.checked:%B %Y}. "
        f"Commit {code_span(summary.commit[:12])}. Licence {plain(summary.licence)}.",
        ", ".join(
            [
                counted(counts["problems"], "problem to fix", "problems to fix"),
                counted(counts["faster"], "way to make it faster", "ways to make it faster"),
                f"{counts['worth_a_look']} worth a look",
                counted(counts["false_alarms"], "false alarm removed", "false alarms removed"),
            ]
        )
        + ".",
    ]

    out.append(f"## {counted(len(problems), 'problem to fix', 'problems to fix')}")
    if not problems:
        out.append(
            "No problem could be confirmed in what was checked. See what was not checked below."
            if summary.gaps
            else "No problem could be confirmed. This does not prove that none exists."
        )
    for entry in problems:
        out += _entry(entry)

    out.append(f"## {counted(len(faster), 'way to make it faster', 'ways to make it faster')}")
    if not faster:
        out.append("No slow pattern was confirmed.")
    for entry in faster:
        out += _entry(entry)

    out.append(f"## {len(unsure)} worth a look")
    if unsure:
        out.append("We could not confirm these.")
    for group in _by_title(unsure):
        out += _entry(group[0]) if len(group) == 1 else _group(group)

    out.append("## What was not checked")
    out.append(
        "\n".join(f"- {plain(line)}" for line in [*summary.gaps, *summary.notes])
        or "Nothing was skipped."
    )

    out.append("## False alarms removed")
    removed = [e for e in entries if e.status == "false_positive"]
    if not removed:
        checked = any("ai" in e.details for e in entries)
        out.append(
            "None."
            if checked
            else "None. Nothing was double-checked, so nothing is ruled out as a false alarm."
        )
    for entry in removed:
        out += [
            f"### {plain(entry.title)}",
            _where(entry.excerpts[0]),
            *_checked(entry),
        ]
    return "\n\n".join(out) + "\n"


def _label(entry: Entry) -> str:
    if entry.category == "security":
        word = "not given" if entry.severity == "unknown" else str(entry.severity).capitalize()
        return f"Severity: {word}."
    return f"Expected effect: {str(entry.effect).capitalize()}. Not measured."


def _where(excerpt: Excerpt) -> str:
    return code_span(excerpt.path) + (f", line {excerpt.line}" if excerpt.line else "")


def _fence(excerpt: Excerpt) -> str:
    width = len(str(excerpt.first_line + len(excerpt.lines)))
    body = "\n".join(
        f"{number:>{width}}  {line}".rstrip()
        for number, line in enumerate(excerpt.lines, excerpt.first_line)
    )
    longest = max((len(run) for run in re.findall(r"`+", body)), default=0)
    fence = "`" * max(3, longest + 1)
    return f"{fence}\n{body}\n{fence}"


def _places(excerpts: Sequence[Excerpt], total: int) -> list[str]:
    out = []
    for excerpt in excerpts[:SHOWN_PLACES]:
        out.append(_where(excerpt))
        if excerpt.lines:
            out.append(_fence(excerpt))
    if total > SHOWN_PLACES:
        out.append(f"And {total - SHOWN_PLACES} more places.")
    return out


def _advisories(entry: Entry) -> list[str]:
    listed = entry.details.get("advisories") or []
    if not listed:
        return []
    lines = [
        f"- {code_span(a['id'])} "
        f"({'severity not given' if a['severity'] == 'unknown' else a['severity']})"
        + (f": {plain(a['summary'])}" if a["summary"] else "")
        + (f" Fixed in {plain(a['fixed'])}." if a["fixed"] else " No fix published.")
        for a in listed
    ]
    if more := entry.details.get("more"):
        lines.append(f"- And {more} more.")
    return ["\n".join(lines)]


def _entry(entry: Entry) -> list[str]:
    first = entry.excerpts[0]
    total = entry.details.get("places", len(entry.excerpts))
    where = f"{total} places" if total > 1 else _where(first)
    shown = _places(entry.excerpts, total) if total > 1 else []
    if total == 1 and first.lines:
        shown = [_fence(first)]
    return [
        f"### {plain(entry.title)}",
        f"{_label(entry)} {where}",
        f"**What is wrong.** {plain(entry.what)}",
        *_advisories(entry),
        *shown,
        f"**Why it matters.** {plain(entry.why)}",
        f"**How to fix it.** {plain(entry.fix)}",
        *_checked(entry),
        *_goes_with(entry),
        f"Found by {plain(entry.found_by)}.",
    ]


def _goes_with(entry: Entry) -> list[str]:
    near = entry.details.get("related")
    return [f"**Close by.** {plain('; '.join(near))}."] if near else []


SAID = {"real": "it is real", "false_alarm": "it is a false alarm", "unsure": "it cannot tell"}
ENDED = {
    "agreed_real": "Both think it is real.",
    "kept": "The advisory stands whatever they think.",
    "removed": "Both showed it is a false alarm, so it was removed.",
    "doubted": "Both doubt it. The scanner traced it, so it is kept as worth a look.",
    "disputed": "They did not agree, so it is worth a look.",
    "unsure": "They could not settle it.",
    "unreachable": "No way to reach it from outside was found, so it is worth a look.",
}


def _checked(entry: Entry) -> list[str]:
    ai = entry.details.get("ai")
    if not ai:
        return []
    lines = [
        f"- {who} check: {SAID[ai[key]['verdict']]}. {plain(ai[key]['reason'])}"
        for who, key in (("First", "first"), ("Second", "second"))
    ]
    if ai.get("reach"):
        lines.append(f"- How it is reached: {plain(ai['reach'])}")
    challenged = " The second challenged the first." if ai.get("challenged") else ""
    return [
        "**Checked by AI agents.** " + ENDED[ai["outcome"]] + challenged,
        "\n".join(lines),
    ]


def _by_title(entries: Sequence[Entry]) -> list[list[Entry]]:
    """Many matches of one kind read as one heading with its places."""
    found: dict[tuple, list[Entry]] = {}
    for number, entry in enumerate(entries):
        own = number if "ai" in entry.details else None
        found.setdefault((entry.category, entry.kind, entry.title, own), []).append(entry)
    return list(found.values())


def _group(entries: Sequence[Entry]) -> list[str]:
    head = entries[0]
    total = len(entries)
    excerpts = [e.excerpts[0] for e in entries]
    return [
        f"### {plain(head.title)} ({total})",
        f"{_label(head)} {total} places",
        f"**What is wrong.** {plain(head.what)}",
        *_places(excerpts, total),
        f"**Why it matters.** {plain(head.why)}",
        f"**How to fix it.** {plain(head.fix)}",
        f"Found by {plain(', '.join(sorted({e.found_by for e in entries})[:5]))}.",
    ]
