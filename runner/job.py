"""One job from archive to redacted snapshot. Each step runs in its own sandbox."""

import json
import os
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

from runner.sandbox.base import Completed, Limits, Sandbox
from runner.scanners import run as scanners

CODE = Path(__file__).resolve().parent
PYTHON = Path(sys.base_prefix).resolve()
PYTHON_EXE = f"bin/python{sys.version_info.major}.{sys.version_info.minor}"
EXTRACT_LIMITS = Limits(memory_mb=512, seconds=120)
SECRETS_LIMITS = Limits(memory_mb=512, seconds=180)
PREPARE_LIMITS = Limits(memory_mb=768, seconds=180)
GITLEAKS_CONFIG = "[extend]\nuseDefault = true\n"


class Refused(Exception):
    """The code will not be taken in. Trying again would give the same answer."""


class ToolFailed(Exception):
    """A step did not finish. Worth another try."""


@dataclass(frozen=True)
class Tools:
    gitleaks: Path
    site_packages: Path


@dataclass(frozen=True)
class Prepared:
    snapshot: Path
    inventory: dict
    notes: dict
    gitleaks: list[dict]
    #: The unpacked code, for the scanners, and what was found, to keep out of their messages.
    source: Path
    secrets: list[str]


def require(done: Completed, step: str) -> None:
    if done.stopped:
        raise ToolFailed(f"{step} was stopped: it used too much {done.stopped}.")
    if done.exit_code != 0:
        raise ToolFailed(f"{step} failed with code {done.exit_code}: {done.stderr[-400:]}")


def load(path: Path, step: str, limit: int = 40 * 1024 * 1024) -> dict | list:
    """Read a report written from inside the sandbox, trusting nothing about it."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
        with os.fdopen(fd, "rb") as stream:
            data = stream.read(limit + 1)
        if len(data) > limit:
            raise ToolFailed(f"{step} wrote a report that is too large.")
        return json.loads(data)
    except (OSError, ValueError) as error:
        raise ToolFailed(f"{step} wrote no readable report.") from error


# Makes `runner` importable from wherever the sandbox put it, without listing its parent.
BOOT = """
import importlib.util, runpy, sys
root, site, module, *arguments = sys.argv[1:]
sys.path.append(site)
spec = importlib.util.spec_from_file_location(
    "runner", root + "/__init__.py", submodule_search_locations=[root])
sys.modules["runner"] = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sys.modules["runner"])
sys.argv = [module, *arguments]
runpy.run_module(module, run_name="__main__")
"""


def python_step(
    sandbox: Sandbox,
    module: str,
    arguments: Sequence[str],
    read: dict[str, Path],
    out: Path,
    limits: Limits,
    site: Path,
) -> Completed:
    """Run one of our own modules inside the sandbox. `{name}` in arguments is a mount."""
    return sandbox.run(
        lambda paths: [
            f"{paths['python']}/{PYTHON_EXE}",
            "-I",
            "-B",
            "-c",
            BOOT,
            paths["runner"],
            paths["site"],
            module,
            *(argument.format_map(paths) for argument in arguments),
        ],
        read={"python": PYTHON, "site": site, "runner": CODE, **read},
        out=out,
        limits=limits,
    )


def prepare(
    sandbox: Sandbox, tools: Tools, archive: Path, work: Path, strip_root: bool
) -> Prepared:
    """Extract, find secrets, redact and list. `work` is an empty folder the caller deletes."""
    extracted, found, made = work / "extracted", work / "secrets", work / "snapshot"
    source = extracted / "src"
    for folder in (source, found, made):
        folder.mkdir(parents=True)

    require(
        python_step(
            sandbox,
            "runner.extract.archive",
            ["{archive}", "{out}/src", "{out}/extract.json", "1" if strip_root else "0"],
            {"archive": archive},
            extracted,
            EXTRACT_LIMITS,
            tools.site_packages,
        ),
        "Unpacking",
    )
    notes = load(extracted / "extract.json", "Unpacking")
    if not isinstance(notes, dict):
        raise ToolFailed("Unpacking wrote no readable report.")
    if notes.get("refused"):
        raise Refused(str(notes["refused"])[:500])

    config = work / "gitleaks.toml"
    config.write_text(GITLEAKS_CONFIG)
    done = sandbox.run(
        lambda paths: [
            f"{paths['tools']}/{tools.gitleaks.name}",
            "dir",
            paths["source"],
            "--config",
            paths["config"],
            "--gitleaks-ignore-path",
            paths["tmp"],
            "--ignore-gitleaks-allow",
            "--report-format",
            "json",
            "--report-path",
            f"{paths['out']}/gitleaks.json",
            "--exit-code",
            "0",
            "--no-banner",
        ],
        read={"tools": tools.gitleaks.resolve().parent, "source": source, "config": config},
        out=found,
        limits=SECRETS_LIMITS,
    )
    require(done, "The secret scan")
    report = load(found / "gitleaks.json", "The secret scan")
    if not isinstance(report, list):
        raise ToolFailed("The secret scan wrote no readable report.")

    require(
        python_step(
            sandbox,
            "runner.inventory.prepare",
            ["{source}", "{secrets}/gitleaks.json", "{out}"],
            {"source": source, "secrets": found},
            made,
            PREPARE_LIMITS,
            tools.site_packages,
        ),
        "Redacting and listing the files",
    )
    inventory = load(made / "inventory.json", "Listing the files")
    snapshot = made / "snapshot.zip"
    if not isinstance(inventory, dict) or snapshot.is_symlink() or not snapshot.is_file():
        raise ToolFailed("Listing the files produced nothing usable.")
    # Findings keep the rule and the place, never the matched text.
    leaks = [
        {
            "rule": str(entry.get("RuleID", ""))[:100],
            "description": str(entry.get("Description", ""))[:300],
            "path": relative_to_source(str(entry.get("File", ""))),
            "start_line": int(entry.get("StartLine", 0)),
            "end_line": int(entry.get("EndLine", 0)),
        }
        for entry in report
    ]
    secrets = [str(entry.get("Secret", "")) for entry in report]
    return Prepared(snapshot, inventory, notes, leaks, source, secrets)


def scan(sandbox: Sandbox, tools_dir: Path, made: Prepared, work: Path) -> scanners.Scan:
    toolbox = scanners.toolbox(tools_dir, PYTHON, PYTHON_EXE)
    return scanners.scan(sandbox, toolbox, made.source, work, tools_dir, made.secrets)


def relative_to_source(path: str) -> str:
    """Gitleaks reports the path it saw inside the sandbox."""
    _, marker, rest = path.partition("/box/source/")
    if marker:
        return rest
    return path.partition("/extracted/src/")[2] or path
