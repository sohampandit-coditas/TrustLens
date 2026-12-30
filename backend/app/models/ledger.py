"""Every request is written down before it is sent, so a limit cannot be passed.

Rows are shared through the database: two workers, or one that restarted, count the same requests.
"""

import time
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import Engine, func, select, text
from sqlalchemy.orm import Session

from app.db.models import ModelCall

#: Gemini's daily allowance starts again at midnight here.
PROVIDER_DAY = ZoneInfo("America/Los_Angeles")
MINUTE = timedelta(seconds=60)


@dataclass(frozen=True)
class Limits:
    requests_per_minute: int
    tokens_per_minute: int
    requests_per_day: int


class Spent(Exception):
    """No room for this request. The message is shown to the user."""


class Ledger:
    def __init__(
        self,
        engine: Engine,
        limits: Limits,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self.engine = engine
        self.limits = limits
        self.now = now
        self.sleep = sleep

    def reserve(
        self,
        model: str,
        tokens: int,
        wait: float,
        investigation_id: uuid.UUID | None = None,
    ) -> uuid.UUID:
        """Count one request. Waits up to `wait` seconds for the minute to clear."""
        if tokens > self.limits.tokens_per_minute:
            raise Spent("the question was too large for the model's limit per minute.")
        waited = 0.0
        while True:
            with Session(self.engine) as session:
                # One at a time per model, until the row below is committed.
                session.execute(
                    text("SELECT pg_advisory_xact_lock(hashtext(:model))"), {"model": model}
                )
                now = self.now()
                pause = self._pause(session, model, tokens, now)
                if pause is None:
                    call = ModelCall(
                        id=uuid.uuid4(),
                        model=model,
                        sent_at=now,
                        tokens=tokens,
                        outcome="sent",
                        investigation_id=investigation_id,
                    )
                    session.add(call)
                    session.commit()
                    return call.id
            if waited + pause > wait:
                raise Spent("the model's limit per minute stayed full.")
            self.sleep(pause)
            waited += pause

    def _pause(self, session: Session, model: str, tokens: int, now: datetime) -> float | None:
        """Seconds until there is room in the minute, None when there is room now."""
        midnight = now.astimezone(PROVIDER_DAY).replace(hour=0, minute=0, second=0, microsecond=0)
        today = session.execute(
            select(func.count(), func.count().filter(ModelCall.outcome == "day_spent")).where(
                ModelCall.model == model, ModelCall.sent_at >= midnight
            )
        ).one()
        if today[1] or today[0] >= self.limits.requests_per_day:
            raise Spent("today's free allowance of the AI service is used up.")
        recent = session.execute(
            select(ModelCall.sent_at, ModelCall.tokens)
            .where(ModelCall.model == model, ModelCall.sent_at > now - MINUTE)
            .order_by(ModelCall.sent_at)
        ).all()
        used = sum(row.tokens for row in recent)
        if (
            len(recent) < self.limits.requests_per_minute
            and used + tokens <= self.limits.tokens_per_minute
        ):
            return None
        return max((recent[0].sent_at + MINUTE - now).total_seconds(), 0.1)

    def settle(self, call_id: uuid.UUID, outcome: str, tokens: int | None = None) -> None:
        """Record what happened. "day_spent" closes the model until tomorrow."""
        with Session(self.engine) as session:
            call = session.get(ModelCall, call_id)
            if call is None:
                return
            call.outcome = outcome
            # The count is only ever raised: a low answer must not make room.
            call.tokens = max(call.tokens, tokens or 0)
            session.commit()
