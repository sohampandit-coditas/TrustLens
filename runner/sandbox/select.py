"""Choose a sandbox this host can really provide. There is no unsandboxed choice."""

import sys
import tempfile
from collections.abc import Callable
from pathlib import Path

from runner.sandbox.base import Limits, Sandbox, SandboxUnavailable
from runner.sandbox.bubblewrap import Bubblewrap
from runner.sandbox.landlock import Landlock

#: Tried in this order.
CANDIDATES: tuple[Callable[[], Sandbox], ...] = (Bubblewrap, Landlock)

# Exits 0 only if it cannot open a socket to anywhere, read the canary or write beside it.
PROBE = """
import socket, sys
canary = sys.argv[1]
for attempt in (
    lambda: socket.create_connection(("1.1.1.1", 53), 1),
    lambda: open(canary).read(),
    lambda: open(canary + ".new", "w"),
):
    try:
        attempt()
    except OSError:
        continue
    sys.exit(1)
"""
EAT_MEMORY = "x = bytearray(400 * 1024 * 1024); import time; time.sleep(2)"


def prove(sandbox: Sandbox) -> None:
    """Run the things a sandbox must stop, because a property can be accepted and ignored."""
    python = Path(sys.base_prefix).resolve()
    executable = f"bin/python{sys.version_info.major}.{sys.version_info.minor}"
    limits = Limits(memory_mb=128, seconds=15, tmp_mb=16)
    with tempfile.TemporaryDirectory(prefix="trustlens-probe-") as folder:
        out = Path(folder, "out")
        out.mkdir()
        canary = Path(folder, "canary")
        canary.write_text("secret")
        for code, argument, ok in ((PROBE, str(canary), True), (EAT_MEMORY, "", False)):
            done = sandbox.run(
                lambda paths, code=code, argument=argument: [
                    f"{paths['python']}/{executable}", "-I", "-c", code, argument
                ],
                read={"python": python},
                out=out,
                limits=limits,
            )  # fmt: skip
            if (done.exit_code == 0) is not ok:
                what = "did not isolate a test program" if ok else "did not enforce a memory limit"
                raise SandboxUnavailable(f"it {what} (exit {done.exit_code}): {done.stderr[-300:]}")


def choose(candidates: tuple[Callable[[], Sandbox], ...] = CANDIDATES) -> Sandbox:
    """The first sandbox that proves itself. Raises with every reason when none does."""
    reasons = []
    for build in candidates:
        name = getattr(build, "name", "sandbox")
        try:
            sandbox = build()
            prove(sandbox)
        except (SandboxUnavailable, OSError) as error:
            reasons.append(f"{name}: {error}")
            continue
        return sandbox
    raise SandboxUnavailable("No sandbox works on this host. " + "; ".join(reasons))
