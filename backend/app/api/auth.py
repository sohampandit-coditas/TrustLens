"""Sign-in and sign-out."""

import hmac
import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field

from app.api.deps import LoginDep, SessionDep, SettingsDep, client_ip_hash
from app.api.me import Me, describe
from app.core.config import LOOPBACK_HOSTS, Settings
from app.core.security import (
    CSRF_COOKIE,
    LOGIN_COOKIE,
    LOGIN_MINUTES,
    SESSION_COOKIE,
    new_token,
    read_login_state,
    sign_login_state,
)
from app.db.models import User
from app.domain.access import normalise_email
from app.services import accounts, audit
from app.services.identity.oidc import configured_providers
from app.services.identity.provider import Identity, SignInFailed

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["auth"])

IpHashDep = Annotated[str, Depends(client_ip_hash)]
Token = Annotated[str | None, Query(max_length=100)]


class Provider(BaseModel):
    name: str
    label: str


class SignInOptions(BaseModel):
    providers: list[Provider]
    test_sign_in: bool


class TestSignIn(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    invite: str | None = Field(default=None, max_length=100)


def callback_url(settings: Settings) -> str:
    return f"{settings.public_url}/api/v1/auth/callback"


def test_sign_in_allowed(request: Request, settings: Settings) -> bool:
    """Off unless configured, and then only for requests made on this machine."""
    return (
        settings.test_sign_in
        and request.url.hostname in LOOPBACK_HOSTS
        and request.client is not None
        and request.client.host in LOOPBACK_HOSTS
        and "cf-connecting-ip" not in request.headers
    )


def open_session(
    response: Response, session: SessionDep, user: User, settings: Settings
) -> None:
    """Commit a new session and hand the browser its two cookies."""
    token, csrf = accounts.start_session(session, user, settings.session_hours)
    session.commit()
    max_age = settings.session_hours * 3600
    response.set_cookie(
        SESSION_COOKIE, token, max_age=max_age, secure=True, httponly=True, samesite="lax"
    )
    # Readable by the app, which sends it back in a header on unsafe requests.
    response.set_cookie(CSRF_COOKIE, csrf, max_age=max_age, secure=True, samesite="lax")


def sign_in_or_refuse(
    session: SessionDep,
    identity: Identity,
    settings: Settings,
    ip_hash: str,
    invite: str | None,
) -> User:
    try:
        return accounts.sign_in(session, identity, settings.owner_emails, ip_hash, invite)
    except accounts.AccessRefused as refusal:
        session.rollback()
        audit.record(session, f"sign_in_refused:{refusal.code}", identity.provider, ip_hash)
        session.commit()
        logger.warning("sign-in refused", extra={"reason": refusal.code})
        raise


@router.get("/options")
def sign_in_options(request: Request, settings: SettingsDep) -> SignInOptions:
    return SignInOptions(
        providers=[
            Provider(name=provider.name, label=provider.label)
            for provider in configured_providers(settings).values()
        ],
        test_sign_in=test_sign_in_allowed(request, settings),
    )


@router.get("/login", status_code=302, response_class=RedirectResponse)
def login(
    settings: SettingsDep, provider: str = "potato", invite: Token = None
) -> RedirectResponse:
    chosen = configured_providers(settings).get(provider)
    if chosen is None:
        raise HTTPException(404, "That sign-in provider is not configured.")
    attempt = {
        "provider": provider,
        "state": new_token(),
        "nonce": new_token(),
        "verifier": new_token() + new_token(),
        "invite": invite or "",
    }
    try:
        url = chosen.authorization_url(
            callback_url(settings), attempt["state"], attempt["nonce"], attempt["verifier"]
        )
    except SignInFailed as error:
        logger.warning("sign-in unavailable", extra={"reason": str(error)})
        return RedirectResponse(f"{settings.public_url}/sign-in?error=unavailable", 302)
    response = RedirectResponse(url, 302)
    signed = sign_login_state(attempt, settings.session_secret.get_secret_value())
    response.set_cookie(
        LOGIN_COOKIE,
        signed,
        max_age=LOGIN_MINUTES * 60,
        secure=True,
        httponly=True,
        samesite="lax",
    )
    return response


@router.get("/callback", status_code=302, response_class=RedirectResponse)
def callback(
    request: Request,
    session: SessionDep,
    settings: SettingsDep,
    ip_hash: IpHashDep,
    code: Annotated[str | None, Query(max_length=2048)] = None,
    state: Token = None,
) -> RedirectResponse:
    def back_to_sign_in(reason: str) -> RedirectResponse:
        response = RedirectResponse(f"{settings.public_url}/sign-in?error={reason}", 302)
        response.delete_cookie(LOGIN_COOKIE, secure=True)
        return response

    cookie = request.cookies.get(LOGIN_COOKIE, "")
    attempt = read_login_state(cookie, settings.session_secret.get_secret_value())
    if not (attempt and code and state and hmac.compare_digest(state, attempt["state"])):
        return back_to_sign_in("failed")
    provider = configured_providers(settings).get(attempt["provider"])
    if provider is None:
        return back_to_sign_in("failed")

    try:
        identity = provider.exchange(
            code, callback_url(settings), attempt["verifier"], attempt["nonce"]
        )
        user = sign_in_or_refuse(session, identity, settings, ip_hash, attempt["invite"] or None)
    except SignInFailed as error:
        logger.warning("sign-in failed", extra={"reason": str(error)})
        return back_to_sign_in("failed")
    except accounts.AccessRefused as refusal:
        return back_to_sign_in(refusal.code)

    response = RedirectResponse(f"{settings.public_url}/", 302)
    response.delete_cookie(LOGIN_COOKIE, secure=True)
    open_session(response, session, user, settings)
    return response


@router.post("/test-login")
def test_login(
    body: TestSignIn,
    request: Request,
    response: Response,
    session: SessionDep,
    settings: SettingsDep,
    ip_hash: IpHashDep,
) -> Me:
    if not test_sign_in_allowed(request, settings):
        raise HTTPException(404, "Not Found")
    email = normalise_email(body.email)
    identity = Identity("test", email, email, True, email.split("@")[0])
    try:
        user = sign_in_or_refuse(session, identity, settings, ip_hash, body.invite)
    except accounts.AccessRefused as refusal:
        raise HTTPException(403, refusal.code) from refusal
    open_session(response, session, user, settings)
    return describe(user)


@router.post("/logout", status_code=204)
def logout(response: Response, login: LoginDep, session: SessionDep, ip_hash: IpHashDep) -> None:
    audit.record(session, "sign_out", "session", ip_hash, login.user_id)
    session.delete(login)
    session.commit()
    response.delete_cookie(SESSION_COOKIE, secure=True)
    response.delete_cookie(CSRF_COOKIE, secure=True)
