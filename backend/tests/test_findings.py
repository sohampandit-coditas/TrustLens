"""The rules that turn scanner output into findings. No database, no server."""

from datetime import UTC, datetime

import pytest

from app.domain import dependencies, findings
from app.domain.findings import FindingStatus
from app.reports import markdown


def tool(name: str, *found: dict) -> dict:
    return {"tool": name, "findings": list(found)}


def hit(rule: str, line: int = 3, path: str = "app.py", **more: object) -> dict:
    return {"rule": rule, "path": path, "line": line, "end_line": line, **more}


@pytest.mark.parametrize(
    ("result", "status"),
    [
        (tool("opengrep", hit("x", kind="sql-injection")), FindingStatus.VALIDATED),
        (tool("opengrep", hit("x", kind="nosql-where", possible=True)),
         FindingStatus.NEEDS_INVESTIGATION),
        (tool("bandit", hit("B608")), FindingStatus.NEEDS_INVESTIGATION),
        (tool("bandit", hit("B201")), FindingStatus.VALIDATED),
        (tool("ruff", hit("S307")), FindingStatus.NEEDS_INVESTIGATION),
    ],
    ids=["traced", "possible", "pattern", "certain-setting", "ruff-pattern"],
)  # fmt: skip
def test_only_a_trace_or_a_certain_setting_is_a_problem(result: dict, status: str) -> None:
    [draft] = findings.from_tools([result], [])

    assert draft.status == status


@pytest.mark.parametrize("rule", ["B101", "B404", "B603", "B607", "S101", "E501"])
def test_style_notes_are_not_reported(rule: str) -> None:
    assert not findings.from_tools([tool("bandit", hit(rule))], [])


@pytest.mark.parametrize(
    ("rule", "path", "status"),
    [
        ("aws-access-token", "settings.py", FindingStatus.VALIDATED),
        ("generic-api-key", "settings.py", FindingStatus.NEEDS_INVESTIGATION),
        ("aws-access-token", "tests/test_x.py", FindingStatus.NEEDS_INVESTIGATION),
    ],
)
def test_only_a_provider_shaped_key_outside_tests_is_a_problem(
    rule: str, path: str, status: str
) -> None:
    secret = {"rule": rule, "path": path, "start_line": 2, "end_line": 2}

    [draft] = findings.from_tools([], [secret])

    assert draft.status == status


def test_two_scanners_on_one_line_make_one_finding_with_the_stronger_claim() -> None:
    drafts = findings.from_tools(
        [tool("bandit", hit("B608")), tool("opengrep", hit("t", kind="sql-injection"))], []
    )

    [merged] = findings.merge(drafts)

    assert merged.status == FindingStatus.VALIDATED
    assert {name for name, _ in merged.found_by} == {"Bandit", "Opengrep"}


def test_a_query_in_a_loop_replaces_the_plainer_await_in_a_loop() -> None:
    drafts = findings.from_tools(
        [tool("opengrep", hit("a", kind="await-in-loop"), hit("b", kind="query-in-loop"))], []
    )

    assert [d.kind for d in findings.merge(drafts)] == ["query-in-loop"]


@pytest.mark.parametrize(
    ("vector", "score"),
    [
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H", 9.8),
        ("CVSS:3.1/AV:N/AC:L/PR:N/UI:R/S:C/C:L/I:L/A:N", 6.1),
        ("CVSS:3.1/AV:L/AC:H/PR:L/UI:N/S:U/C:L/I:N/A:N", 2.5),
    ],
)
def test_cvss_scores_match_the_published_calculator(vector: str, score: float) -> None:
    assert dependencies.cvss3(vector) == score


@pytest.mark.parametrize(
    ("manifest", "imported", "listed"),
    [
        ('{"dependencies": {"lodash": "1"}}', ["express"], ["lodash"]),
        ('{"dependencies": {"lodash": "1"}}', ["lodash"], []),
        ('{"dependencies": {"@types/x": "1", "nodemon": "1"}}', [], []),
        ('{"devDependencies": {"mocha-x": "1"}}', [], []),
    ],
    ids=["never-imported", "imported", "loaded-by-name", "development-only"],
)
def test_the_unused_package_rule(manifest: str, imported: list[str], listed: list[str]) -> None:
    found = dependencies.unused({"package.json": manifest}, imported)

    assert [d.details["key"] for d in found] == listed
    assert all(d.status == FindingStatus.NEEDS_INVESTIGATION for d in found)


def test_python_names_that_differ_from_their_import_are_understood() -> None:
    assert not dependencies.unused({"requirements.txt": "PyYAML==6\nPillow==1\n"}, ["yaml", "PIL"])


def test_a_line_is_given_only_when_the_package_is_really_there() -> None:
    packages = [
        {"ecosystem": "npm", "name": "a", "version": "1.0.0", "manifest": "package-lock.json"},
        {"ecosystem": "npm", "name": "b", "version": "2.0.0", "manifest": "package-lock.json"},
    ]
    text = '{\n "packages": {\n    "node_modules/a": {\n      "version": "1.0.0",\n    }\n}}'

    lines = dependencies.declared_lines("package-lock.json", text, packages)

    assert lines == {("package-lock.json", "npm", "a", "1.0.0"): 3}


def test_a_fence_is_longer_than_any_backticks_in_the_code() -> None:
    excerpt = markdown.Excerpt("a.md", 1, 1, ("```", "# not a heading"))
    entry = markdown.Entry(
        "security", "validated", "k", "t", "w", "y", "f", "low", None, "x", (excerpt,)
    )
    summary = markdown.Summary("o/r", "c" * 40, "MIT", datetime.now(UTC), [], [])

    text = markdown.render(summary, [entry])

    assert "````\n1  ```\n2  # not a heading\n````" in text
