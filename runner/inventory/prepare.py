"""Turn extracted files into what may leave the scanner: a redacted snapshot and an inventory.

Runs inside the sandbox.
"""

import hashlib
import json
import os
import re
import sys
import zipfile
from pathlib import Path

from runner.inventory.imports import imports
from runner.inventory.redact import redact
from runner.inventory.symbols import GRAMMARS, symbols

#: Larger text files are listed but not kept.
STORED_LIMIT = 2 * 1024 * 1024
SYMBOL_LIMIT = 50_000
LANGUAGES = {
    ".py": "python", ".js": "javascript", ".jsx": "javascript", ".mjs": "javascript",
    ".cjs": "javascript", ".ts": "typescript", ".tsx": "typescript", ".cs": "csharp",
    ".java": "java", ".go": "go", ".rb": "ruby", ".php": "php", ".rs": "rust",
    ".html": "html", ".css": "css", ".scss": "css", ".sql": "sql", ".sh": "shell",
    ".json": "json", ".yml": "yaml", ".yaml": "yaml", ".toml": "toml", ".xml": "xml",
    ".md": "markdown",
}  # fmt: skip
MANIFESTS = frozenset(
    {
        "requirements.txt", "pyproject.toml", "pipfile", "pipfile.lock", "poetry.lock",
        "uv.lock", "package.json", "package-lock.json", "yarn.lock", "pnpm-lock.yaml",
        "packages.config", "packages.lock.json", "pom.xml", "build.gradle", "go.mod",
        "go.sum", "gemfile.lock", "composer.lock", "cargo.lock", "dockerfile",
        "docker-compose.yml",
    }
)  # fmt: skip
MANIFEST_SUFFIXES = (".csproj",)
#: A name that appears in a manifest, and the framework it means.
FRAMEWORKS = {
    "Django": r"(?im)^\s*['\"]?django\b",
    "Flask": r"(?im)^\s*['\"]?flask\b",
    "FastAPI": r"(?im)^\s*['\"]?fastapi\b",
    "Express": r'"express"\s*:',
    "Angular": r'"@angular/core"\s*:',
    "React": r'"react"\s*:',
    "Next.js": r'"next"\s*:',
    "ASP.NET Core": r"Microsoft\.(AspNetCore|NET\.Sdk\.Web)",
}
LFS = b"version https://git-lfs.github.com/spec/"


def grammar_for(path: str, language: str | None) -> str | None:
    if path.endswith(".tsx"):
        return "tsx"
    return language if language in GRAMMARS else None


def secrets_from(report: Path) -> list[str]:
    """The strings Gitleaks matched. A missing or unreadable report stops the job."""
    entries = json.loads(report.read_text(encoding="utf-8"))
    return [entry["Secret"] for entry in entries]


def prepare(source: Path, report: Path, out: Path) -> dict:
    secrets = secrets_from(report)
    files, manifests, frameworks, lfs = [], [], set(), []
    index: dict[str, list] = {}
    asked_for: set[str] = set()
    counted = 0
    with zipfile.ZipFile(out / "snapshot.zip", "w", zipfile.ZIP_DEFLATED) as snapshot:
        for root, folders, names in os.walk(source):
            folders.sort()
            for name in sorted(names):
                path = Path(root, name)
                relative = path.relative_to(source).as_posix()
                data = path.read_bytes()
                language = LANGUAGES.get(path.suffix.lower())
                entry = {
                    "path": relative,
                    "language": language,
                    "size": len(data),
                    "sha256": hashlib.sha256(data).hexdigest(),
                    "line_count": 0,
                    "stored": False,
                }
                files.append(entry)
                if data.startswith(LFS):
                    lfs.append(relative)
                if b"\0" in data[:8192]:
                    continue
                text = redact(data.decode("utf-8", errors="replace"), secrets)
                entry["line_count"] = text.count("\n") + (not text.endswith("\n") and bool(text))
                if name.lower() in MANIFESTS or name.lower().endswith(MANIFEST_SUFFIXES):
                    manifests.append(relative)
                    frameworks |= {f for f, sign in FRAMEWORKS.items() if re.search(sign, text)}
                if len(data) > STORED_LIMIT:
                    continue
                entry["stored"] = True
                snapshot.writestr(relative, text)
                grammar = grammar_for(relative, language)
                if grammar and grammar != "csharp":
                    asked_for |= imports(grammar, text.encode())
                if grammar and counted < SYMBOL_LIMIT:
                    found = symbols(grammar, text.encode())[: SYMBOL_LIMIT - counted]
                    if found:
                        index[relative] = found
                        counted += len(found)

    languages: dict[str, int] = {}
    for entry in files:
        if entry["language"]:
            languages[entry["language"]] = languages.get(entry["language"], 0) + 1
    return {
        "files": files,
        "manifests": manifests,
        "frameworks": sorted(frameworks),
        "languages": languages,
        "symbols": index,
        "imports": sorted(asked_for)[:5000],
        "lfs_files": lfs,
    }


def main() -> None:
    """usage: prepare <source> <gitleaks report> <out folder>"""
    source, report, out = (Path(argument) for argument in sys.argv[1:])
    (out / "inventory.json").write_text(json.dumps(prepare(source, report, out)))


if __name__ == "__main__":
    main()
