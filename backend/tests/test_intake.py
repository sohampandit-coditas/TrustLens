"""Taking code in, the job queue and the scanner's API. GitHub is faked."""

import io
import json
import os
import time
import uuid
import zipfile
from collections.abc import Callable, Iterator
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import Codebase, CodeFile, Investigation, ScanJob
from app.main import app
from app.services import jobs
from app.services.github import github_client
from app.services.storage import Storage

from .conftest import invite_token, sign_in

TOKEN = "scanner-token-that-is-long-enough-to-pass"
COMMIT = "c5cb68a7084e4ae7dcc60e6a98768720a81841e8"
NEW_PROJECT = {"name": "Payments"}


class GitHub:
    """Answers like api.github.com, from a small table."""

    def __init__(self) -> None:
        self.repository: dict[str, object] = {
            "private": False,
            "license": {"spdx_id": "MIT"},
            "full_name": "octo/app",
            "default_branch": "main",
        }
        self.override: httpx.Response | None = None
        self.asked: list[httpx.URL] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.asked.append(request.url)
        assert request.url.host == "api.github.com"
        assert "authorization" not in request.headers
        if self.override:
            return self.override
        if "/commits/" in request.url.path:
            return httpx.Response(200, text=COMMIT)
        return httpx.Response(200, json=self.repository)


@pytest.fixture
def github() -> Iterator[GitHub]:
    fake = GitHub()

    def client() -> Iterator[httpx.Client]:
        with httpx.Client(transport=httpx.MockTransport(fake)) as made:
            yield made

    app.dependency_overrides[github_client] = client
    yield fake
    app.dependency_overrides.pop(github_client, None)


@pytest.fixture(autouse=True)
def scanner_settings(settings: Settings, tmp_path: Path) -> Settings:
    settings.runner_token = SecretStr(TOKEN)
    settings.data_dir = tmp_path / "data"
    return settings


@pytest.fixture
def storage(settings: Settings) -> Storage:
    return Storage(settings.data_dir)


@pytest.fixture
def project(member: TestClient) -> str:
    return member.post("/api/v1/projects", json=NEW_PROJECT).json()["id"]


def add(client: TestClient, project: str, repository: str = "octo/app", **kwargs):
    url = f"/api/v1/projects/{project}/codebases"
    return client.post(url, json={"repository": repository}, **kwargs)


def upload(client: TestClient, project: str, data: bytes):
    url = f"/api/v1/projects/{project}/codebases"
    return client.post(url, files={"archive": ("code.zip", data, "application/zip")})


def investigate(client: TestClient, codebase: str, mode: str = "scanners_only"):
    return client.post(f"/api/v1/codebases/{codebase}/investigations", json={"mode": mode})


