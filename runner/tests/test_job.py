"""Redaction, the symbol index, the whole job in the sandbox, and the scanner's manners."""

import sys
import sysconfig
import zipfile
from pathlib import Path

import httpx
import pytest

from runner.client import main as client
from runner.inventory.redact import redact
from runner.inventory.symbols import symbols
from runner.job import Refused, ToolFailed, Tools, prepare
from runner.sandbox.base import SandboxUnavailable
from runner.sandbox.bubblewrap import Bubblewrap
from runner.sandbox.landlock import Landlock
from runner.sandbox.select import choose

GITLEAKS = Path.home() / ".local/share/trustlens/tools/bin/gitleaks"
# Put together here so that this file holds nothing that looks like a key.
AWS_KEY = "AKIA" + "QYLPMN5HNM3Q7XZA"
PASSWORD = "hunter2" + "-not-real"


@pytest.mark.parametrize(
    "line",
    [
        f"key = '{AWS_KEY}'",
        f"DATABASE_URL=postgres://app:{PASSWORD}@db/app",
        f'password = "{PASSWORD}"',
        f'"client_secret": "{PASSWORD}"',
    ],
)
def test_plain_secrets_are_blanked(line: str) -> None:
    cleaned = redact(line)

    assert "[REDACTED]" in cleaned
    assert AWS_KEY not in cleaned and PASSWORD not in cleaned


def test_redaction_keeps_every_line_number() -> None:
    begin, end = "-----BEGIN RSA " + "PRIVATE KEY-----", "-----END RSA PRIVATE KEY-----"
    text = f"a\n{begin}\nMIIB\nabcd\n{end}\nb\nnamed\nsecret\nc\n"

    cleaned = redact(text, ["named\nsecret"])

    assert cleaned.count("\n") == text.count("\n")
    assert "MIIB" not in cleaned and "named" not in cleaned
    assert cleaned.splitlines()[5] == "b"


@pytest.mark.parametrize(
    ("grammar", "source", "expected"),
    [
        ("python", "class A:\n    def b(self):\n        pass\n", ["A", "b"]),
        ("javascript", "const load = async () => {};\nfunction go() {}\n", ["load", "go"]),
        ("typescript", "interface I {}\nclass C { m(): void {} }\n", ["I", "C", "m"]),
        ("tsx", "const View = () => <div />;\n", ["View"]),
        ("csharp", "class C { public C() {} void M() {} }\n", ["C", "C", "M"]),
    ],
)
def test_the_symbol_index(grammar: str, source: str, expected: list[str]) -> None:
    assert [found["name"] for found in symbols(grammar, source.encode())] == expected


def test_deeply_nested_code_does_not_crash_the_index() -> None:
    source = "x = " + "[" * 5000 + "]" * 5000 + "\ndef after(): pass\n"

    assert symbols("python", source.encode())[-1]["name"] == "after"


@pytest.mark.parametrize("build", [Bubblewrap, Landlock], ids=["bubblewrap", "landlock"])
def test_a_whole_job(build: type, tmp_path: Path) -> None:
    if not GITLEAKS.exists():
        pytest.skip("Gitleaks is not installed; run infra/wsl/install-tools.sh")
    try:
        sandbox = choose((build,))
    except SandboxUnavailable as error:
        pytest.skip(str(error))
    archive = tmp_path / "in.zip"
    with zipfile.ZipFile(archive, "w") as bundle:
        bundle.writestr("app.py", f"from flask import Flask\n\ndef f():\n    k = '{AWS_KEY}'\n")
        bundle.writestr("requirements.txt", "flask==3.0\n")
        bundle.writestr("logo.png", b"\x89PNG\0\0")
    work = tmp_path / "work"
    work.mkdir()
    tools = Tools(GITLEAKS, Path(sysconfig.get_path("purelib")))

    made = prepare(sandbox, tools, archive, work, strip_root=False)

    with zipfile.ZipFile(made.snapshot) as snapshot:
        assert sorted(snapshot.namelist()) == ["app.py", "requirements.txt"]
        assert AWS_KEY not in snapshot.read("app.py").decode()
    assert made.inventory["frameworks"] == ["Flask"]
    assert made.inventory["symbols"]["app.py"][0]["name"] == "f"
    leak = next(found for found in made.gitleaks if found["path"] == "app.py")
    assert (leak["start_line"], sorted(leak)) == (
        4,
        ["description", "end_line", "path", "rule", "start_line"],
    )
    assert AWS_KEY not in str(made.gitleaks) + str(made.inventory)


