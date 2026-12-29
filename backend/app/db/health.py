import logging

import psycopg

logger = logging.getLogger(__name__)


def database_is_reachable(url: str) -> bool:
    """Open a connection and run SELECT 1. Failures are logged, never raised."""
    try:
        with psycopg.connect(url, connect_timeout=3) as connection:
            connection.execute("SELECT 1")
    except psycopg.Error:
        logger.exception("database health check failed")
        return False
    return True
