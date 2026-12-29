"""One JSON object per line, so logs can be searched by field."""

import json
import logging
from datetime import UTC, datetime

# Fields a caller may attach with `extra=`. Anything else is not written.
EXTRA_FIELDS = ("request_id", "method", "path", "status", "duration_ms", "reason", "user_id")


class JsonFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        entry |= {key: record.__dict__[key] for key in EXTRA_FIELDS if key in record.__dict__}
        if record.exc_info:
            entry["exception"] = self.formatException(record.exc_info)
        return json.dumps(entry, default=str)


def configure_logging(level: str) -> None:
    handler = logging.StreamHandler()
    handler.setFormatter(JsonFormatter())
    app_logger = logging.getLogger("app")
    app_logger.handlers = [handler]
    app_logger.setLevel(level.upper())
    # httpx logs full URLs, which can carry sign-in codes.
    logging.getLogger("httpx").setLevel(logging.WARNING)
