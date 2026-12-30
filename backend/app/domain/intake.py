"""The rules for taking code in. Nothing here touches the web, the database or the disk."""

import re
from enum import StrEnum


class Origin(StrEnum):
    GITHUB = "github_public"
    ZIP = "zip"


class CodebaseStatus(StrEnum):
    #: GitHub's hourly limit is used up; the checks run when it frees.
    WAITING = "waiting"
    QUEUED = "queued"
    READY = "ready"
    REJECTED = "rejected"


class Mode(StrEnum):
    HOSTED = "hosted"
    LOCAL = "local"
    SCANNERS_ONLY = "scanners_only"


class InvestigationStatus(StrEnum):
    QUEUED = "queued"
    SCANNING = "scanning"
    #: The scanners are done and agents are checking what they found.
    INVESTIGATING = "investigating"
    #: The agents' answers are being challenged and decided.
    VERIFYING = "verifying"
    #: The checking is done; the report is being written.
    REPORTING = "reporting"
    #: The report is stored and the code is being deleted.
    PURGING = "purging"
    COMPLETE = "complete"
    COMPLETE_WITH_GAPS = "complete_with_gaps"
    FAILED = "failed"
    CANCELLED = "cancelled"


class JobStatus(StrEnum):
    QUEUED = "queued"
    LEASED = "leased"
    SUCCEEDED = "succeeded"
    FAILED = "failed"


RUNNING = (
    InvestigationStatus.QUEUED,
    InvestigationStatus.SCANNING,
    InvestigationStatus.INVESTIGATING,
    InvestigationStatus.VERIFYING,
    InvestigationStatus.REPORTING,
    InvestigationStatus.PURGING,
)
FINISHED = (InvestigationStatus.COMPLETE, InvestigationStatus.COMPLETE_WITH_GAPS)

#: Code is sent to a hosted model only under one of these. Scanning needs no licence.
OPEN_LICENCES = frozenset(
    {
        "0BSD", "AGPL-3.0", "Apache-2.0", "Artistic-2.0", "BSD-2-Clause", "BSD-3-Clause",
        "BSL-1.0", "EPL-2.0", "EUPL-1.2", "GPL-2.0", "GPL-3.0", "ISC", "LGPL-2.1", "LGPL-3.0",
        "MIT", "MPL-2.0", "MS-PL", "Unlicense", "Zlib",
    }
)  # fmt: skip


def kept_from_models(origin: str, licence: str | None) -> str | None:
    """Why this code may not be sent to a hosted model, or None when it may."""
    if origin != Origin.GITHUB:
        return "only public GitHub repositories are sent to an AI service."
    if licence not in OPEN_LICENCES:
        return "the repository has no approved open-source licence."
    return None


OWNER = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})")
REPOSITORY = re.compile(r"[A-Za-z0-9._-]{1,100}")
REFERENCE = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._/+-]{0,199}")


class BadName(ValueError):
    """What was typed is not a repository or reference name."""


def parse_repository(text: str) -> tuple[str, str]:
    """`owner/repository`, and nothing that looks like an address."""
    owner, _, repo = text.strip().partition("/")
    if not (OWNER.fullmatch(owner) and REPOSITORY.fullmatch(repo)) or repo in (".", ".."):
        raise BadName("Enter the repository as owner/repository, for example OWASP/NodeGoat.")
    return owner, repo


def check_reference(text: str) -> str:
    text = text.strip()
    if not REFERENCE.fullmatch(text) or ".." in text or "//" in text or text.endswith("/"):
        raise BadName("That is not a branch, tag or commit name.")
    return text
