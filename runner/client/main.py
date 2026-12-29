"""The scanner process: ask the backend for work, do it in the sandbox, send the result.

It only makes outgoing calls and holds one secret, its runner token.
usage: python -m runner.client.main
"""

import fcntl
import json
import logging
import os
import shutil
import sys
import sysconfig
import tempfile
import threading
import time
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit

import httpx

from runner.job import Prepared, Refused, ToolFailed, Tools, prepare, scan
from runner.sandbox.base import Sandbox, SandboxUnavailable
from runner.sandbox.select import choose
from runner.scanners.run import Scan

logger = logging.getLogger("trustlens.runner")

CODELOAD = "https://codeload.github.com"
DOWNLOAD_LIMIT = 50 * 1024 * 1024
DOWNLOAD_SECONDS = 60
HEARTBEAT_SECONDS = 20
#: Secrets that belong to the other processes. Finding one here means a wrong setup.
FORBIDDEN = ("DATABASE_URL", "SESSION_SECRET", "POTATO_CLIENT_SECRET")
FORBIDDEN_SUFFIXES = ("_API_KEY",)


@dataclass(frozen=True)
class Job:
    id: str
    token: str
    origin: str
    owner: str | None = None
    repo: str | None = None
    commit: str | None = None


def check_environment(environ: Mapping[str, str]) -> None:
    held = [n for n in environ if n in FORBIDDEN or n.endswith(FORBIDDEN_SUFFIXES)]
    if held:
        raise SystemExit(f"The scanner must not hold {', '.join(sorted(held))}. Start it alone.")


def check_backend_url(url: str) -> str:
    parts = urlsplit(url)
    if parts.scheme != "https" and not (
        parts.scheme == "http" and parts.hostname in ("localhost", "127.0.0.1", "::1")
    ):
        raise SystemExit("BACKEND_URL must use https unless it is on this machine.")
    return url


def download_commit(client: httpx.Client, job: Job, target: Path) -> None:
    """Fetch one public commit, without credentials, counting bytes as they arrive."""
    url = f"{CODELOAD}/{job.owner}/{job.repo}/zip/{job.commit}"
    deadline = time.monotonic() + DOWNLOAD_SECONDS
    size = 0
    # Redirects are not followed: a redirect could point anywhere.
    with client.stream("GET", url, follow_redirects=False) as response:
        if response.status_code == 404:
            raise Refused("GitHub no longer has that commit, or the repository is not public.")
        if response.is_redirect:
            raise Refused("GitHub redirected the download, which is not allowed.")
        response.raise_for_status()
        with target.open("wb") as out:
            for chunk in response.iter_bytes():
                size += len(chunk)
                if size > DOWNLOAD_LIMIT:
                    raise Refused(f"The repository is larger than {DOWNLOAD_LIMIT >> 20} MB.")
                if time.monotonic() > deadline:
                    raise ToolFailed(f"The download took more than {DOWNLOAD_SECONDS} s.")
                out.write(chunk)


#: Kept open so the lock lasts as long as the process.
_held: list[int] = []


def own_work_folder(root: Path) -> Path:
    """A locked folder of this scanner's own, after deleting what dead scanners left behind."""
    root.mkdir(parents=True, exist_ok=True, mode=0o700)
    for entry in root.iterdir():
        fd = _lock(entry) if entry.is_dir() and not entry.is_symlink() else None
        if fd is not None:
            shutil.rmtree(entry, ignore_errors=True)
            os.close(fd)
    folder = Path(tempfile.mkdtemp(prefix="scanner-", dir=root))
    fd = _lock(folder)
    assert fd is not None  # noqa: S101  (nothing else knows the new name)
    _held.append(fd)
    return folder


def _lock(folder: Path) -> int | None:
    """The open, locked folder, or None while another scanner holds it."""
    fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        os.close(fd)
        return None
    return fd


