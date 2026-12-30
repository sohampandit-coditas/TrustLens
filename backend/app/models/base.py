"""What a hosted model is to the rest of the app: text in, text in the asked shape out."""

from dataclasses import dataclass
from typing import Any, Protocol


class ModelError(Exception):
    """The provider gave no usable answer."""


class Unavailable(ModelError):
    """Unreachable, too slow or broken for now. Another try may work."""


class Busy(ModelError):
    """The provider refused because a limit is reached."""

    def __init__(self, retry_after: float | None = None, daily: bool = False) -> None:
        super().__init__("The model's limit is reached.")
        self.retry_after = retry_after
        self.daily = daily


@dataclass(frozen=True)
class Reply:
    text: str
    input_tokens: int = 0
    #: Includes the tokens spent thinking.
    output_tokens: int = 0


class Provider(Protocol):
    """One request. Limits, redaction and checking the answer are the gateway's work."""

    model: str

    def send(
        self,
        system: str,
        prompt: str,
        schema: dict[str, Any],
        max_output_tokens: int,
        timeout: float,
    ) -> Reply: ...
