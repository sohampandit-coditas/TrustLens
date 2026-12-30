"""One press to one report: the worker, the checks API and the live stream. OSV is faked."""

# pytest fixtures borrowed from test_intake are named again as arguments.
# ruff: noqa: F401, F811

import json
from collections.abc import Callable

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from starlette.websockets import WebSocketDisconnect

from app.db.models import CodeFile, Finding, Investigation, Report
from app.services import pipeline
from app.services.checking import Checker
from app.services.storage import Storage

from .conftest import invite_token, sign_in
from .test_intake import (
    GitHub,
    Scanner,
    github,
    scanner,
    scanner_settings,
    storage,
    zipped,
)

MARKER = "UNCITED_LINE_THAT_MUST_NOT_SURVIVE"
APP = "\n".join(
    [
        "import os",
        "from flask import request",
        "",
        "",
        "def run():",
        "    os.system('ping ' + request.args['host'])",
        "",
        "",
        *[""] * 20,
        f"# {MARKER}",
    ]
)
REQUIREMENTS = "PyYAML==5.1\nleft-alone==1.0\n"
ADVISORY = {
    "id": "GHSA-aaaa-bbbb-cccc",
    "summary": "Loading a document can run code",
    "database_specific": {"severity": "CRITICAL"},
    "affected": [
        {
            "package": {"ecosystem": "PyPI", "name": "pyyaml"},
            "ranges": [{"type": "ECOSYSTEM", "events": [{"introduced": "0"}, {"fixed": "5.4"}]}],
        }
    ],
}


class Osv:
    def __init__(self) -> None:
        self.down = False
        self.sent: list[dict] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("unreachable", request=request)
        if request.url.path == "/v1/querybatch":
            queries = json.loads(request.content)["queries"]
            self.sent += queries
            return httpx.Response(
                200,
                json={
                    "results": [
                        {"vulns": [{"id": ADVISORY["id"]}]}
                        if q["package"]["name"] == "PyYAML"
                        else {}
                        for q in queries
                    ]
                },
            )
        return httpx.Response(200, json=ADVISORY)


def result(**change) -> dict:
    """What a scanner sends for the two files above."""
    tools = [
        {"tool": name, "status": "succeeded", "findings": []}
        for name in ("opengrep", "bandit", "ruff", "trivy", "osv-scanner", "syft")
    ]
    tools[0]["findings"] = [
        {"rule": "tl.py.command-injection", "path": "app.py", "line": 6, "end_line": 6,
         "kind": "command-injection"}
    ]  # fmt: skip
    files = [
        {"path": path, "language": language, "sha256": "0" * 64, "size": len(body),
         "line_count": body.count("\n") + 1, "stored": True}
        for path, language, body in (("app.py", "python", APP),
                                     ("requirements.txt", None, REQUIREMENTS))
    ]  # fmt: skip
    return {
        "outcome": "succeeded",
        "sandbox": "bubblewrap",
        "inventory": {
            "files": files,
            "manifests": ["requirements.txt"],
            "frameworks": [],
            "languages": {"python": 1},
            "symbols": {},
            "lfs_files": [],
            "imports": ["os", "flask"],
        },
        "tools": tools,
        "packages": [
            {"ecosystem": "PyPI", "name": name, "version": version, "manifest": "requirements.txt"}
            for name, version in (("PyYAML", "5.1"), ("left-alone", "1.0"))
        ],
    } | change


def send(scanner: Scanner, job: dict, body: dict) -> None:
    headers = scanner.auth | {"X-Job-Token": job["token"]}
    url = f"/api/runner/v1/jobs/{job['id']}"
    assert scanner.client.post(
        f"{url}/stage", json={"stage": "scanning"}, headers=headers
    ).is_success
    files = {
        "report": ("report.json", json.dumps(body), "application/json"),
        "snapshot": (
            "snapshot.zip",
            zipped({"app.py": APP, "requirements.txt": REQUIREMENTS}),
            "application/zip",
        ),
    }
    response = scanner.client.post(f"{url}/result", files=files, headers=headers)
    assert response.status_code == 200, response.text


