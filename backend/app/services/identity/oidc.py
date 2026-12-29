"""OpenID Connect authorization code flow with PKCE. Potato is the first provider."""

from functools import lru_cache
from typing import Any
from urllib.parse import urlencode

import httpx
import jwt

from app.core.config import Settings
from app.core.security import pkce_challenge
from app.services.identity.provider import Identity, SignInFailed

TIMEOUT = 10


class OidcProvider:
    def __init__(self, name: str, label: str, issuer: str, client_id: str, secret: str) -> None:
        self.name = name
        self.label = label
        self.issuer = issuer.rstrip("/")
        self.client_id = client_id
        self._secret = secret
        self._metadata: dict[str, Any] | None = None

    def authorization_url(self, redirect_uri: str, state: str, nonce: str, verifier: str) -> str:
        query = urlencode(
            {
                "response_type": "code",
                "client_id": self.client_id,
                "redirect_uri": redirect_uri,
                "scope": "openid email profile",
                "state": state,
                "nonce": nonce,
                "code_challenge": pkce_challenge(verifier),
                "code_challenge_method": "S256",
            }
        )
        return f"{self._discover()['authorization_endpoint']}?{query}"

    def exchange(self, code: str, redirect_uri: str, verifier: str, nonce: str) -> Identity:
        """Swap the code for an ID token and accept it only if every check passes."""
        metadata = self._discover()
        try:
            response = httpx.post(
                metadata["token_endpoint"],
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": redirect_uri,
                    "code_verifier": verifier,
                    # In the body: Potato also lists the header form, but does not read it.
                    "client_id": self.client_id,
                    "client_secret": self._secret,
                },
                timeout=TIMEOUT,
            )
            response.raise_for_status()
            id_token = response.json()["id_token"]
            claims = jwt.decode(
                id_token,
                self._signing_key(id_token),
                algorithms=["RS256"],
                audience=self.client_id,
                issuer=metadata["issuer"],
                options={"require": ["exp", "iat", "sub", "aud", "iss"]},
                leeway=30,
            )
        except httpx.HTTPStatusError as error:
            raise SignInFailed(f"token exchange refused: {_refusal(error.response)}") from error
        except (httpx.HTTPError, jwt.PyJWTError, KeyError, ValueError) as error:
            raise SignInFailed(f"token exchange failed: {type(error).__name__}") from error

        if claims.get("nonce") != nonce:
            raise SignInFailed("nonce does not match")
        email = claims.get("email")
        if not isinstance(email, str):
            raise SignInFailed("no email claim")
        return Identity(
            provider=self.name,
            subject=str(claims["sub"]),
            email=email,
            # Only the boolean true counts. The string "false" must not pass.
            email_verified=claims.get("email_verified") is True,
            name=str(claims.get("name") or email.split("@")[0]),
        )

    def _discover(self) -> dict[str, Any]:
        if self._metadata is None:
            metadata = self._get(f"{self.issuer}/.well-known/openid-configuration")
            if str(metadata.get("issuer", "")).rstrip("/") != self.issuer:
                raise SignInFailed("discovery names a different issuer")
            self._metadata = metadata
        return self._metadata

    def _signing_key(self, id_token: str) -> jwt.PyJWK:
        keys = jwt.PyJWKSet.from_dict(self._get(self._discover()["jwks_uri"]))
        key_id = str(jwt.get_unverified_header(id_token).get("kid"))
        return keys[key_id]

    def _get(self, url: str) -> dict[str, Any]:
        try:
            response = httpx.get(url, timeout=TIMEOUT)
            response.raise_for_status()
            return response.json()
        except (httpx.HTTPError, ValueError) as error:
            raise SignInFailed(f"provider unreachable: {type(error).__name__}") from error


def _refusal(response: httpx.Response) -> str:
    """The provider's short error code for the log. Its free text is left out."""
    try:
        code = str(response.json()["error"])
    except (ValueError, KeyError, TypeError):
        code = "no reason given"
    known = code.replace("_", "").isalpha() and len(code) <= 40
    return f"{response.status_code} {code if known else 'unreadable reason'}"


@lru_cache
def _potato(issuer: str, client_id: str, secret: str) -> OidcProvider:
    return OidcProvider("potato", "Coditas", issuer, client_id, secret)


def configured_providers(settings: Settings) -> dict[str, OidcProvider]:
    """A second provider, for people outside Coditas, is another entry here."""
    providers: dict[str, OidcProvider] = {}
    if settings.potato_client_id and settings.potato_client_secret:
        providers["potato"] = _potato(
            settings.potato_issuer,
            settings.potato_client_id,
            settings.potato_client_secret.get_secret_value(),
        )
    return providers
