"""Every limit, for both sandboxes, by having a program try to break it."""

import os
import subprocess
import sys
import time
from collections.abc import Callable
from functools import cache
from pathlib import Path

import pytest

from runner.sandbox.base import Completed, Limits, Sandbox, SandboxUnavailable
from runner.sandbox.bubblewrap import Bubblewrap
from runner.sandbox.landlock import Landlock
from runner.sandbox.select import choose

PYTHON = Path(sys.base_prefix).resolve()
EXECUTABLE = f"bin/python{sys.version_info.major}.{sys.version_info.minor}"


@cache
def available(build: type) -> Sandbox | str:
    try:
        return choose((build,))
    except SandboxUnavailable as error:
        return str(error)


@pytest.fixture(params=[Bubblewrap, Landlock], ids=["bubblewrap", "landlock"])
def sandbox(request: pytest.FixtureRequest) -> Sandbox:
    found = available(request.param)
    if isinstance(found, str):
        pytest.skip(found)
    return found


def run(sandbox: Sandbox, tmp_path: Path, code: str, *arguments: str, **limits: int) -> Completed:
    out = tmp_path / "out"
    out.mkdir(exist_ok=True)
    given = tmp_path / "given"
    given.mkdir(exist_ok=True)
    (given / "file").write_text("may be read")
    return sandbox.run(
        lambda paths: [
            f"{paths['python']}/{EXECUTABLE}",
            "-I",
            "-c",
            code,
            *(argument.format_map(paths) for argument in arguments),
        ],
        read={"python": PYTHON, "given": given},
        out=out,
        limits=Limits(**{"memory_mb": 256, "seconds": 20} | limits),
    )


def refused(sandbox: Sandbox, tmp_path: Path, attempt: str, *arguments: str) -> None:
    """The attempt must raise inside the sandbox."""
    code = (
        f"import os, socket, subprocess, sys\ntry:\n    {attempt}\nexcept OSError:\n    sys.exit(7)"
    )
    done = run(sandbox, tmp_path, code, *arguments)
    assert done.exit_code == 7, (done.exit_code, done.stdout, done.stderr)


def test_it_reads_what_it_is_given_and_writes_the_output(sandbox: Sandbox, tmp_path: Path) -> None:
    code = "import sys; open(sys.argv[2], 'w').write(open(sys.argv[1]).read())"

    done = run(sandbox, tmp_path, code, "{given}/file", "{out}/copy")

    assert done.exit_code == 0, done.stderr
    assert (tmp_path / "out/copy").read_text() == "may be read"


@pytest.mark.parametrize(
    "attempt",
    [
        "socket.create_connection(('1.1.1.1', 53), 2)",
        "socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b'x', ('1.1.1.1', 53))",
        "socket.create_connection(('127.0.0.1', 5432), 2)",
        "socket.socket(socket.AF_UNIX).connect('/var/run/postgresql/.s.PGSQL.5432')",
        "socket.getaddrinfo('api.github.com', 443)",
    ],
    ids=["tcp", "udp", "loopback", "database-socket", "dns"],
)
def test_there_is_no_network(sandbox: Sandbox, tmp_path: Path, attempt: str) -> None:
    refused(sandbox, tmp_path, attempt)


@pytest.mark.parametrize("path", [".bashrc", ".ssh", ".local/share/trustlens"])
def test_the_home_folder_cannot_be_read(sandbox: Sandbox, tmp_path: Path, path: str) -> None:
    target = str(Path.home() / path)
    refused(sandbox, tmp_path, "os.stat(sys.argv[1]); os.listdir(sys.argv[1])", target)


def test_a_file_it_was_not_given_cannot_be_read(sandbox: Sandbox, tmp_path: Path) -> None:
    canary = tmp_path / "canary"
    canary.write_text("secret")

    refused(sandbox, tmp_path, "open(sys.argv[1]).read()", str(canary))


@pytest.mark.parametrize(
    "target",
    ["{given}/file", "{given}/new", "{python}/new", "/usr/new", "/new", "/var/tmp/new"],  # noqa: S108
)
def test_nothing_outside_the_output_can_be_written(
    sandbox: Sandbox, tmp_path: Path, target: str
) -> None:
    refused(sandbox, tmp_path, "open(sys.argv[1], 'a').write('x')", target)
    assert (tmp_path / "given/file").read_text() == "may be read"


