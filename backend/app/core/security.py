"""Session tokens, keyed hashes and the signed cookie that carries a sign-in in progress."""

import hashlib
import hmac
import secrets
from base64 import urlsafe_b64encode
from datetime import UTC, datetime, timedelta

import jwt

# The __Host- prefix stops sibling apps on *.coditas.net from setting these cookies.
SESSION_COOKIE = "__Host-tl_session"
LOGIN_COOKIE = "__Host-tl_login"
CSRF_COOKIE = "__Host-XSRF-TOKEN"
CSRF_HEADER = "X-XSRF-TOKEN"

LOGIN_MINUTES = 10


def new_token() -> str:
    return secrets.token_urlsafe(32)


def digest(token: str) -> str:
    """Tokens are stored only as hashes, so a leaked table cannot be replayed."""
    return hashlib.sha256(token.encode()).hexdigest()


def keyed_digest(value: str, secret: str) -> str:
    return hmac.new(secret.encode(), value.encode(), hashlib.sha256).hexdigest()


def pkce_challenge(verifier: str) -> str:
    return urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def sign_login_state(claims: dict[str, str], secret: str) -> str:
    expires = datetime.now(UTC) + timedelta(minutes=LOGIN_MINUTES)
    return jwt.encode({**claims, "exp": expires}, secret, algorithm="HS256")


def read_login_state(token: str, secret: str) -> dict[str, str] | None:
    try:
        return jwt.decode(token, secret, algorithms=["HS256"], options={"require": ["exp"]})
    except jwt.InvalidTokenError:
        return None
