from collections.abc import Iterator
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from threading import Thread

import pytest

from runner.health import HealthHandler


@pytest.fixture
def connection() -> Iterator[HTTPConnection]:
    with ThreadingHTTPServer(("127.0.0.1", 0), HealthHandler) as server:
        thread = Thread(target=server.serve_forever)
        thread.start()
        client = HTTPConnection("127.0.0.1", server.server_port, timeout=5)
        yield client
        client.close()
        server.shutdown()
        thread.join()


def test_health_answers_ok(connection: HTTPConnection) -> None:
    connection.request("GET", "/health")
    response = connection.getresponse()

    assert (response.status, response.read()) == (200, b"ok")


def test_every_other_path_is_404(connection: HTTPConnection) -> None:
    connection.request("GET", "/")

    assert connection.getresponse().status == 404
