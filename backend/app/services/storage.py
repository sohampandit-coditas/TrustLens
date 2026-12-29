"""Where analysed code lives on disk, and how it is removed. One folder per codebase."""

import shutil
import time
import uuid
from datetime import timedelta
from pathlib import Path

MINIMUM_FREE = 1024**3


class Storage:
    def __init__(self, data_dir: Path) -> None:
        self.root = data_dir

    def folder(self, codebase_id: uuid.UUID) -> Path:
        path = self.root / "codebases" / str(codebase_id)
        path.mkdir(parents=True, exist_ok=True, mode=0o700)
        return path

    def upload(self, codebase_id: uuid.UUID) -> Path:
        return self.folder(codebase_id) / "upload.zip"

    def snapshot(self, codebase_id: uuid.UUID) -> Path:
        return self.folder(codebase_id) / "snapshot.zip"

    def symbols(self, codebase_id: uuid.UUID) -> Path:
        return self.folder(codebase_id) / "symbols.json"

    def remove(self, codebase_id: uuid.UUID) -> None:
        shutil.rmtree(self.root / "codebases" / str(codebase_id), ignore_errors=True)

    def age(self, codebase_id: uuid.UUID) -> timedelta:
        """How long since anything was added to or removed from the folder."""
        try:
            changed = (self.root / "codebases" / str(codebase_id)).stat().st_mtime
        except FileNotFoundError:
            return timedelta()
        return timedelta(seconds=time.time() - changed)

    def stored(self) -> list[uuid.UUID]:
        folder = self.root / "codebases"
        if not folder.is_dir():
            return []
        found = []
        for entry in folder.iterdir():
            try:
                found.append(uuid.UUID(entry.name))
            except ValueError:
                continue
        return found

    def has_room(self) -> bool:
        self.root.mkdir(parents=True, exist_ok=True)
        return shutil.disk_usage(self.root).free >= MINIMUM_FREE
