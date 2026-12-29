import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

# app.main reads its settings on import, so the fake frontend build must exist first.
frontend = Path(tempfile.mkdtemp(prefix="trustlens-frontend-"))
(frontend / "index.html").write_text("<!doctype html><title>test shell</title>")
os.environ["FRONTEND_DIST"] = str(frontend)
os.environ["DATABASE_URL"] = os.environ.get("TEST_DATABASE_URL", "postgresql:///trustlens_test")

from app.main import app  # noqa: E402


@pytest.fixture
def client() -> Iterator[TestClient]:
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
