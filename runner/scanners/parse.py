"""Turn each scanner's own report into one shape. A report is untrusted until it has parsed."""

import re
from dataclasses import dataclass, field
from typing import Any

#: Lines an extractor of OSV-Scanner prints when it could not read a manifest.
OSV_UNREADABLE = re.compile(r"^Error running \S+ extractor: (?P<path>.+?): could not extract", re.M)
ECOSYSTEMS = {"npm": "npm", "python": "PyPI"}
#: Code that is shipped with a project but was not written for it.
VENDORED = re.compile(r"(^|/)(vendor|vendors|node_modules|bower_components)/|\.min\.(js|css)$")


class Unreadable(Exception):
    """The scanner's report is not in the form it promises."""


@dataclass(frozen=True)
class Parsed:
    findings: list[dict] = field(default_factory=list)
    packages: list[dict] = field(default_factory=list)
    #: Files the scanner said it could not read.
    unread: list[str] = field(default_factory=list)


def relative(path: str, root: str) -> str:
    """A path as the scanner saw it, made relative to the folder it was given."""
    for prefix in (root, root.lstrip("/")):
        if path.startswith(f"{prefix}/"):
            return path[len(prefix) + 1 :]
    return path.removeprefix("./").lstrip("/")


def finding(rule: str, path: str, line: Any, **more: Any) -> dict:
    start = int(line or 0)
    return {
        "rule": str(rule)[:200],
        "path": path[:2000],
        "line": start,
        "end_line": int(more.pop("end_line", None) or start),
        **more,
    }


def opengrep(data: dict, root: str) -> Parsed:
    found, unread = [], []
    for result in data["results"]:
        extra = result["extra"]
        metadata = extra.get("metadata") or {}
        rule = result["check_id"]
        found.append(
            finding(
                rule[rule.find("tl.") :],
                relative(result["path"], root),
                result["start"]["line"],
                end_line=result["end"]["line"],
                kind=metadata.get("kind"),
                possible=metadata.get("certainty") == "possible",
                severity=extra.get("severity"),
                message=extra.get("message", ""),
            )
        )
    for error in data.get("errors", []):
        if not error.get("path"):
            raise Unreadable(str(error.get("message", "it reported an error"))[:200])
        unread.append(relative(error["path"], root))
    return Parsed(findings=found, unread=sorted(set(unread)))


def bandit(data: dict, root: str) -> Parsed:
    found = [
        finding(
            result["test_id"],
            relative(result["filename"], root),
            result["line_number"],
            end_line=max(result.get("line_range") or [result["line_number"]]),
            severity=result.get("issue_severity"),
            confidence=result.get("issue_confidence"),
            title=result.get("test_name", ""),
            message=result.get("issue_text", ""),
        )
        for result in data["results"]
    ]
    unread = [relative(error["filename"], root) for error in data.get("errors", [])]
    return Parsed(findings=found, unread=unread)


def ruff(data: list, root: str) -> Parsed:
    found, unread = [], []
    for result in data:
        code = result.get("code")
        path = relative(result["filename"], root)
        if not code or not code[0].isupper():
            unread.append(path)
            continue
        found.append(
            finding(
                code,
                path,
                result["location"]["row"],
                end_line=result["end_location"]["row"],
                message=result.get("message", ""),
            )
        )
    return Parsed(findings=found, unread=sorted(set(unread)))


def trivy(data: dict, root: str) -> Parsed:
    found = []
    for result in data.get("Results") or []:
        path = relative(result["Target"], root)
        for check in result.get("Misconfigurations") or []:
            where = check.get("CauseMetadata") or {}
            found.append(
                finding(
                    check["ID"],
                    path,
                    where.get("StartLine"),
                    end_line=where.get("EndLine"),
                    severity=check.get("Severity"),
                    title=check.get("Title", ""),
                    message=check.get("Description", ""),
                    fix=check.get("Resolution", ""),
                )
            )
    return Parsed(findings=found)


def osv_packages(data: dict, root: str) -> Parsed:
    """The packages only. Its own list of vulnerabilities is never read: it has no database."""
    packages = []
    for result in data.get("results") or []:
        manifest = relative(result["source"]["path"], root)
        for entry in result["packages"]:
            package = entry["package"]
            packages.append(
                {
                    "ecosystem": package["ecosystem"],
                    "name": package["name"],
                    "version": package.get("version", ""),
                    "manifest": manifest,
                    "dev": "dev" in (entry.get("dependency_groups") or []),
                }
            )
    return Parsed(packages=packages)


def syft(data: dict, root: str) -> Parsed:
    packages = []
    for artifact in data["artifacts"]:
        ecosystem = ECOSYSTEMS.get(artifact.get("type"))
        locations = artifact.get("locations") or []
        if ecosystem and artifact.get("version") and locations:
            packages.append(
                {
                    "ecosystem": ecosystem,
                    "name": artifact["name"],
                    "version": artifact["version"],
                    "manifest": relative(locations[0]["path"], root),
                    "dev": False,
                }
            )
    return Parsed(packages=packages)
