"""Each scanner's report, what counts as a scan that ran, and the real tools on planted code."""

import json
import sysconfig
from pathlib import Path

import pytest

from runner.inventory.imports import imports
from runner.job import PYTHON, PYTHON_EXE
from runner.sandbox.base import Completed, SandboxUnavailable
from runner.sandbox.bubblewrap import Bubblewrap
from runner.sandbox.select import choose
from runner.scanners import parse, run

TOOLS = Path.home() / ".local/share/trustlens/tools"
NAMES = ["opengrep", "bandit", "ruff", "trivy", "osv-scanner", "syft"]


def done(exit_code: int = 0, stopped: str | None = None, stderr: str = "") -> Completed:
    return Completed(exit_code=exit_code, stdout="", stderr=stderr, stopped=stopped)


def tool(name: str) -> run.Tool:
    boxed = run.toolbox(TOOLS, PYTHON, PYTHON_EXE)
    return next(found for found in boxed if found.name == name)


def judged(name: str, completed: Completed, report: Path) -> tuple[dict, parse.Parsed]:
    result = {"tool": name, "status": "succeeded", "exit_code": completed.exit_code, "reason": None}
    return run.judge(tool(name), completed, report, "/box/source", result)


@pytest.mark.parametrize(
    ("completed", "content", "status"),
    [
        (done(stopped="time"), '{"results": []}', "timed_out"),
        (done(exit_code=2), '{"results": []}', "failed"),
        (done(), "not json", "unreadable"),
        (done(), '{"surprise": 1}', "unreadable"),
        (done(), None, "unreadable"),
    ],
    ids=["too-slow", "crashed", "garbage", "wrong-shape", "no-report"],
)
def test_a_scan_that_did_not_finish_is_not_a_clean_one(
    tmp_path: Path, completed: Completed, content: str | None, status: str
) -> None:
    report = tmp_path / "report.json"
    if content is not None:
        report.write_text(content)

    result, parsed = judged("opengrep", completed, report)

    assert result["status"] == status
    assert result["reason"] and not parsed.findings


def test_a_lockfile_that_cannot_be_read_is_named(tmp_path: Path) -> None:
    complaint = (
        "Error running javascript/packagelockjson extractor: "
        "box/source/package-lock.json: could not extract: bad"
    )

    result, _ = judged("osv-scanner", done(128, stderr=complaint), tmp_path / "none.json")

    assert (result["status"], "package-lock.json" in result["reason"]) == ("failed", True)


def test_a_project_without_packages_is_not_a_failure(tmp_path: Path) -> None:
    result, parsed = judged("osv-scanner", done(128), tmp_path / "none.json")

    assert (result["status"], parsed.packages) == ("succeeded", [])


@pytest.mark.parametrize(
    ("grammar", "source", "expected"),
    [
        ("python", "import a.b\nfrom c.d import e\nfrom . import f\n", {"a", "c"}),
        ("javascript", "import x from 'y/z'\nconst s = require('@o/p/q')\nrequire('./r')\n",
         {"y", "@o/p"}),
    ],
)  # fmt: skip
def test_the_packages_a_file_asks_for(grammar: str, source: str, expected: set[str]) -> None:
    assert imports(grammar, source.encode()) == expected


PLANTED = {
    "app.py": (
        "import os\n"
        "import requests\n"
        "from flask import request\n\n\n"
        "def run():\n"
        "    os.system('ping ' + request.args['host'])\n\n\n"
        "def safe():\n"
        "    os.system('ping localhost')  # nosec\n\n\n"
        "async def fetch(url):\n"
        "    return requests.get(url, timeout=1)\n\n\n"
        "def build(items):\n"
        "    out = []\n"
        "    for item in items:\n"
        "        out.append(item * 2)\n"
        "    return out\n\n\n"
        "def fine(items):\n"
        "    return [item * 2 for item in items]\n"
    ),
    "Dockerfile": "FROM python:latest\nRUN pip install flask\n",
    "requirements.txt": "flask==0.12\n",
}


@pytest.fixture(scope="module")
def scanned(tmp_path_factory: pytest.TempPathFactory) -> run.Scan:
    missing = [name for name in NAMES if not (TOOLS / "bin" / name).exists()]
    if missing:
        pytest.skip(f"not installed: {', '.join(missing)}")
    try:
        sandbox = choose((Bubblewrap,))
    except SandboxUnavailable as error:
        pytest.skip(str(error))
    work = tmp_path_factory.mktemp("work")
    source = work / "source"
    source.mkdir()
    for name, text in PLANTED.items():
        (source / name).write_text(text)
    boxed = run.toolbox(TOOLS, PYTHON, PYTHON_EXE)
    assert sysconfig.get_path("purelib")
    return run.scan(sandbox, boxed, source, work, TOOLS, [])


def rules(scanned: run.Scan, name: str) -> set[tuple[str, int]]:
    result = next(found for found in scanned.tools if found["tool"] == name)
    return {(found["rule"], found["line"]) for found in result["findings"]}


def test_every_scanner_runs_in_the_sandbox(scanned: run.Scan) -> None:
    assert {r["tool"]: r["status"] for r in scanned.tools} == {name: "succeeded" for name in NAMES}
    assert all(result["version"] for result in scanned.tools)
    json.dumps(scanned.tools)


def test_the_planted_problems_are_found_and_the_safe_code_left_alone(scanned: run.Scan) -> None:
    traced = rules(scanned, "opengrep")
    assert ("tl.py.command-injection", 7) in traced
    assert not {line for _, line in traced} & {11, 26}


def test_ruff_speed_rules_catch_one_case_and_leave_the_other(scanned: run.Scan) -> None:
    found = rules(scanned, "ruff")

    assert ("ASYNC210", 15) in found
    assert ("PERF401", 21) in found
    assert not {line for rule, line in found if rule.startswith(("PERF", "ASYNC"))} - {15, 21}


def test_a_comment_in_the_code_cannot_silence_a_scanner(scanned: run.Scan) -> None:
    assert ("B605", 11) in rules(scanned, "bandit") or ("B607", 11) in rules(scanned, "bandit")


def test_packages_are_listed(scanned: run.Scan) -> None:
    assert ("PyPI", "flask", "0.12") in {
        (p["ecosystem"], p["name"].lower(), p["version"]) for p in scanned.packages
    }


def test_the_container_file_is_checked(scanned: run.Scan) -> None:
    assert any(rule == "DS-0002" for rule, _ in rules(scanned, "trivy"))
