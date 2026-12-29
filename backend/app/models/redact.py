"""Blank out secrets. Every line keeps its number, so findings still point at the right place."""

import re
from collections.abc import Iterable

MARK = "[REDACTED]"

# Gitleaks is the main detector. These catch the plain cases it leaves, such as a short
# password in a connection string or a settings file.
PATTERNS = (
    re.compile(
        r"-----BEGIN [A-Z ]*PRIVATE KEY-----.*?(?:-----END [A-Z ]*PRIVATE KEY-----|\Z)", re.S
    ),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bgh[pousr]_[A-Za-z0-9]{36,}\b"),
    re.compile(r"(?<=://)[^/\s:@'\"]+:(?P<secret>[^/\s@'\"]{3,})(?=@)"),
    re.compile(
        r"""(?i)(?:password|passwd|pwd|secret|api_?key|access_?key|auth_?token|client_?secret)
            [\w-]*["']?\s*[:=]\s*(?P<quote>["'])(?P<secret>[^"'\n]{4,})(?P=quote)""",
        re.X,
    ),
)  # fmt: skip


def keeping_lines(found: str) -> str:
    return MARK + "\n" * found.count("\n")


def redact(text: str, secrets: Iterable[str] = ()) -> str:
    """Remove the secrets a scanner named, then anything the patterns recognise."""
    # Longest first, so a secret holding another is removed whole.
    for secret in sorted(set(secrets), key=len, reverse=True):
        if len(secret) >= 4:
            text = text.replace(secret, keeping_lines(secret))
    for pattern in PATTERNS:
        text = pattern.sub(_blank, text)
    return text


def _blank(match: re.Match[str]) -> str:
    whole = match.group(0)
    if "secret" not in match.re.groupindex:
        return keeping_lines(whole)
    start, end = (position - match.start() for position in match.span("secret"))
    return whole[:start] + keeping_lines(whole[start:end]) + whole[end:]
