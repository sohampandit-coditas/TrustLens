"""Unpack a ZIP that may be hostile. Standard library only: it runs inside the sandbox."""

import json
import os
import re
import stat
import sys
import unicodedata
import zipfile
import zlib
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Bounds:
    compressed: int = 50 * 1024 * 1024
    extracted: int = 300 * 1024 * 1024
    files: int = 20_000
    file: int = 10 * 1024 * 1024
    ratio: int = 100
    depth: int = 30
    #: Below this a high ratio is ordinary (a file of blank lines), and harmless.
    ratio_floor: int = 1024 * 1024


class Refused(Exception):
    """The archive is not one we will unpack. The message is shown to the user."""


DRIVE = re.compile(r"^[A-Za-z]:")
NESTED = (".zip", ".tar", ".tgz", ".gz", ".bz2", ".xz", ".7z", ".rar", ".jar", ".war", ".whl")
#: A scanned repository must not be able to tell the scanners what to overlook.
SCANNER_CONFIG = frozenset(
    {
        ".gitleaks.toml",
        ".gitleaksignore",
        ".semgrepignore",
        ".bandit",
        "trivy.yaml",
        ".trivyignore",
        ".trivyignore.yaml",
        "osv-scanner.toml",
        ".syft.yaml",
    }
)


def safe_parts(name: str, depth: int) -> list[str]:
    """The folders and file of an entry name, or a refusal."""
    shown = name[:120].encode("unicode_escape").decode()
    if any(ord(char) < 32 or ord(char) == 127 for char in name):
        raise Refused(f"A file name holds control characters: {shown}")
    if "\\" in name:
        raise Refused(f"A file name holds a backslash: {shown}")
    if name.startswith("/"):
        raise Refused(f"A file has an absolute path: {shown}")
    if DRIVE.match(name):
        raise Refused(f"A file has a drive letter: {shown}")
    parts = name.removesuffix("/").split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise Refused(f"A file path tries to leave its folder: {shown}")
    if len(parts) > depth:
        raise Refused(f"A path is more than {depth} folders deep: {shown}")
    if any(len(part.encode()) > 255 for part in parts):
        raise Refused(f"A file name is too long: {shown}")
    return parts


def check(
    entries: list[zipfile.ZipInfo], bounds: Bounds, strip_root: bool
) -> list[tuple[zipfile.ZipInfo, list[str]]]:
    """Judge the whole listing before a single byte is written."""
    if len(entries) > bounds.files:
        raise Refused(f"The archive holds more than {bounds.files:,} files.")
    kinds: dict[str, str] = {}
    roots: set[str] = set()
    total = packed = 0
    plan = []
    for entry in entries:
        parts = safe_parts(entry.orig_filename, bounds.depth + strip_root)
        name = "/".join(parts)
        if entry.flag_bits & 0x1:
            raise Refused(f"An entry is encrypted: {name}")
        kind = stat.S_IFMT(entry.external_attr >> 16)
        if kind == stat.S_IFLNK:
            raise Refused(f"The archive holds a link: {name}")
        if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
            raise Refused(f"The archive holds a device or other special file: {name}")
        if entry.file_size > bounds.file:
            raise Refused(f"A file is larger than {bounds.file >> 20} MB: {name}")
        if entry.file_size > bounds.ratio_floor and entry.file_size > bounds.ratio * max(
            entry.compress_size, 1
        ):
            raise Refused(f"A file expands more than {bounds.ratio} to 1: {name}")
        total += entry.file_size
        packed += entry.compress_size
        if total > bounds.extracted:
            raise Refused(f"The files add up to more than {bounds.extracted >> 20} MB.")

        if strip_root:
            roots.add(parts[0])
            parts = parts[1:]
            if not parts:
                continue
        folded = [unicodedata.normalize("NFC", part).casefold() for part in parts]
        for length in range(1, len(parts) + 1):
            key = "/".join(folded[:length])
            spelled = "/".join(parts[:length])
            is_file = length == len(parts) and not entry.is_dir()
            wanted = f"file:{spelled}" if is_file else f"dir:{spelled}"
            seen = kinds.get(key)
            if seen is not None and (seen != wanted or is_file):
                raise Refused(f"Two entries have the same name, ignoring case: {spelled}")
            kinds[key] = wanted
        if not entry.is_dir():
            plan.append((entry, parts))

    if total > 10 * bounds.ratio_floor and total > bounds.ratio * max(packed, 1):
        raise Refused(f"The archive expands more than {bounds.ratio} to 1.")
    if len(roots) > 1:
        raise Refused("The download does not have the single top folder GitHub gives it.")
    return plan


def extract(archive: Path, target: Path, bounds: Bounds, strip_root: bool = False) -> dict:
    """Unpack into `target`. Returns what was left out, or raises Refused."""
    if archive.stat().st_size > bounds.compressed:
        raise Refused(f"The archive is larger than {bounds.compressed >> 20} MB.")
    nested, skipped = [], []
    written = 0
    try:
        with zipfile.ZipFile(archive) as bundle:
            for entry, parts in check(bundle.infolist(), bounds, strip_root):
                name = "/".join(parts)
                if parts[-1].casefold() in SCANNER_CONFIG:
                    skipped.append(name)
                    continue
                if name.casefold().endswith(NESTED):
                    nested.append(name)
                path = target.joinpath(*parts)
                path.parent.mkdir(parents=True, exist_ok=True)
                fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                size = 0
                with os.fdopen(fd, "wb") as out, bundle.open(entry) as source:
                    # The listing can lie about sizes, so count what really arrives.
                    while chunk := source.read(1 << 16):
                        size += len(chunk)
                        written += len(chunk)
                        if size > bounds.file or written > bounds.extracted:
                            raise Refused(f"A file is larger than its listing says: {name}")
                        out.write(chunk)
    except (zipfile.BadZipFile, zlib.error, EOFError, NotImplementedError, UnicodeError) as error:
        raise Refused(f"The archive is damaged or not a ZIP file ({error}).") from error
    except RuntimeError as error:
        raise Refused("An entry is encrypted.") from error
    return {"nested_archives": nested, "scanner_settings_left_out": skipped}


def main() -> None:
    """usage: archive <zip> <target folder> <result.json> <strip_root: 0|1>"""
    archive, target, result, strip_root = sys.argv[1:]
    try:
        notes = extract(Path(archive), Path(target), Bounds(), strip_root == "1")
        outcome = {"refused": None, **notes}
    except Refused as refusal:
        outcome = {"refused": str(refusal)}
    except OSError as error:
        outcome = {"refused": f"The archive could not be unpacked: {error.strerror}."}
    Path(result).write_text(json.dumps(outcome))


if __name__ == "__main__":
    main()
