"""The scanner app's only public route. The Lab requires every app to have one."""

import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class HealthHandler(BaseHTTPRequestHandler):
    server_version = "trustlens-scanner"
    sys_version = ""
    timeout = 10

    def do_GET(self) -> None:
        if self.path != "/health":
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")


def main() -> None:
    address = ("127.0.0.1", int(os.environ.get("PORT", "8001")))
    with ThreadingHTTPServer(address, HealthHandler) as server:
        server.serve_forever()


if __name__ == "__main__":
    main()
