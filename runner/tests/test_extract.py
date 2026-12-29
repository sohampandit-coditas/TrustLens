"""The attack archives. Each one is refused, with the reason, and nothing escapes."""

import stat
import warnings
import zipfile
from pathlib import Path

import pytest

from runner.extract.archive import Bounds, Refused, extract

SMALL = Bounds(extracted=4 << 20, files=20, file=2 << 20, depth=5, ratio_floor=1 << 16)


def make(path: Path, *entries: tuple, compression: int = zipfile.ZIP_DEFLATED) -> Path:
    """Entries are (name, data) or (name, data, unix mode)."""
    with zipfile.ZipFile(path, "w", compression) as bundle, warnings.catch_warnings():
        warnings.simplefilter("ignore")  # duplicate names are the point of some cases
        for name, data, *mode in entries:
            info = zipfile.ZipInfo("placeholder")
            info.filename = name
            info.compress_type = compression
            if mode:
                info.external_attr = mode[0] << 16
            bundle.writestr(info, data)
    return path


def refusal(tmp_path: Path, *entries: tuple, strip_root: bool = False) -> str:
    archive = make(tmp_path / "in.zip", *entries)
    target = tmp_path / "out" / "src"
    target.mkdir(parents=True)
    with pytest.raises(Refused) as raised:
        extract(archive, target, SMALL, strip_root)
    # Nothing was written anywhere but inside the target.
    assert sorted(p.name for p in tmp_path.iterdir()) == ["in.zip", "out"]
    assert [p.name for p in (tmp_path / "out").iterdir()] == ["src"]
    return str(raised.value)


@pytest.mark.parametrize(
    ("name", "reason"),
    [
        ("../escape.txt", "leave its folder"),
        ("a/../../escape.txt", "leave its folder"),
        ("a//b.txt", "leave its folder"),
        ("./a.txt", "leave its folder"),
        ("/etc/passwd", "absolute path"),
        ("C:/windows.ini", "drive letter"),
        ("a\\..\\b.txt", "backslash"),
        ("a\nb.txt", "control characters"),
        ("a/b/c/d/e/f.txt", "folders deep"),
        ("x" * 256, "too long"),
    ],
)
def test_dangerous_names(tmp_path: Path, name: str, reason: str) -> None:
    assert reason in refusal(tmp_path, (name, "x"))


@pytest.mark.parametrize(
    ("mode", "reason"),
    [
        (stat.S_IFLNK | 0o777, "a link"),
        (stat.S_IFCHR | 0o600, "special file"),
        (stat.S_IFBLK | 0o600, "special file"),
        (stat.S_IFIFO | 0o600, "special file"),
    ],
)
def test_links_and_devices(tmp_path: Path, mode: int, reason: str) -> None:
    assert reason in refusal(tmp_path, ("thing", "/etc/passwd", mode))


@pytest.mark.parametrize(
    "names",
    [
        ("a.txt", "a.txt"),
        ("README", "readme"),
        ("caf\u00e9.txt", "cafe\u0301.txt"),
        ("a", "a/b"),
        ("Src/a.py", "src/b.py"),
    ],
)
def test_names_that_collide(tmp_path: Path, names: tuple[str, str]) -> None:
    assert "same name" in refusal(tmp_path, *[(name, "x") for name in names])


def test_a_bomb(tmp_path: Path) -> None:
    assert "expands more than" in refusal(tmp_path, ("zeros", bytes(1 << 20)))


def test_many_small_bombs(tmp_path: Path) -> None:
    entries = [(f"zeros{n}", bytes(60_000)) for n in range(15)]

    assert "archive expands" in refusal(tmp_path, *entries)


def test_one_file_too_large(tmp_path: Path) -> None:
    assert "larger than" in refusal(tmp_path, ("big", bytes(3 << 20)))


def test_too_much_in_total(tmp_path: Path) -> None:
    archive = make(
        tmp_path / "in.zip",
        *[(f"f{n}", bytes(1 << 20)) for n in range(6)],
        compression=zipfile.ZIP_STORED,
    )
    with pytest.raises(Refused, match="add up to more than"):
        extract(archive, tmp_path, SMALL)


def test_too_many_files(tmp_path: Path) -> None:
    assert "more than 20 files" in refusal(tmp_path, *[(f"f{n}", "x") for n in range(21)])


def test_an_archive_that_is_itself_too_large(tmp_path: Path) -> None:
    archive = make(tmp_path / "in.zip", ("a", "x"))
    with pytest.raises(Refused, match="larger than"):
        extract(archive, tmp_path, Bounds(compressed=10))


def test_an_encrypted_entry(tmp_path: Path) -> None:
    archive = make(tmp_path / "in.zip", ("secret.txt", "x"))
    data = bytearray(archive.read_bytes())
    data[data.index(b"PK\x01\x02") + 8] |= 1  # the flag in the central directory
    archive.write_bytes(data)

    with pytest.raises(Refused, match="encrypted"):
        extract(archive, tmp_path, SMALL)


@pytest.mark.parametrize("data", [b"not a zip", b"PK\x03\x04garbage", b""])
def test_a_damaged_archive(tmp_path: Path, data: bytes) -> None:
    archive = tmp_path / "in.zip"
    archive.write_bytes(data)

    with pytest.raises(Refused, match="damaged or not a ZIP"):
        extract(archive, tmp_path, SMALL)


def test_two_top_folders_in_a_github_download(tmp_path: Path) -> None:
    reason = refusal(tmp_path, ("a/x", "1"), ("b/y", "2"), strip_root=True)

    assert "single top folder" in reason


def test_an_ordinary_repository(tmp_path: Path) -> None:
    archive = make(
        tmp_path / "in.zip",
        ("repo-abc/", ""),
        ("repo-abc/app/main.py", "print()\n"),
        ("repo-abc/.gitleaks.toml", "[allowlist]"),
        ("repo-abc/.gitleaksignore", "x"),
        ("repo-abc/lib.jar", "PK"),
    )

    notes = extract(archive, tmp_path / "src", SMALL, strip_root=True)

    assert (tmp_path / "src/app/main.py").read_text() == "print()\n"
    assert not (tmp_path / "src/.gitleaks.toml").exists()
    assert notes == {
        "nested_archives": ["lib.jar"],
        "scanner_settings_left_out": [".gitleaks.toml", ".gitleaksignore"],
    }
