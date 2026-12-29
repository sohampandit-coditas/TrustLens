"""Packages: which have known vulnerabilities, and which are listed but never imported."""

import json
import re
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from app.domain.findings import (
    SEVERITIES,
    Category,
    Draft,
    FindingStatus,
    Place,
    speedup,
)

WORDS = {"CRITICAL": "critical", "HIGH": "high", "MODERATE": "medium", "MEDIUM": "medium",
         "LOW": "low"}  # fmt: skip
LISTED = 8

#: PyPI names whose import name is different.
IMPORT_NAMES = {
    "beautifulsoup4": "bs4", "django-allauth": "allauth", "django-crispy-forms": "crispy_forms",
    "django-heroku": "django_heroku", "djangorestframework": "rest_framework",
    "python-dateutil": "dateutil", "python-dotenv": "dotenv", "pyjwt": "jwt", "pyyaml": "yaml",
    "pillow": "PIL", "psycopg2-binary": "psycopg2", "scikit-learn": "sklearn",
    "opencv-python": "cv2", "attrs": "attr", "protobuf": "google", "pycryptodome": "Crypto",
    "python-jose": "jose", "msgpack-python": "msgpack", "pyopenssl": "OpenSSL",
}  # fmt: skip
#: Run as programs or loaded by configuration, so never imported.
TOOLS = frozenset(
    {
        "gunicorn", "uwsgi", "uvicorn", "whitenoise", "pytest", "black", "flake8", "coverage",
        "pip", "setuptools", "wheel", "nodemon", "mocha", "jest", "eslint", "prettier",
        "typescript", "webpack", "grunt", "grunt-cli", "cypress", "selenium", "daphne",
    }
)  # fmt: skip


# Advisories


def merge_aliases(records: Iterable[Mapping[str, Any]]) -> list[Mapping[str, Any]]:
    """One advisory for each vulnerability. A GitHub record is preferred: it states severity."""
    ordered = sorted(records, key=lambda r: (not r["id"].startswith("GHSA"), r["id"]))
    seen: set[str] = set()
    kept = []
    for record in ordered:
        names = {record["id"], *record.get("aliases", [])}
        if not record.get("withdrawn") and not names & seen:
            kept.append(record)
        seen |= names
    return kept


def severity_of(record: Mapping[str, Any]) -> str:
    stated = str((record.get("database_specific") or {}).get("severity", "")).upper()
    if stated in WORDS:
        return WORDS[stated]
    for entry in record.get("severity") or []:
        if entry.get("type") == "CVSS_V3":
            return _rating(cvss3(entry.get("score", "")))
    return "unknown"


def cvss3(vector: str) -> float | None:
    """The CVSS 3.x base score, from the published formula."""
    values = dict(part.split(":", 1) for part in vector.split("/")[1:] if ":" in part)
    try:
        changed = values["S"] == "C"
        impacts = [{"H": 0.56, "L": 0.22, "N": 0.0}[values[name]] for name in ("C", "I", "A")]
        privileges = {"N": 0.85, "L": 0.68 if changed else 0.62, "H": 0.5 if changed else 0.27}
        exploit = (
            8.22
            * {"N": 0.85, "A": 0.62, "L": 0.55, "P": 0.2}[values["AV"]]
            * {"L": 0.77, "H": 0.44}[values["AC"]]
            * privileges[values["PR"]]
            * {"N": 0.85, "R": 0.62}[values["UI"]]
        )
    except KeyError:
        return None
    base = 1 - (1 - impacts[0]) * (1 - impacts[1]) * (1 - impacts[2])
    impact = 7.52 * (base - 0.029) - 3.25 * (base - 0.02) ** 15 if changed else 6.42 * base
    if impact <= 0:
        return 0.0
    total = min((impact + exploit) * (1.08 if changed else 1), 10)
    return _round_up(total)