def zipped(files: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as bundle:
        for name, text in files.items():
            bundle.writestr(name, text)
    return buffer.getvalue()


def queued(member: TestClient, project: str) -> tuple[str, str]:
    """A repository added and waiting for the scanner."""
    codebase = add(member, project).json()["id"]
    return codebase, investigate(member, codebase).json()["id"]


class Scanner:
    def __init__(self, client: TestClient) -> None:
        self.client = client
        self.auth = {"Authorization": f"Bearer {TOKEN}"}

    def claim(self, sandbox: str | None = "bubblewrap"):
        return self.client.post(
            "/api/runner/v1/jobs/claim?wait=0",
            json={"sandbox": sandbox, "reason": None if sandbox else "no sandbox here"},
            headers=self.auth,
        )

    def report(self, job: dict, outcome: str = "succeeded", reason: str | None = None, **change):
        body = {"outcome": outcome, "reason": reason, "sandbox": "bubblewrap"}
        files = {}
        if outcome == "succeeded":
            entry = {
                "path": "app.py",
                "language": "python",
                "sha256": "0" * 64,
                "size": 6,
                "line_count": 1,
                "stored": True,
            } | change
            body["inventory"] = {
                "files": [entry],
                "manifests": [],
                "frameworks": ["Flask"],
                "languages": {"python": 1},
                "symbols": {
                    "app.py": [{"name": "f", "kind": "function", "start_line": 1, "end_line": 1}]
                },
                "lfs_files": [],
            }
            body["secrets"] = [
                {
                    "rule": "aws",
                    "description": "AWS key",
                    "path": "app.py",
                    "start_line": 1,
                    "end_line": 1,
                }
            ]
            files["snapshot"] = ("snapshot.zip", zipped({"app.py": "x = 1\n"}), "application/zip")
        files["report"] = ("report.json", json.dumps(body), "application/json")
        return self.client.post(
            f"/api/runner/v1/jobs/{job['id']}/result",
            files=files,
            headers=self.auth | {"X-Job-Token": job["token"]},
        )


@pytest.fixture
def scanner(new_client: Callable[[], TestClient]) -> Scanner:
    return Scanner(new_client())


def listed(client: TestClient, project: str) -> dict:
    return client.get(f"/api/v1/projects/{project}/codebases").json()["items"][0]


# The public-code gate


def test_a_public_repository_is_pinned_to_its_commit(
    member: TestClient, project: str, github: GitHub
) -> None:
    response = add(member, project)

    assert response.status_code == 202, response.text
    body = response.json()
    assert (body["status"], body["commit"], body["licence"]) == ("queued", COMMIT, "MIT")


@pytest.mark.parametrize(
    ("licence", "recorded"),
    [
        (None, "not stated"),
        ({"spdx_id": None}, "not stated"),
        ({"spdx_id": "NOASSERTION"}, "not stated"),
        ({"spdx_id": "BUSL-1.1"}, "BUSL-1.1"),
    ],
)
def test_a_public_repository_needs_no_open_licence(
    member: TestClient, project: str, github: GitHub, licence: dict | None, recorded: str
) -> None:
    github.repository["license"] = licence

    response = add(member, project)

    assert response.status_code == 202, response.text
    assert response.json()["licence"] == recorded


@pytest.mark.parametrize("private", [True, None])
def test_a_repository_not_shown_as_public_is_refused(
    member: TestClient, project: str, github: GitHub, private: bool | None
) -> None:
    github.repository["private"] = private

    response = add(member, project)

    assert response.status_code == 422
    assert "not public" in response.json()["detail"]
    assert not member.get(f"/api/v1/projects/{project}/codebases").json()["items"]


@pytest.mark.parametrize(
    ("answer", "status", "message"),
    [
        (httpx.Response(404), 422, "no public repository"),
        (httpx.Response(301, headers={"location": "https://evil.example/x"}), 422, "another site"),
        (httpx.Response(301, headers={"location": "http://api.github.com/x"}), 422, "another site"),
        (httpx.Response(500), 502, "Try again"),
    ],
)
def test_what_github_says_no_to(
    member: TestClient,
    project: str,
    github: GitHub,
    answer: httpx.Response,
    status: int,
    message: str,
) -> None:
    github.override = answer

    response = add(member, project)

    assert response.status_code == status
    assert message in response.json()["detail"]
    assert all(url.host == "api.github.com" for url in github.asked)


@pytest.mark.parametrize(
    "name",
    [
        "https://github.com/octo/app",
        "octo",
        "octo/app/tree/main",
        "octo/..",
        "../etc",
        "octo/app?x=1",
        "octo/app#y",
        "oc to/app",
        "@octo/app",
    ],
)
def test_malformed_names_never_reach_github(
    member: TestClient, project: str, github: GitHub, name: str
) -> None:
    assert add(member, project, name).status_code == 422
    assert not github.asked


@pytest.mark.parametrize("ref", ["../x", "a..b", "a//b", "-x", "a b", "a?b", "main/"])
def test_malformed_references_are_refused(
    member: TestClient, project: str, github: GitHub, ref: str
) -> None:
    url = f"/api/v1/projects/{project}/codebases"

    response = member.post(url, json={"repository": "octo/app", "ref": ref})

    assert response.status_code == 422
    assert not github.asked


def test_when_github_is_used_up_the_codebase_waits_and_is_checked_later(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session
) -> None:
    reset = int(time.time()) + 600
    github.override = httpx.Response(
        403, headers={"x-ratelimit-remaining": "0", "x-ratelimit-reset": str(reset)}
    )
    body = add(member, project).json()
    assert (body["status"], body["commit"]) == ("waiting", None)
    assert datetime.fromisoformat(body["retry_at"]).timestamp() == reset
    investigate(member, body["id"])
    assert scanner.claim().status_code == 204

    github.override = None
    db.execute(update(Codebase).values(retry_at=datetime.now(UTC)))
    db.commit()

    assert scanner.claim().json()["commit"] == COMMIT


# The two profiles


def test_the_public_installation_takes_no_files(
    member: TestClient, project: str, github: GitHub
) -> None:
    response = upload(member, project, zipped({"a.py": "1"}))

    assert response.status_code == 415
    assert "not a file" in response.json()["detail"]


def test_the_private_installation_takes_only_a_zip(
    member: TestClient, project: str, github: GitHub, settings: Settings, storage: Storage
) -> None:
    settings.profile = "private"

    assert add(member, project).status_code == 415
    assert upload(member, project, b"not a zip at all").status_code == 422
    response = upload(member, project, zipped({"a.py": "1"}))

    assert response.status_code == 202, response.text
    assert storage.upload(uuid.UUID(response.json()["id"])).is_file()
    assert member.get("/api/v1/me").json()["features"]["intake"] == "zip"
    assert not github.asked


def test_a_zip_is_never_sent_to_hosted_models(
    member: TestClient, project: str, settings: Settings, db: Session
) -> None:
    settings.profile = "private"
    codebase = upload(member, project, zipped({"a.py": "1"})).json()["id"]

    assert investigate(member, codebase, "hosted").status_code == 422
    # The database refuses it too, whatever the code does.
    db.add(
        Investigation(
            codebase_id=uuid.UUID(codebase),
            codebase_origin="zip",
            mode="hosted",
            status="queued",
            gaps=[],
        )
    )
    with pytest.raises(IntegrityError, match="ck_investigations_hosted"):
        db.commit()


# Limits


def test_a_person_can_add_ten_codebases_a_day(
    member: TestClient, project: str, github: GitHub
) -> None:
    for _ in range(10):
        assert add(member, project).status_code == 202

    assert add(member, project).status_code == 429


def test_nothing_is_added_when_the_disk_is_nearly_full(
    member: TestClient, project: str, github: GitHub, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Storage, "has_room", lambda self: False)

    assert add(member, project).status_code == 507


def test_the_same_request_twice_adds_once(member: TestClient, project: str, github: GitHub) -> None:
    headers = {"Idempotency-Key": "abc"}

    first = add(member, project, headers=headers).json()
    second = add(member, project, headers=headers).json()

    assert first["id"] == second["id"]
    assert len(member.get(f"/api/v1/projects/{project}/codebases").json()["items"]) == 1


def test_one_investigation_per_project_at_a_time(
    member: TestClient, project: str, github: GitHub
) -> None:
    codebase, _ = queued(member, project)

    assert investigate(member, codebase).status_code == 409


# Ownership


def test_nobody_else_can_touch_code_or_investigations(
    member: TestClient,
    owner: TestClient,
    new_client: Callable[[], TestClient],
    project: str,
    github: GitHub,
) -> None:
    codebase, investigation = queued(member, project)
    other = sign_in(new_client(), "other@coditas.com", invite_token(owner, "other@coditas.com"))

    for stranger in (other, owner):
        assert stranger.get(f"/api/v1/projects/{project}/codebases").status_code == 404
        assert add(stranger, project).status_code == 404
        assert investigate(stranger, codebase).status_code == 404
        assert stranger.get(f"/api/v1/investigations/{investigation}").status_code == 404
        cancel = stranger.post(f"/api/v1/investigations/{investigation}/cancel")
        assert cancel.status_code == 404
    assert member.get(f"/api/v1/investigations/{investigation}").json()["status"] == "queued"


# The scanner's API and the queue


def test_only_the_scanner_token_opens_the_scanner_api(
    member: TestClient, scanner: Scanner, github: GitHub, project: str
) -> None:
    url = "/api/runner/v1/jobs/claim?wait=0"
    for headers in ({}, {"Authorization": "Bearer wrong"}, {"Authorization": TOKEN}):
        assert scanner.client.post(url, json={}, headers=headers).status_code == 401
    # A signed-in person has no way in either.
    assert member.post(url, json={}).status_code == 401
    queued(member, project)
    job = scanner.claim().json()

    stolen = job | {"token": "0" * 64}

    assert scanner.report(stolen).status_code == 403


def test_a_scanner_without_a_sandbox_is_given_nothing_and_it_shows(
    member: TestClient, project: str, github: GitHub, scanner: Scanner
) -> None:
    queued(member, project)

    assert scanner.claim(sandbox=None).status_code == 204
    state = member.get("/api/v1/scanner").json()
    assert state == {"online": True, "refusal": "no sandbox here"}


def test_a_result_is_stored_and_the_gaps_are_named(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session,
    storage: Storage,
) -> None:  # fmt: skip
    codebase, _ = queued(member, project)
    job = scanner.claim().json()
    assert (job["owner"], job["repo"], job["commit"]) == ("octo", "app", COMMIT)

    assert scanner.report(job).json() == {"result": "stored"}

    item = listed(member, project)
    # The worker finishes the run; until then it is still being scanned.
    assert (item["status"], item["investigation"]["status"]) == ("ready", "scanning")
    assert "did not run" in item["investigation"]["gaps"][0]
    assert (item["summary"]["symbol_count"], item["summary"]["secret_count"]) == (1, 1)
    assert storage.snapshot(uuid.UUID(codebase)).is_file()
    assert [f.path for f in db.scalars(select(CodeFile))] == ["app.py"]


def test_a_result_delivered_twice_is_stored_once(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session
) -> None:
    queued(member, project)
    job = scanner.claim().json()

    assert scanner.report(job).json() == {"result": "stored"}
    assert scanner.report(job).json() == {"result": "ignored"}

    assert len(db.scalars(select(CodeFile)).all()) == 1


def test_a_job_from_a_scanner_that_vanished_is_picked_up_again(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session
) -> None:
    queued(member, project)
    first = scanner.claim().json()
    assert scanner.claim().status_code == 204

    db.execute(update(ScanJob).values(lease_expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    db.commit()
    again = scanner.claim().json()

    assert again["id"] == first["id"]
    job = db.scalars(select(ScanJob)).one()
    assert (job.claims, job.failures) == (2, 0)


def test_a_job_that_keeps_killing_its_scanner_is_given_up(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session
) -> None:
    queued(member, project)
    db.execute(update(ScanJob).values(claims=jobs.CLAIM_LIMIT))
    db.commit()

    assert scanner.claim().status_code == 204
    assert listed(member, project)["investigation"]["status"] == "failed"


def test_a_failing_tool_is_retried_twice_and_then_the_run_fails(
    member: TestClient, project: str, github: GitHub, scanner: Scanner
) -> None:
    queued(member, project)

    for _ in range(3):
        job = scanner.claim().json()
        scanner.report(job, "failed", "gitleaks crashed")

    assert scanner.claim().status_code == 204
    run = listed(member, project)["investigation"]
    assert (run["status"], run["reason"]) == ("failed", "gitleaks crashed")


def test_a_refused_archive_is_deleted_and_the_reason_shown(
    member: TestClient, project: str, settings: Settings, scanner: Scanner, storage: Storage
) -> None:
    settings.profile = "private"
    codebase = upload(member, project, zipped({"a.py": "1"})).json()["id"]
    investigate(member, codebase)
    job = scanner.claim().json()
    archive = scanner.client.get(
        f"/api/runner/v1/jobs/{job['id']}/archive",
        headers=scanner.auth | {"X-Job-Token": job["token"]},
    )
    assert archive.content.startswith(b"PK")

    scanner.report(job, "refused", "It holds a symbolic link.")

    item = listed(member, project)
    assert (item["status"], item["reason"]) == ("rejected", "It holds a symbolic link.")
    assert not storage.upload(uuid.UUID(codebase)).exists()


@pytest.mark.parametrize(
    "change", [{"path": "../../etc/passwd"}, {"path": "other.py"}, {"sha256": "x"}]
)
def test_a_result_that_does_not_add_up_is_refused(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session, change: dict
) -> None:
    queued(member, project)
    job = scanner.claim().json()

    assert scanner.report(job, **change).status_code == 422
    assert not db.scalars(select(CodeFile)).all()


def test_a_cancelled_run_ignores_the_late_result(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, db: Session
) -> None:
    _, investigation = queued(member, project)
    job = scanner.claim().json()

    assert member.post(f"/api/v1/investigations/{investigation}/cancel").status_code == 200

    assert scanner.report(job).json() == {"result": "ignored"}
    assert listed(member, project)["investigation"]["status"] == "cancelled"
    assert not db.scalars(select(CodeFile)).all()


# Deletion


def test_deleting_a_project_deletes_its_code(
    member: TestClient, project: str, github: GitHub, scanner: Scanner, storage: Storage
) -> None:
    codebase, _ = queued(member, project)
    job = scanner.claim().json()
    scanner.report(job)

    member.delete(f"/api/v1/projects/{project}")

    assert uuid.UUID(codebase) not in storage.stored()
    assert scanner.report(job).status_code == 404


def test_cleanup_spares_an_upload_in_progress_and_removes_what_is_left_over(
    db: Session, storage: Storage
) -> None:
    fresh, old = uuid.uuid4(), uuid.uuid4()
    storage.upload(fresh).write_bytes(b"PK")
    storage.upload(old).write_bytes(b"PK")
    two_hours_ago = time.time() - 7200
    os.utime(storage.folder(old), (two_hours_ago, two_hours_ago))

    jobs.sweep(db, storage)

    assert storage.stored() == [fresh]


def test_code_from_a_failed_run_goes_after_a_day(
    member: TestClient, project: str, settings: Settings, db: Session, storage: Storage
) -> None:
    settings.profile = "private"
    codebase = upload(member, project, zipped({"a.py": "1"})).json()["id"]
    investigate(member, codebase)
    db.execute(update(Investigation).values(status="failed"))
    db.commit()
    jobs.sweep(db, storage)
    assert storage.stored() == [uuid.UUID(codebase)]

    db.execute(update(Investigation).values(updated_at=datetime.now(UTC) - timedelta(hours=25)))
    db.commit()
    jobs.sweep(db, storage)

    assert not storage.stored()


def test_stopping_deletes_the_code_at_once(
    member: TestClient, project: str, settings: Settings, storage: Storage
) -> None:
    settings.profile = "private"
    codebase = upload(member, project, zipped({"a.py": "1"})).json()["id"]
    investigation = investigate(member, codebase).json()["id"]

    assert member.post(f"/api/v1/investigations/{investigation}/cancel").status_code == 200

    assert not storage.stored()
    assert investigate(member, codebase).status_code == 409
