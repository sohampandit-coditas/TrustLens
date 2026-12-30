"""The worker: turns scanner results into reports. usage: python -m app.worker"""

import logging
import time

import httpx
import psycopg
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import get_engine
from app.models.setup import gateway
from app.services import pipeline
from app.services.checking import Checker
from app.services.storage import Storage

logger = logging.getLogger("trustlens.worker")


def main() -> None:
    settings = get_settings()
    configure_logging(settings.log_level)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    storage = Storage(settings.data_dir)
    with (
        httpx.Client(base_url=settings.osv_url, timeout=15) as osv,
        httpx.Client(base_url=settings.model_url) as model,
    ):
        checker = Checker(gateway(settings, model), settings.database_url)
        while True:
            try:
                checker.prepare()
                with Session(get_engine()) as session:
                    busy = pipeline.run_once(session, storage, osv, checker)
            except (OperationalError, psycopg.OperationalError) as error:
                logger.warning("database not reachable: %s", error)
                busy = False
            if not busy:
                time.sleep(0.5)


if __name__ == "__main__":
    main()
