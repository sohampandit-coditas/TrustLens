"""The labelled set against each model, one reviewer. Requests count against the free limits.

Usage, from backend/: python ../evals/compare_models.py gemini-3.5-flash-lite gemini-3.8-flash
"""

import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.review import Case, review
from app.core.config import Settings
from app.db.models import ModelCall
from app.db.session import get_engine
from app.models.gateway import NoAnswer
from app.models.setup import gateway

CASES = Path(__file__).parent / "labelled/cases.json"
BATCH = 9


def run(model: str, cases: list[dict]) -> dict:
    settings = Settings(model_name=model)
    started = time.monotonic()
    answers = {}
    with httpx.Client(base_url=settings.model_url) as client:
        ask = gateway(settings, client)
        with Session(get_engine()) as session:
            before = len(session.scalars(select(ModelCall.id)).all())
        for start in range(0, len(cases), BATCH):
            batch = cases[start : start + BATCH]
            source = SimpleNamespace(origin="github_public", licence=batch[0]["licence"])
            shown = [
                Case(c["id"], c["claim"], c["file"], c["line"], c["first"], c["code"])
                for c in batch
            ]
            try:
                answers |= review(ask, source, shown)
            except NoAnswer as error:
                print(f"{model}: no answer for {len(batch)} cases: {error}", file=sys.stderr)
        with Session(get_engine()) as session:
            calls = session.scalars(select(ModelCall).order_by(ModelCall.sent_at)).all()[before:]
    scores = {"correct": 0, "missed problems": 0, "false alarms": 0, "unsure": 0}
    wrong = []
    for case in cases:
        answer = answers.get(case["id"])
        verdict = answer.verdict if answer else "unsure"
        if verdict == "unsure":
            scores["unsure"] += 1
        elif (verdict == "real") == case["truth"]:
            scores["correct"] += 1
        else:
            scores["missed problems" if case["truth"] else "false alarms"] += 1
        if verdict != ("real" if case["truth"] else "false_alarm"):
            wrong.append(f"{case['id']} {case['file']}:{case['line']} said {verdict}")
    return scores | {
        "seconds": round(time.monotonic() - started, 1),
        "requests": len(calls),
        "tokens counted": sum(call.tokens for call in calls),
        "not right": wrong,
    }


def main() -> None:
    cases = json.loads(CASES.read_text())
    print(f"{len(cases)} cases, {sum(c['truth'] for c in cases)} of them true")
    for model in sys.argv[1:]:
        print(json.dumps({"model": model, **run(model, cases)}, indent=1))


if __name__ == "__main__":
    main()
