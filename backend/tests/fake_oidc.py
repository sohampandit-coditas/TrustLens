"""A small OpenID provider on a real local port, standing in for Potato."""

import json
import secrets
import time
from dataclasses import dataclass, field
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlencode, urlsplit

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from jwt.algorithms import RSAAlgorithm

from app.core.security import pkce_challenge

CLIENT_ID = "trustlens-test"
CLIENT_SECRET = "fake-client-secret"


def new_key() -> rsa.RSAPrivateKey:
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)


@dataclass
class FakeProvider:
    issuer: str = ""
    # What the next sign-in claims. Tests overwrite entries to misbehave.
    claims: dict[str, Any] = field(default_factory=dict)
    key: rsa.RSAPrivateKey = field(default_factory=new_key)
    signing_key: rsa.RSAPrivateKey | None = None
    codes: dict[str, dict[str, str]] = field(default_factory=dict)

    def reset(self) -> None:
        self.claims = {
            "sub": "potato-1",
            "email": "asha@coditas.com",
            "email_verified": True,
            "name": "Asha Rao",
        }
        self.signing_key = None

    def id_token(self, nonce: str) -> str:
        now = int(time.time())
        claims = {"iss": self.issuer, "aud": CLIENT_ID, "iat": now, "exp": now + 60}
        claims |= {"nonce": nonce} | self.claims
        return jwt.encode(
            claims, self.signing_key or self.key, algorithm="RS256", headers={"kid": "k1"}
        )

    def jwks(self) -> dict[str, Any]:
        public = json.loads(RSAAlgorithm.to_jwk(self.key.public_key()))
        return {"keys": [public | {"kid": "k1", "alg": "RS256", "use": "sig"}]}


def handler_for(provider: FakeProvider) -> type[BaseHTTPRequestHandler]:
    class Handler(BaseHTTPRequestHandler):
        def log_message(self, format: str, *args: Any) -> None:
            pass

        def reply(self, status: int, body: dict[str, Any]) -> None:
            data = json.dumps(body).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def do_GET(self) -> None:
            url = urlsplit(self.path)
            issuer = provider.issuer
            if url.path == "/.well-known/openid-configuration":
                self.reply(
                    200,
                    {
                        "issuer": issuer,
                        "authorization_endpoint": f"{issuer}/auth",
                        "token_endpoint": f"{issuer}/token",
                        "jwks_uri": f"{issuer}/jwks",
                    },
                )
            elif url.path == "/jwks":
                self.reply(200, provider.jwks())
            elif url.path == "/auth":
                query = {key: values[0] for key, values in parse_qs(url.query).items()}
                code = secrets.token_urlsafe(8)
                provider.codes[code] = query
                back = urlencode({"code": code, "state": query["state"]})
                self.send_response(302)
                self.send_header("Location", f"{query['redirect_uri']}?{back}")
                self.end_headers()
            else:
                self.reply(404, {})

        def do_POST(self) -> None:
            length = int(self.headers["Content-Length"])
            form = {k: v[0] for k, v in parse_qs(self.rfile.read(length).decode()).items()}
            granted = provider.codes.pop(form.get("code", ""), None)
            # Like Potato, which reads the client's details from the body and ignores the header.
            if (form.get("client_id"), form.get("client_secret")) != (CLIENT_ID, CLIENT_SECRET):
                self.reply(401, {"error": "invalid_client"})
                return
            if (
                granted is None
                or pkce_challenge(form["code_verifier"]) != granted["code_challenge"]
                or form["redirect_uri"] != granted["redirect_uri"]
            ):
                self.reply(400, {"error": "invalid_grant"})
                return
            self.reply(200, {"id_token": provider.id_token(granted["nonce"])})

    return Handler


def serve(provider: FakeProvider) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_for(provider))
    provider.issuer = f"http://127.0.0.1:{server.server_port}"
    return server