def job_of(origin: str = "github_public") -> client.Job:
    return client.Job("j1", "t", origin, "octo", "app", "a" * 40)


def github(answer: httpx.Response) -> httpx.Client:
    def respond(request: httpx.Request) -> httpx.Response:
        assert request.url.host == "codeload.github.com"
        assert "authorization" not in request.headers
        return answer

    return httpx.Client(transport=httpx.MockTransport(respond))


@pytest.mark.parametrize(
    ("answer", "error", "message"),
    [
        (httpx.Response(302, headers={"location": "https://evil.example"}), Refused, "redirected"),
        (httpx.Response(404), Refused, "no longer has"),
        (httpx.Response(200, content=bytes(2048)), Refused, "larger than"),
    ],
    ids=["redirect", "gone", "oversized"],
)
def test_downloads_that_are_refused(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    answer: httpx.Response,
    error: type[Exception],
    message: str,
) -> None:
    monkeypatch.setattr(client, "DOWNLOAD_LIMIT", 1024)

    with pytest.raises(error, match=message):
        client.download_commit(github(answer), job_of(), tmp_path / "a.zip")


def test_the_scanner_will_not_start_beside_other_secrets() -> None:
    client.check_environment({"RUNNER_TOKEN": "x", "PATH": "/usr/bin"})
    for name in ("DATABASE_URL", "SESSION_SECRET", "OPENAI_API_KEY"):
        with pytest.raises(SystemExit, match=name):
            client.check_environment({name: "x"})


class Sandboxed:
    name = "bubblewrap"


@pytest.mark.parametrize(
    ("failure", "outcome"),
    [(Refused("no"), "refused"), (ToolFailed("broke"), "failed"), (KeyError("bug"), None)],
    ids=["refused", "tool-failed", "crashed"],
)
def test_a_job_leaves_no_files_behind_however_it_ends(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, failure: Exception, outcome: str | None
) -> None:
    reports = []

    def backend(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("/claim"):
            return httpx.Response(200, json=job_of().__dict__)
        reports.append(request.read())
        return httpx.Response(200, json={"result": "stored"})

    def fail(*args: object) -> None:
        raise failure

    monkeypatch.setattr(client, "prepare", fail)
    with httpx.Client(
        transport=httpx.MockTransport(backend), base_url="http://backend"
    ) as to_backend:
        scanner = client.Scanner(
            to_backend,
            github(httpx.Response(200, content=b"PK")),
            Sandboxed(),  # ty: ignore[invalid-argument-type]
            None,
            Tools(GITLEAKS, Path(sys.prefix)),
            tmp_path,
            tmp_path,
        )
        if outcome:
            assert scanner.run_once()
            assert f'"outcome": "{outcome}"'.encode() in reports[0]
        else:
            # A bug in the scanner reports nothing: the lease runs out and the job comes back.
            with pytest.raises(KeyError):
                scanner.run_once()
            assert not reports

    assert not list(tmp_path.iterdir())


def test_a_scanner_clears_up_after_dead_ones_and_leaves_live_ones_alone(tmp_path: Path) -> None:
    dead = tmp_path / "scanner-dead"
    (dead / "job-1").mkdir(parents=True)
    live = client.own_work_folder(tmp_path)
    (live / "job-2").mkdir()

    other = client.own_work_folder(tmp_path)

    assert not dead.exists()
    assert (live / "job-2").exists() and other != live


def test_the_token_is_never_sent_in_the_clear() -> None:
    for url in ("http://localhost:8000", "https://trustlens.coditas.net"):
        assert client.check_backend_url(url) == url
    for url in ("http://trustlens.coditas.net", "http://localhost.evil.example", "ftp://localhost"):
        with pytest.raises(SystemExit, match="https"):
            client.check_backend_url(url)
