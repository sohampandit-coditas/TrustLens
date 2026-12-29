"""What a scanner sends back, treated as untrusted: bounded, validated, then stored once."""

import json
import shutil
import zipfile
from typing import Annotated, BinaryIO, Literal, Self

from pydantic import BaseModel, Field, StringConstraints, model_validator
from sqlalchemy.orm import Session

from app.db.models import Codebase, CodeFile
from app.services.storage import Storage

REPORT_LIMIT = 30 * 1024 * 1024
SNAPSHOT_LIMIT = 100 * 1024 * 1024
UNPACKED_LIMIT = 320 * 1024 * 1024
MEMBER_LIMIT = 8 * 1024 * 1024


def relative(path: str) -> str:
    if path.startswith("/") or any(part in ("", ".", "..") for part in path.split("/")):
        raise ValueError("not a relative path")
    return path


FilePath = Annotated[str, StringConstraints(min_length=1, max_length=2000)]
Short = Annotated[str, StringConstraints(max_length=600)]
Sha256 = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Count = Annotated[int, Field(ge=0, le=2**31 - 1)]


class FileEntry(BaseModel):
    path: FilePath
    language: Annotated[str, StringConstraints(max_length=32)] | None
    sha256: Sha256
    size: Count
    line_count: Count
    stored: bool

    @model_validator(mode="after")
    def check_path(self) -> Self:
        relative(self.path)
        return self


class Symbol(BaseModel):
    name: Annotated[str, StringConstraints(max_length=200)]
    kind: Literal["function", "class"]
    start_line: Count
    end_line: Count


class Inventory(BaseModel):
    files: list[FileEntry] = Field(max_length=20_000)
    manifests: list[FilePath] = Field(max_length=2000)
    frameworks: list[Short] = Field(max_length=50)
    languages: dict[Short, Count] = Field(max_length=50)
    symbols: dict[FilePath, list[Symbol]] = Field(max_length=20_000)
    lfs_files: list[FilePath] = Field(max_length=20_000)
    #: Top-level package names the code imports.
    imports: list[Short] = Field(default=[], max_length=5000)


class Notes(BaseModel):
    nested_archives: list[FilePath] = Field(default=[], max_length=20_000)
    scanner_settings_left_out: list[FilePath] = Field(default=[], max_length=20_000)


class Secret(BaseModel):
    """Where a secret is. The secret itself never leaves the scanner."""

    rule: Short
    description: Short
    path: FilePath
    start_line: Count
    end_line: Count


class ToolFinding(BaseModel):
    rule: Short
    path: FilePath
    line: Count
    end_line: Count
    kind: Short | None = None
    possible: bool = False
    severity: Short | None = None
    confidence: Short | None = None
    title: Short = ""
    message: Short = ""
    fix: Short = ""


class ToolResult(BaseModel):
    tool: Literal["opengrep", "bandit", "ruff", "trivy", "osv-scanner", "syft"]
    status: Literal["succeeded", "failed", "timed_out", "unreadable"]
    exit_code: int | None = None
    reason: Short | None = None
    version: Annotated[str, StringConstraints(max_length=100)] = ""
    findings: list[ToolFinding] = Field(default=[], max_length=10_000)
    unread: list[FilePath] = Field(default=[], max_length=200)


class Package(BaseModel):
    ecosystem: Annotated[str, StringConstraints(max_length=40)]
    name: Annotated[str, StringConstraints(min_length=1, max_length=214)]
    version: Annotated[str, StringConstraints(max_length=100)]
    manifest: FilePath
    dev: bool = False


class Report(BaseModel):
    outcome: Literal["succeeded", "refused", "failed"]
    reason: Short | None = None
    sandbox: Short | None = None
    inventory: Inventory | None = None
    notes: Notes = Notes()
    secrets: list[Secret] = Field(default=[], max_length=5000)
    tools: list[ToolResult] = Field(default=[], max_length=6)
    packages: list[Package] = Field(default=[], max_length=20_000)

    @model_validator(mode="after")
    def complete(self) -> Self:
        if self.outcome == "succeeded" and self.inventory is None:
            raise ValueError("a successful result needs an inventory")
        return self


class BadResult(Exception):
    pass


def store(
    session: Session, storage: Storage, codebase: Codebase, report: Report, snapshot: BinaryIO
) -> None:
    """Keep the redacted snapshot, the file list and the symbol index."""
    inventory = report.inventory
    assert inventory is not None  # noqa: S101  (the model guarantees it for a success)
    target = storage.snapshot(codebase.id)
    partial = target.with_suffix(".part")
    with partial.open("wb") as out:
        shutil.copyfileobj(snapshot, out)
    try:
        _check_snapshot(partial, {entry.path for entry in inventory.files if entry.stored})
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)

    session.query(CodeFile).filter(CodeFile.codebase_id == codebase.id).delete()
    session.add_all(
        CodeFile(codebase_id=codebase.id, **entry.model_dump(exclude={"size"}))
        for entry in inventory.files
    )
    storage.symbols(codebase.id).write_text(
        json.dumps({p: [s.model_dump() for s in found] for p, found in inventory.symbols.items()})
    )
    codebase.inventory = {
        "file_count": len(inventory.files),
        "line_count": sum(entry.line_count for entry in inventory.files),
        "languages": inventory.languages,
        "frameworks": inventory.frameworks,
        "manifests": inventory.manifests,
        "symbol_count": sum(len(found) for found in inventory.symbols.values()),
        "secrets": [secret.model_dump() for secret in report.secrets],
    }


