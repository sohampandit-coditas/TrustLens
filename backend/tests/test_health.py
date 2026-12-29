from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import app


def test_health_is_ok_when_the_database_answers(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "database": "ok"}


def test_health_is_503_when_the_database_is_unreachable(client: TestClient) -> None:
    app.dependency_overrides[get_settings] = lambda: Settings(
        database_url="postgresql:///trustlens?host=/nonexistent"
    )

    response = client.get("/api/v1/health")

    assert response.status_code == 503
    assert response.headers["content-type"] == "application/problem+json"
    assert response.json()["detail"] == "The database cannot be reached."


def test_frontend_is_served_for_client_side_routes(client: TestClient) -> None:
    response = client.get("/some/screen", headers={"accept": "text/html"})

    assert response.status_code == 200
    assert "test shell" in response.text


def test_unknown_api_path_is_not_answered_with_the_frontend(client: TestClient) -> None:
    for accept in ("application/json", "text/html"):
        response = client.get("/api/v1/nope", headers={"accept": accept})

        assert response.status_code == 404, accept
        assert "test shell" not in response.text
