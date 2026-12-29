"""Run every scanner on the unpacked code, one at a time, each in its own sandbox.

A scanner that fails is recorded as failed. It is never recorded as having found nothing.
"""

import json
import logging
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

from runner.inventory.redact import redact
from runner.sandbox.base import Completed, Limits, Sandbox
from runner.scanners import parse

logger = logging.getLogger("trustlens.runner")

RULES = Path(__file__).resolve().parents[2] / "rules"
RULE_FILES = ("python.yaml", "javascript.yaml", "csharp.yaml")
#: What opengrep passes over. Written into the code's root, in place of its own defaults.
IGNORED = "vendor/\nvendors/\nnode_modules/\nbower_components/\n*.min.js\n*.min.css\n"
REPORT_LIMIT = 40 * 1024 * 1024
FINDING_LIMIT = 10_000
PACKAGE_LIMIT = 20_000
LIMITS = Limits(memory_mb=1024, tasks=128, seconds=300, tmp_mb=512)


@dataclass(frozen=True)
class Tool:
    name: str
    #: The folder holding the program, mounted as `{program}`.
    program: Path
    arguments: tuple[str, ...]
    parse: Callable[..., parse.Parsed]
    #: Exit codes that mean it ran to the end.
    finished: frozenset[int] = frozenset({0})
    read: Mapping[str, Path] = field(default_factory=dict)
    #: A Python module run with the sandbox's interpreter, instead of a program.
    module: str | None = None
    env: Mapping[str, str] = field(default_factory=dict)


@dataclass(frozen=True)
class Scan:
    tools: list[dict]
    packages: list[dict]


def toolbox(tools_dir: Path, python: Path, python_exe: str) -> list[Tool]:
    """The scanners, with the arguments that keep a repository from steering them."""

    def program(name: str) -> Path:
        return (tools_dir / "bin" / name).resolve().parent

    site = next((tools_dir / "python-tools" / "lib").glob("python*/site-packages"), None)
    rules = tuple(arg for name in RULE_FILES for arg in ("-f", f"{{rules}}/{name}"))
    return [
        Tool(
            "opengrep",
            program("opengrep"),
            (
                "{program}/opengrep",
                "scan",
                *rules,
                "--json-output={out}/report.json",
                "--disable-version-check",
                "--no-git-ignore",
                "--timeout",
                "20",
                "{source}",
            ),
            parse.opengrep,
            finished=frozenset({0, 1}),
            read={"rules": RULES},
        ),
        Tool(
            "bandit",
            python,
            (
                f"{{program}}/{python_exe}",
                "-I",
                "-B",
                "-c",
                "import sys, runpy; sys.path.append(sys.argv.pop(1));"
                " runpy.run_module('bandit', run_name='__main__')",
                "{site}",
                "-r",
                "{source}",
                "-f",
                "json",
                "-o",
                "{out}/report.json",
                "-q",
                "--ignore-nosec",
                "--ini",
                "/dev/null",
                "-x",
                "*/vendor/*,*/node_modules/*",
            ),
            parse.bandit,
            finished=frozenset({0, 1}),
            read={"site": site} if site else {},
        ),
        Tool(
            "ruff",
            tools_dir / "python-tools" / "bin",
            (
                "{program}/ruff",
                "check",
                "{source}",
                "--isolated",
                "--no-cache",
                "--ignore-noqa",
                "--select",
                "S,ASYNC,PERF",
                "--exit-zero",
                "--output-format",
                "json",
                "--output-file",
                "{out}/report.json",
            ),
            parse.ruff,
        ),
        Tool(
            "trivy",
            program("trivy"),
            (
                "{program}/trivy",
                "fs",
                "--scanners",
                "misconfig",
                "--skip-check-update",
                "--skip-version-check",
                "--disable-telemetry",
                "--cache-dir",
                "{tmp}/trivy",
                "--quiet",
                "--format",
                "json",
                "--output",
                "{out}/report.json",
                "{source}",
            ),
            parse.trivy,
        ),
        Tool(
            "osv-scanner",
            program("osv-scanner"),
            (
                "{program}/osv-scanner",
                "scan",
                "source",
                "-r",
                "--offline",
                "--no-resolve",
                "--all-packages",
                "--no-ignore",
                "--format",
                "json",
                "--output-file",
                "{out}/report.json",
                "{source}",
            ),
            parse.osv_packages,
            # 127: it has no database, which is expected. 128: it found nothing to list.
            finished=frozenset({0, 1, 127, 128}),
        ),
        Tool(
            "syft",
            program("syft"),
            ("{program}/syft", "scan", "dir:{source}", "-o", "json={out}/report.json", "--quiet"),
            parse.syft,
            env={"SYFT_CHECK_FOR_APP_UPDATE": "false"},
        ),
    ]


