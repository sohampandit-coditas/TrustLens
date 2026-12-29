"""The fallback where namespaces are blocked: Landlock, seccomp, rlimits and a watchdog."""

import contextlib
import json
import os
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Mapping
from pathlib import Path

from runner.sandbox.base import Command, Completed, Limits, read_capped

CONFINE = Path(__file__).with_name("confine.py")
SYSTEM_PATHS = ("/usr", "/bin", "/sbin", "/lib", "/lib64", "/etc/ld.so.cache", "/proc/self")
PAGE = os.sysconf("SC_PAGE_SIZE")


class Landlock:
    name = "landlock"

    def run(
        self,
        command: Command,
        *,
        read: Mapping[str, Path],
        out: Path,
        limits: Limits,
        env: Mapping[str, str] | None = None,
    ) -> Completed:
        with tempfile.TemporaryDirectory(prefix="trustlens-box-") as box:
            tmp = Path(box, "tmp")
            tmp.mkdir()
            inside = {name: str(path.resolve()) for name, path in read.items()}
            inside |= {"out": str(out.resolve()), "tmp": str(tmp)}
            config = {
                "read": [*SYSTEM_PATHS, *(str(path.resolve()) for path in read.values())],
                "write": [inside["out"], inside["tmp"]],
                "cwd": inside["tmp"],
                "tasks": limits.tasks,
                # Runtimes reserve far more address space than they use. The watchdog holds the
                # real limit; this only stops one enormous allocation between two looks.
                "address_space_mb": max(limits.memory_mb * 16, 8192),
                "file_mb": limits.file_mb,
                "seconds": limits.seconds,
                "env": {
                    "PATH": "/usr/bin",
                    "HOME": inside["tmp"],
                    "TMPDIR": inside["tmp"],
                    "LANG": "C.UTF-8",
                    **(env or {}),
                },
            }
            config_path = Path(box, "confine.json")
            config_path.write_text(json.dumps(config))
            stdout, stderr = Path(box, "stdout"), Path(box, "stderr")
            with stdout.open("wb") as out_stream, stderr.open("wb") as err_stream:
                process = subprocess.Popen(  # noqa: S603
                    [sys.executable, "-I", str(CONFINE), str(config_path), "--", *command(inside)],
                    stdin=subprocess.DEVNULL,
                    stdout=out_stream,
                    stderr=err_stream,
                    env={},
                    start_new_session=True,
                )
                stopped = watch(process, limits, tmp)
            return Completed(process.returncode, read_capped(stdout), read_capped(stderr), stopped)


def watch(process: subprocess.Popen[bytes], limits: Limits, tmp: Path) -> str | None:
    """Kill the whole group when it runs too long or holds too much."""
    deadline = time.monotonic() + limits.seconds
    stopped = None
    try:
        while process.poll() is None:
            if time.monotonic() > deadline:
                stopped = "time"
            elif group_memory(process.pid) > limits.memory_mb * 1024 * 1024:
                stopped = "memory"
            elif folder_size(tmp) > limits.tmp_mb * 1024 * 1024:
                stopped = "disk"
            if stopped:
                break
            time.sleep(0.05)
    finally:
        # Always: a child that outlives the tool must not outlive the job.
        with contextlib.suppress(ProcessLookupError):
            os.killpg(process.pid, signal.SIGKILL)
        process.wait()
    return stopped


def group_memory(group: int) -> int:
    total = 0
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/stat", "rb") as stream:
                fields = stream.read().rpartition(b")")[2].split()
            if int(fields[2]) == group:
                total += int(fields[21]) * PAGE
        except (OSError, IndexError, ValueError):
            continue
    return total


def folder_size(folder: Path) -> int:
    total = 0
    for root, _, names in os.walk(folder):
        for name in names:
            try:
                total += os.lstat(os.path.join(root, name)).st_size
            except OSError:
                continue
    return total