class Scanner:
    def __init__(
        self,
        backend: httpx.Client,
        github: httpx.Client,
        sandbox: Sandbox | None,
        reason: str | None,
        tools: Tools,
        tools_dir: Path,
        work_root: Path,
    ) -> None:
        self.backend = backend
        self.github = github
        self.sandbox = sandbox
        self.reason = reason
        self.tools = tools
        self.tools_dir = tools_dir
        self.work_root = work_root

    def claim(self) -> Job | None:
        response = self.backend.post(
            "/api/runner/v1/jobs/claim",
            json={"sandbox": self.sandbox.name if self.sandbox else None, "reason": self.reason},
        )
        response.raise_for_status()
        return Job(**response.json()) if response.status_code == 200 else None

    def run_once(self) -> bool:
        """Do one job if there is one. Whatever happens, its files are removed."""
        job = self.claim()
        if job is None or self.sandbox is None:
            return False
        logger.info("job %s: started", job.id)
        work = Path(tempfile.mkdtemp(prefix="job-", dir=self.work_root))
        stop = threading.Event()
        beat = threading.Thread(target=self._heartbeat, args=(job, stop), daemon=True)
        beat.start()
        try:
            self._report(job, *self._do(job, work, self.sandbox))
        finally:
            stop.set()
            beat.join()
            shutil.rmtree(work, ignore_errors=True)
        return True

    def _do(self, job: Job, work: Path, sandbox: Sandbox) -> tuple[dict, Path | None]:
        archive = work / "archive.zip"
        try:
            if job.origin == "github_public":
                download_commit(self.github, job, archive)
            else:
                self._download_upload(job, archive)
            made = prepare(sandbox, self.tools, archive, work, job.origin == "github_public")
            self._stage(job, "scanning")
            found = scan(sandbox, self.tools_dir, made, work)
        except Refused as refusal:
            return {"outcome": "refused", "reason": str(refusal)}, None
        except (ToolFailed, httpx.HTTPError, OSError) as error:
            logger.warning("job %s: %s", job.id, error)
            return {"outcome": "failed", "reason": str(error)[:500]}, None
        return success(made, found, sandbox), made.snapshot

    def _stage(self, job: Job, stage: str) -> None:
        """Say that the code is here, so the person watching sees it when it is true."""
        response = self.backend.post(
            f"/api/runner/v1/jobs/{job.id}/stage",
            json={"stage": stage},
            headers={"X-Job-Token": job.token},
        )
        response.raise_for_status()

    def _download_upload(self, job: Job, target: Path) -> None:
        url = f"/api/runner/v1/jobs/{job.id}/archive"
        with self.backend.stream("GET", url, headers={"X-Job-Token": job.token}) as response:
            response.raise_for_status()
            size = 0
            with target.open("wb") as out:
                for chunk in response.iter_bytes():
                    size += len(chunk)
                    if size > DOWNLOAD_LIMIT:
                        raise Refused(f"The upload is larger than {DOWNLOAD_LIMIT >> 20} MB.")
                    out.write(chunk)

    def _report(self, job: Job, report: dict, snapshot: Path | None) -> None:
        files = {"report": ("report.json", json.dumps(report).encode(), "application/json")}
        stream = snapshot.open("rb") if snapshot else None
        if stream:
            files["snapshot"] = ("snapshot.zip", stream, "application/zip")
        try:
            response = self.backend.post(
                f"/api/runner/v1/jobs/{job.id}/result",
                files=files,
                headers={"X-Job-Token": job.token},
                timeout=120,
            )
            # 404: the project was deleted while we worked. Nothing is owed to anyone.
            if response.status_code != 404:
                response.raise_for_status()
            logger.info("job %s: %s", job.id, report["outcome"])
        finally:
            if stream:
                stream.close()

    def _heartbeat(self, job: Job, stop: threading.Event) -> None:
        while not stop.wait(HEARTBEAT_SECONDS):
            try:
                self.backend.post(
                    f"/api/runner/v1/jobs/{job.id}/heartbeat", headers={"X-Job-Token": job.token}
                )
            except httpx.HTTPError as error:
                logger.warning("job %s: heartbeat failed: %s", job.id, error)


def success(made: Prepared, found: Scan, sandbox: Sandbox) -> dict:
    return {
        "outcome": "succeeded",
        "sandbox": sandbox.name,
        "inventory": made.inventory,
        "notes": {key: value for key, value in made.notes.items() if key != "refused"},
        "secrets": made.gitleaks,
        "tools": found.tools,
        "packages": found.packages,
    }


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    check_environment(os.environ)
    token = os.environ.get("RUNNER_TOKEN")
    backend_url = check_backend_url(os.environ.get("BACKEND_URL", "http://localhost:8000"))
    if not token:
        raise SystemExit("RUNNER_TOKEN is not set.")

    tools_dir = Path(
        os.environ.get("TRUSTLENS_TOOLS_DIR", Path.home() / ".local/share/trustlens/tools")
    )
    work_root = Path(
        os.environ.get("RUNNER_WORK_DIR", Path.home() / ".local/share/trustlens/runner-work")
    )
    work = own_work_folder(work_root)

    sandbox, reason = None, None
    try:
        sandbox = choose()
        logger.info("sandbox: %s", sandbox.name)
    except SandboxUnavailable as error:
        reason = str(error)[:1000]
        logger.error("Refusing to scan. %s", reason)

    tools = Tools(tools_dir / "bin" / "gitleaks", Path(sysconfig.get_path("purelib")))
    needed = ("gitleaks", "opengrep", "bandit", "ruff", "trivy", "osv-scanner", "syft")
    missing = [name for name in needed if not (tools_dir / "bin" / name).exists()]
    if missing:
        sys.exit(
            f"Missing from {tools_dir}: {', '.join(missing)}. Run ./infra/wsl/install-tools.sh"
        )

    with (
        httpx.Client(
            base_url=backend_url, headers={"Authorization": f"Bearer {token}"}, timeout=40
        ) as backend,
        httpx.Client(timeout=30) as github,
    ):
        scanner = Scanner(backend, github, sandbox, reason, tools, tools_dir, work)
        while True:
            try:
                if not scanner.run_once():
                    time.sleep(2)
            except httpx.HTTPError as error:
                logger.warning("backend not reachable: %s", error)
                time.sleep(5)


if __name__ == "__main__":
    main()
