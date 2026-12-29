"""Ask api.osv.dev about package versions. Only names and versions are ever sent.

Answers are kept for a day, so a repeat check asks for less.
"""

from collections.abc import Iterable, Iterator
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import quote

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.db.models import OsvCache

Package = tuple[str, str, str]  # ecosystem, name, version

FRESH = timedelta(hours=24)
BATCH = 500
PAGES = 10
TRIES = 3


class Unavailable(Exception):
    """OSV did not give a complete answer, so nothing may be concluded."""


def advisories(
    session: Session, client: httpx.Client, packages: Iterable[Package]
) -> dict[Package, list[dict[str, Any]]]:
    """The advisories for each package that has any. All of them, or an error."""
    wanted = sorted(set(packages))
    ids = _cached(session, {p: f"q:{'@'.join(p)}" for p in wanted})
    missing = [p for p in wanted if p not in ids]
    for start in range(0, len(missing), BATCH):
        answers = _query(client, missing[start : start + BATCH])
        _keep(session, {f"q:{'@'.join(p)}": {"ids": found} for p, found in answers.items()})
        ids |= {p: {"ids": found} for p, found in answers.items()}

    every = sorted({i for entry in ids.values() for i in entry["ids"]})
    records = {key: value for key, value in _cached(session, {i: f"v:{i}" for i in every}).items()}
    absent = [i for i in every if i not in records]
    with ThreadPoolExecutor(max_workers=8) as pool:
        fetched = dict(zip(absent, pool.map(lambda i: _record(client, i), absent), strict=True))
    _keep(session, {f"v:{i}": record for i, record in fetched.items()})
    records |= fetched
    return {p: [records[i] for i in entry["ids"]] for p, entry in ids.items() if entry["ids"]}


def _query(client: httpx.Client, packages: list[Package]) -> dict[Package, list[str]]:
    found: dict[Package, list[str]] = {p: [] for p in packages}
    queries: list[tuple[Package, str | None]] = [(p, None) for p in packages]
    for _ in range(PAGES):
        body = {
            "queries": [
                {"package": {"ecosystem": p[0], "name": p[1]}, "version": p[2]}
                | ({"page_token": token} if token else {})
                for p, token in queries
            ]
        }
        results = _ask(client, "POST", "/v1/querybatch", json=body).get("results")
        if not isinstance(results, list) or len(results) != len(queries):
            raise Unavailable("OSV's answer did not match the question.")
        following = []
        for (package, _token), result in zip(queries, results, strict=True):
            found[package] += [str(v["id"]) for v in result.get("vulns", [])]
            if result.get("next_page_token"):
                following.append((package, result["next_page_token"]))
        if not following:
            return found
        queries = following
    raise Unavailable("OSV's answer had too many pages.")


def _record(client: httpx.Client, identifier: str) -> dict[str, Any]:
    record = _ask(client, "GET", f"/v1/vulns/{quote(identifier, safe='')}")
    if "id" not in record:
        raise Unavailable("OSV sent an advisory without an identifier.")
    return record


def _ask(client: httpx.Client, method: str, path: str, **body: Any) -> dict[str, Any]:
    for attempt in range(TRIES):
        try:
            response = client.request(method, path, **body)
            response.raise_for_status()
            answer = response.json()
            if isinstance(answer, dict):
                return answer
        except (httpx.HTTPError, ValueError) as error:
            if attempt == TRIES - 1:
                raise Unavailable(f"api.osv.dev could not be reached: {error}") from error
    raise Unavailable("OSV sent something unexpected.")


def _cached(session: Session, keys: dict[Any, str]) -> dict[Any, dict[str, Any]]:
    stored: dict[str, dict] = {}
    names = list(keys.values())
    for start in range(0, len(names), 5000):
        query = select(OsvCache).where(
            OsvCache.key.in_(names[start : start + 5000]),
            OsvCache.fetched_at > datetime.now(UTC) - FRESH,
        )
        stored |= {row.key: row.payload for row in session.scalars(query)}
    return {item: stored[key] for item, key in keys.items() if key in stored}


def _keep(session: Session, entries: dict[str, dict[str, Any]]) -> None:
    now = datetime.now(UTC)
    for chunk in _chunks(list(entries.items()), 500):
        statement = insert(OsvCache).values(
            [{"key": key, "payload": payload, "fetched_at": now} for key, payload in chunk]
        )
        session.execute(
            statement.on_conflict_do_update(
                index_elements=[OsvCache.key],
                set_={"payload": statement.excluded.payload, "fetched_at": now},
            )
        )


def _chunks(items: list, size: int) -> Iterator[list]:
    for start in range(0, len(items), size):
        yield items[start : start + size]
