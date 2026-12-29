"""The open-source gate: GitHub itself says the code is public and openly licensed.

Only api.github.com is called, without credentials.
"""

import re
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

import httpx

from app.domain.intake import OPEN_LICENCES

API = "https://api.github.com"
COMMIT = re.compile(r"[0-9a-f]{40}")


class NotAllowed(Exception):
    """The repository cannot be taken in. The message is shown to the user."""


class LimitReached(Exception):
    """GitHub's hourly allowance is used up until `until`."""

    def __init__(self, until: datetime) -> None:
        super().__init__("GitHub's hourly limit is used up.")
        self.until = until


class Unreachable(Exception):
    """GitHub could not answer. Trying later may work."""


@dataclass(frozen=True)
class Repository:
    full_name: str
    commit: str
    ref: str
    licence: str


def github_client() -> Iterator[httpx.Client]:
    headers = {"Accept": "application/vnd.github+json", "User-Agent": "trustlens"}
    with httpx.Client(headers=headers, timeout=15) as client:
        yield client


def resolve(client: httpx.Client, owner: str, repo: str, ref: str | None) -> Repository:
    """The exact commit, only if the repository is public and openly licensed."""
    data = _get(client, f"{API}/repos/{owner}/{repo}").json()
    if data.get("private") is not False:
        raise NotAllowed("That repository is not public.")
    licence = (data.get("license") or {}).get("spdx_id")
    if licence not in OPEN_LICENCES:
        if not licence:
            found = "GitHub shows no licence for that repository."
        elif licence == "NOASSERTION":
            found = "GitHub cannot tell which licence that repository uses."
        else:
            found = f"That repository uses the {licence} licence."
        raise NotAllowed(f"{found} Only open-source licences are accepted.")
    full_name = str(data["full_name"])
    ref = ref or str(data["default_branch"])
    commit = _get(
        client,
        f"{API}/repos/{full_name}/commits/{quote(ref, safe='')}",
        accept="application/vnd.github.sha",
    ).text.strip()
    if not COMMIT.fullmatch(commit):
        raise NotAllowed(f"No branch, tag or commit called {ref} was found.")
    return Repository(full_name, commit, ref, licence)


def _get(client: httpx.Client, url: str, accept: str | None = None) -> httpx.Response:
    headers = {"Accept": accept} if accept else {}
    try:
        response = client.get(url, headers=headers, follow_redirects=False)
        # A renamed repository redirects, within the API. Anywhere else is refused.
        if response.is_redirect:
            target = httpx.URL(response.headers["location"])
            if target.scheme != "https" or target.host != "api.github.com":
                raise NotAllowed("GitHub redirected to another site, which is not allowed.")
            response = client.get(target, headers=headers, follow_redirects=False)
    except httpx.HTTPError as error:
        raise Unreachable("GitHub could not be reached. Try again shortly.") from error

    if response.status_code in (403, 429) and (
        response.headers.get("x-ratelimit-remaining") == "0" or "retry-after" in response.headers
    ):
        raise LimitReached(_reset_time(response.headers))
    if response.status_code in (404, 422):
        raise NotAllowed("GitHub has no public repository, branch or commit by that name.")
    if response.status_code != 200:
        raise Unreachable(f"GitHub answered {response.status_code}. Try again shortly.")
    return response


def _reset_time(headers: httpx.Headers) -> datetime:
    now = datetime.now(UTC)
    try:
        if "retry-after" in headers:
            return now + timedelta(seconds=int(headers["retry-after"]))
        return datetime.fromtimestamp(int(headers["x-ratelimit-reset"]), UTC)
    except (KeyError, ValueError):
        return now + timedelta(minutes=10)
