"""The OpenID flow against the fake provider, invites and the test sign-in guard."""

import logging
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.db.models import AuditLog, Invite, User, UserSession
from tests.fake_oidc import FakeProvider, new_key

from .conftest import BASE_URL, OWNER, invite_token, sign_in


def run_flow(client: TestClient, invite: str | None = None) -> str:
    """Drive the real redirects. Returns where the callback sends the browser."""
    params = {"invite": invite} if invite else {}
    to_provider = client.get("/api/v1/auth/login", params=params, follow_redirects=False)
    assert to_provider.status_code == 302
    back = httpx.get(to_provider.headers["location"], follow_redirects=False)
    landed = client.get(back.headers["location"], follow_redirects=False)
    assert landed.status_code == 302
    return landed.headers["location"].removeprefix(BASE_URL)


def test_an_employee_signs_in(client: TestClient, db: Session) -> None:
    assert run_flow(client) == "/"

    me = client.get("/api/v1/me").json()
    assert (me["email"], me["display_name"], me["role"]) == (
        "asha@coditas.com",
        "Asha Rao",
        "viewer",
    )
    assert db.scalar(select(AuditLog.action)) == "sign_in"


def test_session_cookie_flags(client: TestClient) -> None:
    client.post("/api/v1/auth/test-login", json={"email": OWNER})
    cookies = {c.name: c for c in client.cookies.jar}
    session = cookies["__Host-tl_session"]

    assert session.secure and session.has_nonstandard_attr("HttpOnly")
    assert session.get_nonstandard_attr("SameSite") == "lax"


def test_only_token_hashes_are_stored(client: TestClient, db: Session) -> None:
    run_flow(client)

    stored = db.scalar(select(UserSession.token_hash))
    assert stored != client.cookies["__Host-tl_session"]
    assert stored is not None and len(stored) == 64


@pytest.mark.parametrize(
    "email",
    [
        "asha@gmail.com",
        "asha@coditas.com.evil.example",
        "asha@evil-coditas.com",
        "asha@mail.coditas.com",
        "asha@evil.example@coditas.com",
        "@coditas.com",
        "asha@coditas.co",
    ],
)
def test_other_addresses_are_refused(
    client: TestClient, provider: FakeProvider, db: Session, email: str
) -> None:
    provider.claims["email"] = email

    assert run_flow(client) == "/sign-in?error=domain"
    assert client.get("/api/v1/me").status_code == 401
    assert db.scalar(select(User)) is None
    assert db.scalar(select(AuditLog.action)) == "sign_in_refused:domain"


def test_the_domain_check_ignores_case(client: TestClient, provider: FakeProvider) -> None:
    provider.claims["email"] = "Asha@CODITAS.com"

    assert run_flow(client) == "/"
    assert client.get("/api/v1/me").json()["email"] == "asha@coditas.com"


@pytest.mark.parametrize("value", [False, "true", "false", 1, None])
def test_only_a_verified_address_is_accepted(
    client: TestClient, provider: FakeProvider, value: Any
) -> None:
    provider.claims["email_verified"] = value

    assert run_flow(client) == "/sign-in?error=unverified"


@pytest.mark.parametrize(
    "claims",
    [
        {"aud": "another-app"},
        {"iss": "https://evil.example"},
        {"exp": 1},
        {"nonce": "replayed"},
        {"email": None},
    ],
)
def test_a_bad_id_token_is_refused(
    client: TestClient, provider: FakeProvider, claims: dict[str, Any]
) -> None:
    provider.claims |= claims

    assert run_flow(client) == "/sign-in?error=failed"
    assert client.get("/api/v1/me").status_code == 401


def test_a_token_signed_with_another_key_is_refused(
    client: TestClient, provider: FakeProvider
) -> None:
    provider.signing_key = new_key()

    assert run_flow(client) == "/sign-in?error=failed"


def test_the_callback_needs_the_state_this_browser_started(
    client: TestClient, new_client: Callable[[], TestClient]
) -> None:
    to_provider = client.get("/api/v1/auth/login", follow_redirects=False)
    back = httpx.get(to_provider.headers["location"], follow_redirects=False)
    callback = back.headers["location"]

    # Another browser, then the right browser with a changed state.
    for browser, url in (
        (new_client(), callback),
        (client, callback.replace("state=", "state=x")),
    ):
        landed = browser.get(url, follow_redirects=False)
        assert landed.headers["location"].endswith("/sign-in?error=failed")


def test_the_login_request_uses_pkce_state_and_nonce(client: TestClient) -> None:
    location = client.get("/api/v1/auth/login", follow_redirects=False).headers["location"]
    query = parse_qs(urlsplit(location).query)

    assert query["code_challenge_method"] == ["S256"]
    assert query["redirect_uri"] == [f"{BASE_URL}/api/v1/auth/callback"]
    assert {"state", "nonce", "code_challenge"} <= set(query)


def test_an_unreachable_provider_is_reported(client: TestClient, settings: Settings) -> None:
    settings.potato_issuer = "http://127.0.0.1:1"

    response = client.get("/api/v1/auth/login", follow_redirects=False)

    assert response.headers["location"].endswith("/sign-in?error=unavailable")