def _round_up(value: float) -> float:
    scaled = round(value * 100_000)
    return scaled / 100_000 if scaled % 10_000 == 0 else (scaled // 10_000 + 1) / 10


def _rating(score: float | None) -> str:
    if score is None:
        return "unknown"
    if score >= 9:
        return "critical"
    if score >= 7:
        return "high"
    return "medium" if score >= 4 else "low"


def version_key(version: str) -> tuple:
    """Numbers compare as numbers; a pre-release comes before its release."""
    release, _, pre = version.lstrip("v").partition("-")
    numbers = tuple(int(n) if n.isdigit() else 0 for n in re.split(r"[.+]", release))
    numbers += (0,) * (5 - len(numbers))
    return numbers, pre == "", pre


def fixed_in(record: Mapping[str, Any], ecosystem: str, name: str, version: str) -> str | None:
    """The first release after `version` that the advisory calls fixed."""
    fixes = [
        event["fixed"]
        for affected in record.get("affected") or []
        if _same(affected.get("package") or {}, ecosystem, name)
        for span in affected.get("ranges") or []
        if span.get("type") != "GIT"
        for event in span.get("events") or []
        if "fixed" in event and version_key(event["fixed"]) > version_key(version)
    ]
    return min(fixes, key=version_key) if fixes else None


def _same(package: Mapping[str, str], ecosystem: str, name: str) -> bool:
    return package.get("ecosystem") == ecosystem and normal(package.get("name", "")) == normal(name)


def normal(name: str) -> str:
    return re.sub(r"[-_.]+", "-", name).lower()


def vulnerable(
    packages: Iterable[Mapping[str, Any]],
    advisories: Mapping[tuple[str, str, str], Sequence[Mapping[str, Any]]],
    lines: Mapping[tuple[str, str, str, str], int],
) -> list[Draft]:
    """One problem for each vulnerable package version, however many advisories it has."""
    grouped: dict[tuple[str, str, str], list[Mapping[str, Any]]] = {}
    for package in packages:
        key = (package["ecosystem"], package["name"], package["version"])
        if advisories.get(key):
            grouped.setdefault(key, []).append(package)

    drafts = []
    for (ecosystem, name, version), listed in grouped.items():
        records = merge_aliases(advisories[(ecosystem, name, version)])
        if not records:
            continue
        entries = [
            {
                "id": record["id"],
                "severity": severity_of(record),
                "summary": str(record.get("summary") or "")[:200],
                "fixed": fixed_in(record, ecosystem, name, version),
            }
            for record in records
        ]
        entries.sort(key=lambda e: (SEVERITIES.index(e["severity"]), e["id"]))
        fixes = [e["fixed"] for e in entries if e["fixed"]]
        unfixed = len(entries) - len(fixes)
        if not fixes:
            fix = f"No fixed release is published yet. Consider replacing {name}."
        else:
            fix = f"Update {name} to {max(fixes, key=version_key)} or later."
            if unfixed:
                fix += f" {unfixed} of these have no published fix."
        places = sorted(
            {Place(p["manifest"], *_line(lines, p)) for p in listed},
            key=lambda at: (at.line == 0, at.path),
        )
        count = len(entries)
        worst = entries[0]["severity"]
        many = "a known vulnerability" if count == 1 else f"{count} known vulnerabilities"
        covers = "A published advisory covers" if count == 1 else "Published advisories cover"
        dev = all(p.get("dev") for p in listed)
        used = " It is only used while developing." if dev else ""
        drafts.append(
            Draft(
                Category.SECURITY,
                "vulnerable-package",
                f"{name} {version} has {many}",
                f"The {ecosystem} package {name}, version {version}, is listed in this project. "
                f"{covers} this version.{used}",
                "Known vulnerabilities have public descriptions, so attackers can look for them. "
                "Whether your code reaches the vulnerable part was not checked.",
                fix,
                FindingStatus.VALIDATED,
                places,
                severity=worst,
                found_by=[("OSV", str(entries[0]["id"]))],
                basis="advisory",
                details={
                    "key": f"{ecosystem}:{name}@{version}",
                    "dev": dev,
                    "advisories": entries[:LISTED],
                    "more": max(0, count - LISTED),
                },
            )
        )
    return drafts


def _line(lines: Mapping, package: Mapping[str, Any]) -> tuple[int, int]:
    found = lines.get(
        (package["manifest"], package["ecosystem"], package["name"], package["version"]), 0
    )
    return found, found


# Where a manifest names a package


def declared_lines(
    path: str, text: str, packages: Iterable[Mapping[str, Any]]
) -> dict[tuple[str, str, str, str], int]:
    """The line of each package in a manifest, only where it can be told for certain."""
    wanted = [p for p in packages if p["manifest"] == path]
    name = path.rsplit("/", 1)[-1].lower()
    lines = text.split("\n")
    found: dict[tuple[str, str, str, str], int] = {}
    if name.startswith("requirements") and name.endswith(".txt"):
        pins = {}
        for number, line in enumerate(lines, 1):
            match = re.match(r"\s*([A-Za-z0-9._-]+)\s*(?:\[[^\]]*\])?\s*==\s*([\w.+-]+)", line)
            if match:
                pins[(normal(match[1]), match[2])] = number
        for p in wanted:
            if number := pins.get((normal(p["name"]), p["version"])):
                found[(path, p["ecosystem"], p["name"], p["version"])] = number
    elif name == "package-lock.json":
        entries: dict[tuple[str, str], int] = {}
        for number, line in enumerate(lines, 1):
            key = re.match(r'\s*"(?:(?:.*/)?node_modules/)?((?:@[^/"]+/)?[^/"]+)": \{\s*$', line)
            if not key:
                continue
            for following in lines[number : number + 2]:
                version = re.match(r'\s*"version": "([^"]+)"', following)
                if version:
                    entries.setdefault((key[1], version[1]), number)
        for p in wanted:
            if number := entries.get((p["name"], p["version"])):
                found[(path, p["ecosystem"], p["name"], p["version"])] = number
    return found


# Listed and never imported


def declared(path: str, text: str) -> list[tuple[str, str, int]]:
    """(ecosystem, name, line) for the packages a project asks for itself."""
    name = path.rsplit("/", 1)[-1].lower()
    lines = text.split("\n")
    if name == "requirements.txt":
        return [
            ("PyPI", match[1], number)
            for number, line in enumerate(lines, 1)
            if (match := re.match(r"\s*([A-Za-z0-9][A-Za-z0-9._-]*)", line))
        ]
    if name != "package.json":
        return []
    try:
        listed = json.loads(text).get("dependencies") or {}
        names = list(listed)
    except (ValueError, AttributeError):
        return []
    found = []
    for package in names:
        key = re.compile(rf'\s*"{re.escape(package)}"\s*:')
        number = next((n for n, line in enumerate(lines, 1) if key.match(line)), 0)
        found.append(("npm", package, number))
    return found


def unused(manifests: Mapping[str, str], imports: Iterable[str]) -> list[Draft]:
    """Worth a look only: plugins and build tools are often loaded by name."""
    asked = {normal(name) for name in imports}
    drafts = []
    for path, text in manifests.items():
        for ecosystem, name, line in declared(path, text):
            plain = normal(name)
            if ecosystem == "PyPI":
                used = normal(IMPORT_NAMES.get(plain, plain)) in asked or plain in asked
                used = (
                    used or normal(plain.removeprefix("django-").removeprefix("python-")) in asked
                )
            else:
                used = plain in asked
            if used or plain in TOOLS or name.startswith("@types/"):
                continue
            draft = speedup(
                "unused-package", Place(path, line, line), ("TrustLens", "unused-package"), False
            )
            draft.title = f"{name} is listed but never imported"
            draft.details["key"] = name
            drafts.append(draft)
    return drafts
