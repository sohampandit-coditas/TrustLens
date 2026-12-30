"""What the agents can read: the redacted snapshot, and nothing outside it."""

import zipfile
from pathlib import Path

from app.agents.answers import numbered
from app.models.redact import redact

#: Lines either side of the flagged one.
AROUND = 12
READ_AROUND = 20
LINE_WIDTH = 200
#: Larger files are not opened for an agent.
FILE_LIMIT = 1024 * 1024
HITS = 8


class Code:
    def __init__(self, snapshot: Path) -> None:
        self.bundle = zipfile.ZipFile(snapshot)
        self.cache: dict[str, list[str]] = {}

    def close(self) -> None:
        self.bundle.close()

    def lines(self, path: str) -> list[str]:
        if path not in self.cache:
            try:
                info = self.bundle.getinfo(path)
            except KeyError:
                return []
            text = ""
            if info.file_size <= FILE_LIMIT:
                text = redact(self.bundle.read(info).decode("utf-8", "replace"))
            self.cache[path] = [
                line.rstrip("\r")[:LINE_WIDTH] for line in text.replace("\x00", "").split("\n")
            ]
        return self.cache[path]

    def around(self, path: str, line: int, width: int = AROUND) -> tuple[int, list[str]]:
        lines = self.lines(path)
        line = min(max(line, 1), max(len(lines), 1))
        first = max(1, line - width)
        return first, lines[first - 1 : line + width]

    def read(self, path: str, line: int) -> tuple[str, list[str]]:
        first, lines = self.around(path, line, READ_AROUND)
        if not lines:
            return f"{path}: there is no such file.", []
        return f"{path}\n{numbered(first, lines)}", lines

    def search(self, word: str) -> tuple[str, list[str]]:
        word = word.strip()
        if len(word) < 3:
            return "Search for at least three characters.", []
        shown, lines = [], []
        for path in self.bundle.namelist():
            for number, line in enumerate(self.lines(path), 1):
                if word in line:
                    shown.append(f"{path}:{number}: {line.strip()}")
                    lines.append(line)
                    if len(shown) == HITS:
                        return "\n".join(shown), lines
        return "\n".join(shown) or f"Nothing holds {word!r}.", lines