def test_a_reissued_address_does_not_inherit_the_account(
    client: TestClient, new_client: Callable[[], TestClient], provider: FakeProvider
) -> None:
    run_flow(client)
    provider.claims["sub"] = "potato-2"

    assert run_flow(new_client()) == "/sign-in?error=account"


def test_a_disabled_user_loses_access(client: TestClient, db: Session) -> None:
    run_flow(client)
    db.execute(update(User).values(status="disabled"))
    db.commit()

    assert client.get("/api/v1/me").status_code == 401
    assert run_flow(client) == "/sign-in?error=disabled"


def test_an_expired_session_is_refused(client: TestClient, db: Session) -> None:
    run_flow(client)
    db.execute(update(UserSession).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    db.commit()

    assert client.get("/api/v1/me").status_code == 401


def test_an_invite_makes_a_member(client: TestClient, owner: TestClient) -> None:
    token = invite_token(owner, "asha@coditas.com")

    assert run_flow(client, token) == "/"
    assert client.get("/api/v1/me").json()["features"]["add_codebase"] is True
    assert owner.get("/api/v1/invites").json()["items"][0]["state"] == "accepted"


def test_an_invite_works_once(
    client: TestClient, owner: TestClient, new_client: Callable[[], TestClient]
) -> None:
    token = invite_token(owner, "asha@coditas.com")
    run_flow(client, token)

    assert run_flow(new_client(), token) == "/sign-in?error=invite"


def test_an_invite_is_tied_to_its_address(client: TestClient, owner: TestClient) -> None:
    token = invite_token(owner, "someone-else@coditas.com")

    assert run_flow(client, token) == "/sign-in?error=invite"
    assert client.get("/api/v1/me").status_code == 401


def test_an_expired_or_replaced_invite_is_refused(
    client: TestClient, owner: TestClient, db: Session
) -> None:
    first = invite_token(owner, "asha@coditas.com")
    second = invite_token(owner, "asha@coditas.com")
    assert run_flow(client, first) == "/sign-in?error=invite"

    db.execute(update(Invite).values(expires_at=datetime.now(UTC) - timedelta(seconds=1)))
    db.commit()
    assert run_flow(client, second) == "/sign-in?error=invite"


def test_the_owner_cannot_invite_outsiders_or_members(
    owner: TestClient, member: TestClient
) -> None:
    outsider = owner.post("/api/v1/invites", json={"email": "x@gmail.com"})
    again = owner.post("/api/v1/invites", json={"email": "member@coditas.com"})

    assert (outsider.status_code, again.status_code) == (422, 409)


@pytest.mark.parametrize(
    "public_url", ["https://trustlens.coditas.net", "http://localhost.evil.example"]
)
def test_test_sign_in_cannot_be_enabled_for_a_public_address(public_url: str) -> None:
    with pytest.raises(ValidationError, match="local PUBLIC_URL"):
        Settings(public_url=public_url, test_sign_in=True)


@pytest.mark.parametrize("variable", ["LAB_APP_NAME", "LAB_URL", "LAB_ENV"])
def test_test_sign_in_cannot_be_enabled_on_the_lab(
    monkeypatch: pytest.MonkeyPatch, variable: str
) -> None:
    monkeypatch.setenv(variable, "trustlens")

    with pytest.raises(ValidationError, match="Coditas Lab"):
        Settings(test_sign_in=True)


def test_test_sign_in_is_off_by_default() -> None:
    assert Settings().test_sign_in is False


@pytest.mark.parametrize(
    ("url", "address", "headers"),
    [
        ("https://trustlens.coditas.net", "127.0.0.1", {}),
        ("https://localhost", "203.0.113.9", {}),
        ("https://localhost", "127.0.0.1", {"cf-connecting-ip": "203.0.113.9"}),
    ],
)
def test_test_sign_in_answers_only_this_machine(
    new_client: Callable[[], TestClient], url: str, address: str, headers: dict[str, str]
) -> None:
    new_client()  # installs the settings override
    from app.main import app

    with TestClient(app, base_url=url, client=(address, 1)) as remote:
        response = remote.post("/api/v1/auth/test-login", json={"email": OWNER}, headers=headers)

        assert response.status_code == 404
        options = remote.get("/api/v1/auth/options", headers=headers)
        assert options.json()["test_sign_in"] is False


def test_test_sign_in_still_applies_the_domain_rule(client: TestClient) -> None:
    response = client.post("/api/v1/auth/test-login", json={"email": "x@gmail.com"})

    assert response.status_code == 403


def test_no_token_or_code_reaches_the_logs(
    client: TestClient, owner: TestClient, caplog: pytest.LogCaptureFixture
) -> None:
    logger = logging.getLogger("app")
    logger.addHandler(caplog.handler)
    try:
        token = invite_token(owner, "asha@coditas.com")
        run_flow(client, token)
    finally:
        logger.removeHandler(caplog.handler)

    written = " ".join(str(record.__dict__) for record in caplog.records)
    assert "/api/v1/auth/callback" in written
    for secret in (token, "code=", client.cookies["__Host-tl_session"]):
        assert secret not in written


def test_signing_in_again_keeps_one_account(client: TestClient, db: Session) -> None:
    sign_in(client, OWNER)
    sign_in(client, OWNER)

    assert len(db.scalars(select(User)).all()) == 1
