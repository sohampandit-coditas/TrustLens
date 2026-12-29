"""bubblewrap for the namespaces, a systemd scope for the limits."""

import os
import shutil
import subprocess
import tempfile
import uuid
from collections.abc import Mapping
from pathlib import Path

from runner.sandbox.base import (
    Command,
    Completed,
    Limits,
    SandboxUnavailable,
    read_capped,
)

SYSTEM_LINKS = (("usr/bin", "/bin"), ("usr/sbin", "/sbin"), ("usr/lib", "/lib"),
                ("usr/lib64", "/lib64"))  # fmt: skip


class Bubblewrap:
    name = "bubblewrap"

    def __init__(self) -> None:
        bwrap, systemd_run = shutil.which("bwrap"), shutil.which("systemd-run")
        if not bwrap or not systemd_run:
            raise SandboxUnavailable("bubblewrap or systemd-run is not installed")
        self._bwrap, self._systemd_run = bwrap, systemd_run
        runtime = os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}"
        self._systemd_env = {
            "XDG_RUNTIME_DIR": runtime,
            "DBUS_SESSION_BUS_ADDRESS": f"unix:path={runtime}/bus",
        }

    def run(
        self,
        command: Command,
        *,
        read: Mapping[str, Path],
        out: Path,
        limits: Limits,
        env: Mapping[str, str] | None = None,
    ) -> Completed:
        inside = {name: f"/box/{name}" for name in read} | {"out": "/box/out", "tmp": "/tmp"}  # noqa: S108
        args = [
            self._bwrap,
            "--unshare-all",
            "--unshare-user",
            "--disable-userns",
            "--die-with-parent",
            "--new-session",
            "--uid", "65534",
            "--gid", "65534",
            "--cap-drop", "ALL",
            "--clearenv",
            "--ro-bind", "/usr", "/usr",
            "--ro-bind-try", "/etc/ld.so.cache", "/etc/ld.so.cache",
            "--proc", "/proc",
            "--dev", "/dev",
            "--size", str(limits.tmp_mb * 1024 * 1024), "--tmpfs", "/tmp",  # noqa: S108
        ]  # fmt: skip
        for target, link in SYSTEM_LINKS:
            args += ["--symlink", target, link]
        for name, path in read.items():
            args += ["--ro-bind", str(path.resolve()), inside[name]]
        args += ["--bind", str(out.resolve()), inside["out"]]
        # The root bubblewrap builds is writable until it is remounted.
        args += ["--remount-ro", "/", "--chdir", "/tmp"]  # noqa: S108
        for key, value in {
            "PATH": "/usr/bin",
            "HOME": "/tmp",  # noqa: S108
            "LANG": "C.UTF-8",
            **(env or {}),
        }.items():
            args += ["--setenv", key, value]
        args += ["--", *command(inside)]

        unit = f"trustlens-{uuid.uuid4().hex}"
        scope = [
            self._systemd_run,
            "--user",
            "--scope",
            "--quiet",
            "--collect",
            f"--unit={unit}",
            f"--property=MemoryMax={limits.memory_mb}M",
            "--property=MemorySwapMax=0",
            f"--property=TasksMax={limits.tasks}",
            "--property=CPUQuota=200%",
            f"--property=RuntimeMaxSec={limits.seconds}",
            "--",
        ]
        with tempfile.TemporaryDirectory(prefix="trustlens-log-") as logs:
            stdout, stderr = Path(logs, "out"), Path(logs, "err")
            stopped = None
            with stdout.open("wb") as out_stream, stderr.open("wb") as err_stream:
                process = subprocess.Popen(  # noqa: S603
                    scope + args,
                    stdin=subprocess.DEVNULL,
                    stdout=out_stream,
                    stderr=err_stream,
                    env=self._systemd_env,
                    start_new_session=True,
                )
                try:
                    process.wait(limits.seconds + 10)
                except subprocess.TimeoutExpired:
                    stopped = "time"
                    self._stop(unit)
                    process.kill()
                    process.wait()
            code = process.returncode
            # systemd ends a scope with SIGTERM at RuntimeMaxSec; the OOM killer uses SIGKILL.
            if code in (-15, 143):
                stopped = "time"
            elif code in (-9, 137):
                stopped = stopped or "memory"
            return Completed(code, read_capped(stdout), read_capped(stderr), stopped)

    def _stop(self, unit: str) -> None:
        systemctl = shutil.which("systemctl")
        if systemctl:
            subprocess.run(  # noqa: S603
                [systemctl, "--user", "kill", "--signal=KILL", f"{unit}.scope"],
                env=self._systemd_env,
                capture_output=True,
                check=False,
            )
