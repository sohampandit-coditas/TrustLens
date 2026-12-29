"""What every sandbox offers: run one tool that can read what it is given and write one folder."""

from collections.abc import Callable, Mapping, Sequence
from dataclasses import astuple, dataclass
from pathlib import Path
from typing import Protocol


class SandboxUnavailable(Exception):
    """This host cannot confine a tool, so nothing may be scanned."""


@dataclass(frozen=True)
class Limits:
    memory_mb: int = 512
    tasks: int = 64
    seconds: int = 120
    tmp_mb: int = 256
    file_mb: int = 120

    def __post_init__(self) -> None:
        # To systemd and the kernel a zero often means "no limit".
        if min(astuple(self)) <= 0:
            raise ValueError("every sandbox limit must be a positive number")


@dataclass(frozen=True)
class Completed:
    exit_code: int
    stdout: str
    stderr: str
    #: Why the sandbox ended the tool: "time", "memory" or None.
    stopped: str | None = None


#: Builds the command from the paths the tool will see, one per mount name plus "out" and "tmp".
Command = Callable[[Mapping[str, str]], Sequence[str]]


class Sandbox(Protocol):
    name: str

    def run(
        self,
        command: Command,
        *,
        read: Mapping[str, Path],
        out: Path,
        limits: Limits,
        env: Mapping[str, str] | None = None,
    ) -> Completed:
        """`read` maps a name to a file or folder the tool may read. Only `out` is writable."""
        ...


OUTPUT_LIMIT = 1_000_000


def read_capped(path: Path) -> str:
    with path.open("rb") as stream:
        return stream.read(OUTPUT_LIMIT).decode("utf-8", errors="replace")