#: What each scanner was looking for, in words a person knows.
TOOL_WORDS = {
    "opengrep": "Tracing user input through the code",
    "bandit": "Python security patterns",
    "ruff": "Python security and speed patterns",
    "trivy": "Configuration files such as Dockerfiles",
    "osv-scanner": "Listing installed packages",
    "syft": "Second list of installed packages",
}
TOOL_ENDS = {
    "failed": "failed",
    "timed_out": "ran out of time or memory",
    "unreadable": "gave a result that could not be read",
}
#: Languages the code rules know. Others are listed as not checked.
CODE_LANGUAGES = frozenset({"python", "javascript", "typescript", "tsx", "c_sharp", "csharp"})
PROGRAMMING = CODE_LANGUAGES | {"java", "go", "ruby", "php", "rust", "kotlin", "swift", "c", "cpp"}


def gaps_of(report: Report) -> list[str]:
    """What should have been checked and was not, in words."""
    inventory, notes = report.inventory, report.notes
    assert inventory is not None  # noqa: S101
    gaps = []
    ran = {result.tool for result in report.tools}
    for tool, words in TOOL_WORDS.items():
        if tool not in ran:
            gaps.append(f"{words}: did not run.")
    for result in report.tools:
        words = TOOL_WORDS[result.tool]
        if result.status != "succeeded":
            detail = f" {result.reason}" if result.reason else ""
            gaps.append(f"{words}: {TOOL_ENDS[result.status]}.{detail}")
        elif result.unread:
            listed = ", ".join(result.unread[:5])
            gaps.append(f"{words}: {len(result.unread)} files could not be read ({listed}).")
    if any(entry.path.rsplit("/", 1)[-1] == ".gitmodules" for entry in inventory.files):
        gaps.append("Submodules are not part of the download, so their code is missing.")
    if inventory.lfs_files:
        gaps.append(f"{len(inventory.lfs_files)} Git LFS files hold only a pointer.")
    if notes.nested_archives:
        gaps.append(f"{len(notes.nested_archives)} archives inside the code were not opened.")
    large = sum(1 for e in inventory.files if not e.stored and e.language and e.size > 2**21)
    if large:
        gaps.append(f"{large} source files over 2 MB were not kept.")
    return gaps


def notes_of(report: Report) -> list[str]:
    """What this kind of check never looks at, for this codebase."""
    inventory = report.inventory
    assert inventory is not None  # noqa: S101
    notes = []
    other = sorted(set(inventory.languages) & (PROGRAMMING - CODE_LANGUAGES))
    if other:
        notes.append(f"No code rules for {', '.join(other)}: only packages and settings.")
    if any(p.rsplit("/", 1)[-1] == "requirements.txt" for p in inventory.manifests):
        notes.append("Packages that requirements.txt pulls in indirectly were not looked up.")
    notes.append("Vendored and minified files were not scanned.")
    if report.notes.scanner_settings_left_out:
        notes.append("The repository's own scanner settings were ignored.")
    notes.append("Nothing was run, so speed was not measured and no attack was tried.")
    return notes


def raw_of(report: Report) -> dict:
    """What the worker needs to make findings. Dropped once the report is stored."""
    assert report.inventory is not None  # noqa: S101
    return {
        "tools": [result.model_dump(exclude_defaults=False) for result in report.tools],
        "packages": [package.model_dump() for package in report.packages],
        "secrets": [secret.model_dump() for secret in report.secrets],
        "imports": report.inventory.imports,
    }


def _check_snapshot(path, expected: set[str]) -> None:
    """The snapshot holds exactly the files the inventory says it kept, within bounds."""
    try:
        with zipfile.ZipFile(path) as bundle:
            entries = bundle.infolist()
    except zipfile.BadZipFile as error:
        raise BadResult("The snapshot is not a ZIP file.") from error
    names = [entry.filename for entry in entries]
    if len(names) != len(set(names)) or set(names) != expected:
        raise BadResult("The snapshot does not match its file list.")
    if any(entry.file_size > MEMBER_LIMIT for entry in entries):
        raise BadResult("A file in the snapshot is too large.")
    if sum(entry.file_size for entry in entries) > UNPACKED_LIMIT:
        raise BadResult("The snapshot is too large.")
