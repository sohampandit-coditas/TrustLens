import os
import tempfile
from collections.abc import Callable, Iterator
from pathlib import Path
from threading import Thread

import pytest
from fastapi.testclient import TestClient

# app.main reads its settings on import, so these must be set first.
frontend = Path(tempfile.mkdtemp(prefix="trustlens-frontend-"))
(frontend / "index.html").write_text("<!doctype html><title>test shell</title>")
os.environ["FRONTEND_DIST"] = str(frontend)
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql:///trustlens_test")

from alembic import command  # noqa: E402
from alembic.config import Config  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.core.config import BACKEND_DIR, Settings, get_settings  # noqa: E402
from app.core.security import CSRF_COOKIE, CSRF_HEADER  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import get_engine  # noqa: E402
from app.main import app  # noqa: E402
from tests.fake_oidc import CLIENT_ID, CLIENT_SECRET, FakeProvider, serve  # noqa: E402

BASE_URL = "https://localhost"
OWNER = "owner@coditas.com"


def alembic_config() -> Config:
    return Config(BACKEND_DIR / "alembic.ini")


@pytest.fixture(scope="session", autouse=True)
def schema() -> None:
    command.downgrade(alembic_config(), "base")
    command.upgrade(alembic_config(), "head")


@pytest.fixture(autouse=True)
def empty_tables(schema: None) -> None:
    tables = ", ".join(Base.metadata.tables)
    with get_engine().begin() as connection:
        connection.execute(text(f"TRUNCATE {tables} CASCADE"))


@pytest.fixture
def db() -> Iterator[Session]:
    with Session(get_engine()) as session:
        yield session


@pytest.fixture(scope="session")
def provider_server() -> Iterator[FakeProvider]:
    provider = FakeProvider()
    with serve(provider) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        yield provider
        server.shutdown()
        thread.join()


@pytest.fixture
def provider(provider_server: FakeProvider) -> FakeProvider:
    provider_server.reset()
    return provider_server


@pytest.fixture
def settings(provider: FakeProvider) -> Settings:
    return Settings(
        public_url=BASE_URL,
        owner_emails=[OWNER],
        session_secret="test-secret-that-is-long-enough-for-hs256",
        potato_issuer=provider.issuer,
        potato_client_id=CLIENT_ID,
        potato_client_secret=CLIENT_SECRET,
        test_sign_in=True,
    )


@pytest.fixture
def new_client(settings: Settings) -> Iterator[Callable[[], TestClient]]:
    """Each client is a separate browser with its own cookies."""
    app.dependency_overrides[get_settings] = lambda: settings
    clients: list[TestClient] = []

    def make() -> TestClient:
        client = TestClient(app, base_url=BASE_URL, client=("127.0.0.1", 50000))
        clients.append(client)
        return client

    yield make
    for client in clients:
        client.close()
    app.dependency_overrides.clear()


@pytest.fixture
def client(new_client: Callable[[], TestClient]) -> TestClient:
    return new_client()


def sign_in(client: TestClient, email: str, invite: str | None = None) -> TestClient:
    """Test sign-in, then send the CSRF header on every later request, as the app does."""
    response = client.post("/api/v1/auth/test-login", json={"email": email, "invite": invite})
    assert response.status_code == 200, response.text
    client.headers[CSRF_HEADER] = client.cookies[CSRF_COOKIE]
    return client


@pytest.fixture
def owner(new_client: Callable[[], TestClient]) -> TestClient:
    return sign_in(new_client(), OWNER)


@pytest.fixture
def viewer(new_client: Callable[[], TestClient]) -> TestClient:
    return sign_in(new_client(), "viewer@coditas.com")


def invite_token(owner: TestClient, email: str) -> str:
    response = owner.post("/api/v1/invites", json={"email": email})
    assert response.status_code == 201, response.text
    return response.json()["link"].split("invite=")[1]


@pytest.fixture
def member(new_client: Callable[[], TestClient], owner: TestClient) -> TestClient:
    token = invite_token(owner, "member@coditas.com")
    return sign_in(new_client(), "member@coditas.com", token)