def version_of(tools_dir: Path, name: str) -> str:
    """The pinned version, read from where the installer put it."""
    if name in ("bandit", "ruff"):
        site = next((tools_dir / "python-tools" / "lib").glob("python*/site-packages"), None)
        found = next(site.glob(f"{name}-*.dist-info"), None) if site else None
        return found.name.removeprefix(f"{name}-").removesuffix(".dist-info") if found else ""
    program = (tools_dir / "bin" / name).resolve()
    return program.parent.parent.name if program.exists() else ""


def scan(
    sandbox: Sandbox,
    tools: list[Tool],
    source: Path,
    work: Path,
    tools_dir: Path,
    secrets: list[str],
) -> Scan:
    (source / ".semgrepignore").write_text(IGNORED)
    results, packages = [], {}
    for tool in tools:
        out = work / f"scan-{tool.name}"
        out.mkdir()
        result, parsed = run_one(sandbox, tool, source, out)
        result["version"] = version_of(tools_dir, tool.name)
        result["findings"] = [
            clean(found, secrets)
            for found in parsed.findings
            if not parse.VENDORED.search(found["path"])
        ][:FINDING_LIMIT]
        result["unread"] = parsed.unread[:200]
        results.append(result)
        for package in parsed.packages:
            key = (package["ecosystem"], package["name"], package["version"], package["manifest"])
            packages.setdefault(key, package)
        logger.info("%s: %s, %d findings", tool.name, result["status"], len(result["findings"]))
    return Scan(results, list(packages.values())[:PACKAGE_LIMIT])


def clean(found: dict, secrets: list[str]) -> dict:
    """A scanner may quote the code in its message, secrets and all."""
    for key in ("title", "message", "fix"):
        if key in found:
            found[key] = redact(str(found[key]), secrets)[:600]
    return found


def substitute(argument: str, paths: Mapping[str, str]) -> str:
    """Fill in `{name}` for each mount. Other braces are left as they are."""
    for name, path in paths.items():
        argument = argument.replace(f"{{{name}}}", path)
    return argument


def run_one(sandbox: Sandbox, tool: Tool, source: Path, out: Path) -> tuple[dict, parse.Parsed]:
    inside: dict[str, str] = {}

    def command(paths: Mapping[str, str]) -> list[str]:
        inside.update(paths)
        return [substitute(argument, paths) for argument in tool.arguments]

    result = {"tool": tool.name, "status": "succeeded", "exit_code": None, "reason": None}
    try:
        done = sandbox.run(
            command,
            read={"program": tool.program, "source": source, **tool.read},
            out=out,
            limits=LIMITS,
            env=tool.env,
        )
    except OSError as error:
        return {**result, "status": "failed", "reason": str(error)[:300]}, parse.Parsed()
    result["exit_code"] = done.exit_code
    return judge(tool, done, out / "report.json", inside["source"], result)


def judge(
    tool: Tool, done: Completed, report: Path, root: str, result: dict
) -> tuple[dict, parse.Parsed]:
    """A scan counts only with an expected exit code and a report that parses."""

    def failed(status: str, reason: str, parsed: parse.Parsed | None = None):
        return {**result, "status": status, "reason": reason[:300]}, parsed or parse.Parsed()

    if done.stopped:
        return failed("timed_out", f"It used too much {done.stopped} and was stopped.")
    if done.exit_code not in tool.finished:
        return failed("failed", f"It ended with code {done.exit_code}.")

    unread = []
    if tool.name == "osv-scanner":
        unread = [
            parse.relative(match["path"], root)
            for match in parse.OSV_UNREADABLE.finditer(done.stderr + done.stdout)
        ]
    if tool.name == "osv-scanner" and done.exit_code == 128 and not report.exists():
        parsed = parse.Parsed()
    else:
        try:
            if report.is_symlink() or report.stat().st_size > REPORT_LIMIT:
                return failed("unreadable", "Its report is missing or too large.")
            parsed = tool.parse(json.loads(report.read_bytes()), root)
        except (OSError, ValueError, KeyError, TypeError, AttributeError, parse.Unreadable):
            return failed("unreadable", "Its report could not be read.")
    if unread:
        return failed("failed", f"It could not read: {', '.join(unread[:10])}", parsed)
    return result, parsed
