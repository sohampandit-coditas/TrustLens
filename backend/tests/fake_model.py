"""A model that answers what a test tells it to, and remembers what it was asked."""

from collections.abc import Callable
from types import SimpleNamespace
from typing import Any

from app.models.base import Reply


class Fake:
    model = "fake-model"

    def __init__(self, answer: Callable[[str, str], str]) -> None:
        self.answer = answer
        self.sent: list[tuple[str, str]] = []

    def send(
        self,
        system: str,
        prompt: str,
        schema: dict[str, Any],
        max_output_tokens: int,
        timeout: float,
    ) -> Reply:
        self.sent.append((system, prompt))
        return Reply(self.answer(system, prompt), 10, 10)


def open_code(origin: str = "github_public", licence: str | None = "MIT") -> Any:
    return SimpleNamespace(origin=origin, licence=licence)
