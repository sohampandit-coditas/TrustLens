"""Every route, against every kind of caller."""

import re
import uuid
from collections.abc import Callable

import pytest
from fastapi.testclient import TestClient

from app.core.security import CSRF_HEADER
from app.main import app

from .conftest import sign_in

SOME_ID = str(uuid.uuid4())

# Who each route is for. A new route fails test_every_route_is_listed until it is added here.
ACCESS = {
    ("get", "/api/v1/health"): "public",
    ("get", "/api/v1/auth/options"): "public",
    ("get", "/api/v1/auth/login"): "public",
    ("get", "/api/v1/auth/callback"): "public",
    ("post", "/api/v1/auth/test-login"): "public",
    ("post", "/api/v1/auth/logout"): "user",
    ("get", "/api/v1/me"): "user",
    ("get", "/api/v1/projects"): "member",
    ("post", "/api/v1/projects"): "member",
    ("get", "/api/v1/projects/{project_id}"): "member",
    ("patch", "/api/v1/projects/{project_id}"): "member",
    ("delete", "/api/v1/projects/{project_id}"): "member",
    ("get", "/api/v1/scanner"): "member",
    ("get", "/api/v1/projects/{project_id}/codebases"): "member",
    ("post", "/api/v1/projects/{project_id}/codebases"): "member",
    ("post", "/api/v1/codebases/{codebase_id}/investigations"): "member",
    ("get", "/api/v1/investigations/{investigation_id}"): "member",
    ("post", "/api/v1/investigations/{investigation_id}/cancel"): "member",
    ("post", "/api/v1/checks"): "member",
    ("get", "/api/v1/checks"): "member",
    ("get", "/api/v1/checks/{investigation_id}"): "member",
    ("get", "/api/v1/investigations/{investigation_id}/report"): "member",
    ("get", "/api/v1/talk"): "member",
    ("post", "/api/v1/talk/ask"): "member",
    ("get", "/api/v1/investigations/{investigation_id}/talk"): "member",
    ("post", "/api/v1/investigations/{investigation_id}/ask"): "member",
    ("get", "/api/v1/invites"): "owner",
    ("post", "/api/v1/invites"): "owner",
}

PROTECTED = [route for route, level in ACCESS.items() if level != "public"]
UNSAFE = [route for route in PROTECTED if route[0] != "get"]


def call(client: TestClient, method: str, path: str, **kwargs):
    body = {"name": "x", "email": "new@coditas.com"} if method in ("post", "patch") else None
    url = re.sub(r"\{\w+_id\}", SOME_ID, path)
    return client.request(method.upper(), url, json=body, **kwargs)


def test_every_route_is_listed() -> None:
    routes = {
        (method, path)
        for path, operations in app.openapi()["paths"].items()
        for method in operations
    }
    assert routes == set(ACCESS)


@pytest.mark.parametrize(("method", "path"), PROTECTED)
def test_signed_out_callers_get_401(client: TestClient, method: str, path: str) -> None:
    response = call(client, method, path)

    assert response.status_code == 401
    assert response.headers["content-type"] == "application/problem+json"


@pytest.mark.parametrize(
    ("method", "path"), [route for route, level in ACCESS.items() if level == "member"]
)
def test_any_employee_may_check_code(viewer: TestClient, method: str, path: str) -> None:
    assert call(viewer, method, path).status_code != 403


@pytest.mark.parametrize(
    ("method", "path"), [route for route, level in ACCESS.items() if level == "owner"]
)
def test_only_the_owner_can_use_owner_routes(
    member: TestClient, viewer: TestClient, method: str, path: str
) -> None:
    assert call(member, method, path).status_code == 403
    assert call(viewer, method, path).status_code == 403


@pytest.mark.parametrize(("method", "path"), UNSAFE)
def test_unsafe_requests_need_the_csrf_token(owner: TestClient, method: str, path: str) -> None:
    for header in ({CSRF_HEADER: ""}, {CSRF_HEADER: "wrong"}):
        assert call(owner, method, path, headers=header).status_code == 403


@pytest.mark.parametrize(("method", "path"), [route for route in ACCESS if route[0] != "get"])
def test_cross_origin_writes_are_refused(owner: TestClient, method: str, path: str) -> None:
    response = call(owner, method, path, headers={"Origin": "https://evil.coditas.net"})

    assert response.status_code == 403
    assert response.json()["detail"] == "Cross-origin request refused."


def test_the_viewer_can_read_their_own_account(viewer: TestClient) -> None:
    body = viewer.get("/api/v1/me").json()

    features = {"add_codebase": True, "invite": False, "intake": "github"}
    assert (body["role"], body["features"]) == ("viewer", features)


@pytest.mark.parametrize("method", ["get", "patch", "delete"])
def test_nobody_else_can_touch_a_project(
    member: TestClient,
    owner: TestClient,
    new_client: Callable[[], TestClient],
    method: str,
) -> None:
    project = member.post("/api/v1/projects", json={"name": "Payments"}).json()
    path = f"/api/v1/projects/{project['id']}"
    other = sign_in(
        new_client(),
        "other@coditas.com",
        owner.post("/api/v1/invites", json={"email": "other@coditas.com"})
        .json()["link"]
        .split("invite=")[1],
    )

    for stranger in (other, owner):
        response = stranger.request(method.upper(), path, json={"name": "mine now"})
        assert response.status_code == 404
        assert project["id"] not in [
            p["id"] for p in stranger.get("/api/v1/projects").json()["items"]
        ]
    assert member.get(path).json()["name"] == "Payments"


def test_a_member_manages_their_own_projects(member: TestClient) -> None:
    created = member.post("/api/v1/projects", json={"name": "  Payments  "})
    path = f"/api/v1/projects/{created.json()['id']}"

    assert (created.status_code, created.json()["name"]) == (201, "Payments")
    assert member.patch(path, json={"name": "Billing"}).json()["name"] == "Billing"
    assert member.delete(path).status_code == 204
    assert member.get(path).status_code == 404


@pytest.mark.parametrize("name", ["", "   ", "x" * 121])
def test_bad_project_names_are_refused(member: TestClient, name: str) -> None:
    assert member.post("/api/v1/projects", json={"name": name}).status_code == 422


def test_projects_page_newest_first_without_gaps(member: TestClient) -> None:
    for number in range(5):
        member.post("/api/v1/projects", json={"name": f"p{number}"})

    names, cursor = [], None
    while True:
        params = {"limit": 2} | ({"cursor": cursor} if cursor else {})
        page = member.get("/api/v1/projects", params=params).json()
        names += [item["name"] for item in page["items"]]
        cursor = page["next_cursor"]
        if not cursor:
            break

    assert names == ["p4", "p3", "p2", "p1", "p0"]
    assert member.get("/api/v1/projects", params={"cursor": "junk"}).status_code == 422


def test_sign_out_ends_the_session(owner: TestClient) -> None:
    token = owner.cookies["__Host-tl_session"]

    assert owner.post("/api/v1/auth/logout").status_code == 204
    owner.cookies.set("__Host-tl_session", token)
    assert owner.get("/api/v1/me").status_code == 401


def test_security_headers_are_sent(client: TestClient) -> None:
    headers = client.get("/api/v1/health").headers

    assert "default-src 'self'" in headers["content-security-policy"]
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["cache-control"] == "no-store"
