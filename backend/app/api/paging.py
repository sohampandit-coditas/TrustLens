"""Newest-first cursor paging. The cursor is the last row's time and id."""

import uuid
from base64 import urlsafe_b64decode, urlsafe_b64encode
from collections.abc import Sequence
from datetime import datetime
from typing import Annotated

from fastapi import HTTPException, Query
from pydantic import BaseModel
from sqlalchemy import Select, tuple_
from sqlalchemy.orm import Session

from app.db.base import Record


class Page[T](BaseModel):
    items: list[T]
    next_cursor: str | None = None


Limit = Annotated[int, Query(ge=1, le=100)]


def encode_cursor(row: Record) -> str:
    return urlsafe_b64encode(f"{row.created_at.isoformat()}|{row.id}".encode()).decode()


def decode_cursor(cursor: str) -> tuple[datetime, uuid.UUID]:
    try:
        created_at, _, row_id = urlsafe_b64decode(cursor).decode().partition("|")
        return datetime.fromisoformat(created_at), uuid.UUID(row_id)
    except ValueError as error:
        raise HTTPException(422, "Bad cursor.") from error


def read_page[R: Record](
    session: Session, query: Select[R], table: type[R], cursor: str | None, limit: int
) -> tuple[Sequence[R], str | None]:
    if cursor:
        query = query.where(tuple_(table.created_at, table.id) < decode_cursor(cursor))
    query = query.order_by(table.created_at.desc(), table.id.desc()).limit(limit + 1)
    rows = session.scalars(query).all()
    if len(rows) <= limit:
        return rows, None
    return rows[:limit], encode_cursor(rows[limit - 1])