def test_the_environment_holds_no_secrets(
    sandbox: Sandbox, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("RUNNER_TOKEN", "do-not-pass-on")

    done = run(sandbox, tmp_path, "import os; print(dict(os.environ))")

    assert "do-not-pass-on" not in done.stdout
    assert "RUNNER_TOKEN" not in done.stdout


def test_the_memory_limit(sandbox: Sandbox, tmp_path: Path) -> None:
    code = "x = bytearray(600 * 1024 * 1024); import time; time.sleep(3); print('held')"

    done = run(sandbox, tmp_path, code, memory_mb=128)

    assert done.exit_code != 0
    assert "held" not in done.stdout


def test_the_time_limit(sandbox: Sandbox, tmp_path: Path) -> None:
    done = run(sandbox, tmp_path, "import time; time.sleep(60)", seconds=3)

    assert (done.stopped, done.exit_code != 0) == ("time", True)


def test_the_process_limit(sandbox: Sandbox, tmp_path: Path) -> None:
    code = """
import subprocess, sys
started = []
try:
    for _ in range(300):
        started.append(subprocess.Popen(["/usr/bin/sleep", "5"]))
except OSError:
    print("stopped at", len(started))
    sys.exit(7)
"""
    done = run(sandbox, tmp_path, code, tasks=16)

    assert done.exit_code == 7, done.stderr
    assert int(done.stdout.split()[-1]) <= 32


def test_the_scratch_space_limit(sandbox: Sandbox, tmp_path: Path) -> None:
    code = """
import time
with open("big", "wb") as out:
    for _ in range(64):
        out.write(bytes(1024 * 1024))
        out.flush()
        time.sleep(0.02)
print("wrote it all")
"""
    done = run(sandbox, tmp_path, code, tmp_mb=16)

    assert done.exit_code != 0
    assert "wrote it all" not in done.stdout


def test_a_child_does_not_outlive_the_job(sandbox: Sandbox, tmp_path: Path) -> None:
    marker = 86400 + os.getpid()
    code = f"import subprocess; subprocess.Popen(['/usr/bin/sleep', '{marker}'])"

    run(sandbox, tmp_path, code)

    running = []
    for entry in Path("/proc").iterdir():
        try:
            if str(marker).encode() in (entry / "cmdline").read_bytes():
                running.append(entry.name)
        except OSError:
            continue
    assert not running


def test_with_no_sandbox_there_is_nothing_to_scan_with() -> None:
    class Broken:
        name = "broken"

        def __init__(self) -> None:
            raise SandboxUnavailable("this host forbids it")

    with pytest.raises(SandboxUnavailable, match="broken: this host forbids it"):
        choose((Broken, Broken))  # ty: ignore[invalid-argument-type]


def test_a_sandbox_that_does_not_confine_is_rejected() -> None:
    class Open:
        name = "open"

        def run(self, command, *, read, out, limits, env=None) -> Completed:
            return Completed(0, "", "")

    with pytest.raises(SandboxUnavailable, match="did not enforce a memory limit"):
        choose((Open,))


def test_a_landlock_tool_dies_with_its_scanner(tmp_path: Path) -> None:
    if isinstance(available(Landlock), str):
        pytest.skip(str(available(Landlock)))
    marker = str(172800 + os.getpid())
    program = f"""
from pathlib import Path
from runner.sandbox.base import Limits
from runner.sandbox.landlock import Landlock
Landlock().run(lambda paths: ["/usr/bin/sleep", "{marker}"], read={{}},
               out=Path({str(tmp_path)!r}), limits=Limits(seconds=60))
"""
    root = Path(__file__).resolve().parents[2]
    scanner = subprocess.Popen([sys.executable, "-c", program], cwd=root)  # noqa: S603
    wait_until(lambda: sleeping(marker))

    scanner.kill()
    scanner.wait()

    wait_until(lambda: not sleeping(marker))


def sleeping(marker: str) -> bool:
    for entry in Path("/proc").iterdir():
        try:
            if (entry / "cmdline").read_bytes() == f"/usr/bin/sleep\0{marker}\0".encode():
                return True
        except OSError:
            continue
    return False


def wait_until(check: Callable[[], bool]) -> None:
    deadline = time.monotonic() + 10
    while not check():
        assert time.monotonic() < deadline
        time.sleep(0.05)


@pytest.mark.parametrize("name", ["memory_mb", "tasks", "seconds", "tmp_mb", "file_mb"])
def test_a_limit_cannot_be_switched_off(name: str) -> None:
    with pytest.raises(ValueError, match="positive"):
        Limits(**{name: 0})
