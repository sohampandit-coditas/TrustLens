"""The shape of a model's judgement on a finding, and the check on what it quotes."""

from typing import Literal

from pydantic import BaseModel, Field

#: A quote must hold this much besides spaces: "})" proves nothing.
SHORTEST_QUOTE = 6


class Verdict(BaseModel):
    finding: str = Field(max_length=8, description="The id of the finding, such as F1.")
    verdict: Literal["real", "false_alarm", "unsure"]
    quote: str = Field(
        max_length=300, description="One line copied exactly from the code, without its number."
    )
    reason: str = Field(max_length=300, description="One or two plain sentences.")


class Verdicts(BaseModel):
    answers: list[Verdict] = Field(max_length=16)


def quoted(code: list[str], quote: str) -> bool:
    """The quoted line really is in the code that was shown."""
    wanted = " ".join(quote.split())
    if len(wanted.replace(" ", "")) < SHORTEST_QUOTE:
        return False
    return any(wanted in " ".join(line.split()) for line in code)


def numbered(first: int, code: list[str]) -> str:
    return "\n".join(f"{first + offset}: {line}" for offset, line in enumerate(code))
