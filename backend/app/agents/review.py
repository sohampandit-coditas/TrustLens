"""One reviewer, one question: which of these findings are real?

The comparison in evals/ measures this on its own, and the agents build on it.
"""

from dataclasses import dataclass

from app.agents.answers import Verdict, Verdicts, numbered, quoted
from app.models.gateway import Gateway, Source

INSTRUCTIONS = """You review findings that code scanners reported about a program.
For every finding, decide from the code shown:
- "real": the problem is there. For a security finding, someone outside can reach it and nothing
  stops them. For a speed finding, the slow pattern is there and can run many times.
- "false_alarm": the code shows it is not a problem, for example the value cannot come from
  outside, it is checked before use, or the pattern cannot run more than a few times.
- "unsure": the code shown does not settle it. Prefer this to guessing.
Quote the one line that proves your answer, copied exactly."""


@dataclass(frozen=True)
class Case:
    id: str
    claim: str
    path: str
    line: int
    first: int
    code: list[str]

    def shown(self) -> dict:
        return {
            "id": self.id,
            "claim": self.claim,
            "file": self.path,
            "flagged_line": self.line,
            "code": numbered(self.first, self.code),
        }


def review(gateway: Gateway, source: Source, cases: list[Case]) -> dict[str, Verdict]:
    """Answers by finding id. An answer whose quote is not in the code counts as unsure."""
    given = gateway.ask(source, INSTRUCTIONS, {"findings": [c.shown() for c in cases]}, Verdicts)
    by_id = {case.id: case for case in cases}
    checked = {}
    for answer in given.answers:
        case = by_id.get(answer.finding)
        if case is None:
            continue
        if not quoted(case.code, answer.quote):
            answer.verdict = "unsure"
        checked[answer.finding] = answer
    return checked