def start(client: TestClient, repository: str = "octo/app") -> str:
    response = client.post("/api/v1/checks", json={"repository": repository})
    assert response.status_code == 202, response.text
    return response.json()["id"]


def work(
    db: Session, storage: Storage, osv: Osv, steps: int = 5, checker: Checker | None = None
) -> None:
    transport = httpx.MockTransport(osv)
    with httpx.Client(transport=transport, base_url="https://api.osv.dev") as client:
        for _ in range(steps):
            db.rollback()
            if not pipeline.run_once(db, storage, client, checker):
                return


def checked(member: TestClient, scanner: Scanner, body: dict | None = None) -> str:
    check = start(member)
    send(scanner, scanner.claim().json(), body or result())
    return check


def read(client: TestClient, check: str) -> dict:
    return client.get(f"/api/v1/checks/{check}").json()


def report(client: TestClient, check: str) -> str:
    return client.get(f"/api/v1/investigations/{check}/report").text


def test_one_press_ends_in_a_report(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = start(member)
    assert (read(member, check)["status"], read(member, check)["stages"]) == ("queued", [])
    send(scanner, scanner.claim().json(), result())
    assert read(member, check)["stages"] == ["code"]
    osv = Osv()

    work(db, storage, osv)

    found = read(member, check)
    # No AI service is set up here, and the report says so.
    assert (found["status"], found["stages"]) == ("complete_with_gaps", ["code", "scan", "report"])
    assert found["gaps"] == ["AI double-checking: no AI service is set up on this installation."]
    assert found["double_checked"] is False
    assert found["counts"] == {"problems": 2, "faster": 0, "worth_a_look": 2, "false_alarms": 0}
    text_ = report(member, check)
    assert "`app.py`, line 6" in text_
    assert "PyYAML 5.1 has a known vulnerability" in text_
    assert "Update PyYAML to 5.4 or later." in text_
    assert "`requirements.txt`, line 1" in text_
    assert "left-alone is listed but never imported" in text_
    # Only names, ecosystems and versions leave the machine.
    assert all(set(q) == {"package", "version"} for q in osv.sent)


def test_nothing_of_the_code_is_left_after_a_report(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = checked(member, scanner)

    work(db, storage, Osv())

    assert not storage.stored()
    assert not db.scalars(select(CodeFile)).all()
    assert db.scalars(select(Investigation)).one().raw is None
    for table in ("evidence", "reports", "findings", "investigations", "codebases"):
        rows = db.scalar(text(f"SELECT string_agg(t::text, ' ') FROM {table} t"))  # noqa: S608
        assert MARKER not in (rows or ""), table
    assert MARKER not in report(member, check)


def test_without_osv_the_result_is_ready_with_gaps(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = checked(member, scanner)
    osv = Osv()
    osv.down = True

    work(db, storage, osv)

    found = read(member, check)
    assert found["status"] == "complete_with_gaps"
    assert "api.osv.dev could not be reached" in found["gaps"][0]
    assert "api.osv.dev could not be reached" in report(member, check)


@pytest.mark.parametrize("status", ["failed", "timed_out", "unreadable"])
def test_a_scanner_that_did_not_finish_is_never_read_as_clean(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage,
    status: str,
) -> None:  # fmt: skip
    body = result()
    body["tools"][0] |= {"status": status, "findings": []}
    check = checked(member, scanner, body)

    work(db, storage, Osv())

    assert read(member, check)["status"] == "complete_with_gaps"
    assert "Tracing user input through the code" in report(member, check)


def test_when_the_report_cannot_be_written_nothing_is_deleted(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage,
    monkeypatch: pytest.MonkeyPatch,
) -> None:  # fmt: skip
    check = checked(member, scanner)
    monkeypatch.setattr(pipeline.markdown, "render", lambda *_: 1 / 0)

    work(db, storage, Osv())

    assert read(member, check)["status"] == "failed"
    assert len(storage.stored()) == 1
    assert db.scalars(select(CodeFile)).all()
    assert not db.scalars(select(Report)).all()


def test_stopping_keeps_nothing(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = checked(member, scanner)
    work(db, storage, Osv(), steps=1)
    assert db.scalars(select(Finding)).all()

    assert member.post(f"/api/v1/investigations/{check}/cancel").status_code == 200
    work(db, storage, Osv())

    assert read(member, check)["status"] == "cancelled"
    assert not storage.stored()
    assert not db.scalars(select(Finding)).all()


def test_pressing_twice_opens_the_running_check(member: TestClient, github: GitHub) -> None:
    first = start(member)

    assert start(member, "Octo/App") == first
    assert len(member.get("/api/v1/projects").json()["items"]) == 1
    assert [c["id"] for c in member.get("/api/v1/checks").json()["items"]] == [first]


def test_a_refused_repository_leaves_nothing_behind(member: TestClient, github: GitHub) -> None:
    github.repository |= {"private": True}

    response = member.post("/api/v1/checks", json={"repository": "octo/app"})

    assert response.status_code == 422
    assert not member.get("/api/v1/projects").json()["items"]


def test_nobody_else_can_open_a_check_or_its_report(
    member: TestClient,
    owner: TestClient,
    new_client: Callable[[], TestClient],
    github: GitHub,
    scanner: Scanner,
    db: Session,
    storage: Storage,
) -> None:
    check = checked(member, scanner)
    work(db, storage, Osv())
    other = sign_in(new_client(), "other@coditas.com", invite_token(owner, "other@coditas.com"))

    for stranger in (other, owner):
        assert stranger.get(f"/api/v1/checks/{check}").status_code == 404
        assert stranger.get(f"/api/v1/investigations/{check}/report").status_code == 404
        assert stranger.get("/api/v1/checks").json()["items"] == []
        with pytest.raises(WebSocketDisconnect), stream(stranger, check):
            pass


def stream(client: TestClient, check: str, after: int = 0, origin: str | None = None):
    url = f"wss://localhost/api/v1/investigations/{check}/stream?after={after}"
    return client.websocket_connect(url, headers={"Origin": origin} if origin else {})


def test_the_stream_sends_what_was_missed_and_nothing_twice(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = checked(member, scanner)
    work(db, storage, Osv())
    last = read(member, check)["last_seq"]

    with stream(member, check) as socket:
        events = [socket.receive_json() for _ in range(last)]
    with stream(member, check, after=last - 1) as socket:
        resumed = socket.receive_json()

    assert [e["seq"] for e in events] == list(range(1, last + 1))
    stages = [e["data"]["stage"] for e in events if e["type"] == "stage.finished"]
    assert stages == ["code", "scan", "report"]
    assert resumed == events[-1]


def test_the_stream_is_closed_to_other_sites(member: TestClient, github: GitHub) -> None:
    check = start(member)

    with pytest.raises(WebSocketDisconnect), stream(member, check, origin="https://evil.example"):
        pass


def test_the_report_downloads_under_the_repository_name(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    check = checked(member, scanner)
    assert member.get(f"/api/v1/investigations/{check}/report").status_code == 404
    work(db, storage, Osv())

    response = member.get(f"/api/v1/investigations/{check}/report?download=true")

    assert response.headers["content-type"].startswith("text/markdown")
    assert response.headers["content-disposition"] == 'attachment; filename="app-report.md"'


def test_text_from_the_code_cannot_become_markup(
    member: TestClient, github: GitHub, scanner: Scanner, db: Session, storage: Storage
) -> None:
    body = result()
    body["tools"][3]["findings"] = [
        {"rule": "DS-1", "path": "app.py", "line": 1, "end_line": 1, "severity": "HIGH",
         "title": "<img src=https://evil.example/x.png>", "message": "![a](https://evil.example)"}
    ]  # fmt: skip
    check = checked(member, scanner, body)

    work(db, storage, Osv())

    text_ = report(member, check)
    assert "\\<img" in text_ and "<img" not in text_.replace("\\<img", "")
    assert "!\\[a\\]" in text_
