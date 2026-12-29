from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect

from app.db.base import Base
from app.db.session import get_engine

from .conftest import alembic_config


def table_names() -> set[str]:
    return set(inspect(get_engine()).get_table_names())


def test_migrations_go_down_and_up_again() -> None:
    command.downgrade(alembic_config(), "base")
    assert table_names() == {"alembic_version"}

    command.upgrade(alembic_config(), "head")
    assert table_names() == {"alembic_version", *Base.metadata.tables}


def test_migrations_match_the_models() -> None:
    with get_engine().connect() as connection:
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)

    assert differences == []
