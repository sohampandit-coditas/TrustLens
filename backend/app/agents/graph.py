"""The agents as one LangGraph graph: plan, work, verify, challenge, reach, decide.

The state holds no code. Each step reads the code again from the snapshot, so nothing of it is
left in a checkpoint after the snapshot is deleted. Each superstep is one request per working
agent, and is checkpointed, so a restarted worker carries on from there.
"""

import uuid
from typing import Annotated, Any, TypedDict

from langgraph.graph import END, START, StateGraph
from langgraph.types import Send

from app.agents import protocol
from app.agents.answers import numbered, quoted
from app.agents.code import Code
from app.agents.protocol import (
    ARCHITECTURE,
    DEPENDENCY,
    EXPLOITABILITY,
    INJECTION,
    OPTIMISATION,
    ORCHESTRATOR,
    SECRETS,
    SPECIALISTS,
    VERIFICATION,
    Action,
    Budget,
)
from app.models.gateway import Gateway, NoAnswer, Source

COMMON = """You are one of several agents checking what code scanners reported about a program.
Reply with exactly one action:
- "read_code": up to five places (file and line) you need to see.
- "search_code": up to five words to look for in the code.
- "send_message": a short question or answer to another agent.
- "finish": one answer for every finding in your list.
You have few steps. Finish as soon as the code shown settles the findings.
In an answer, "real" means the problem is there: for a security finding, someone outside can reach
it and nothing stops them. "false_alarm" means the code shows it is not a problem. "unsure" means
what you saw does not settle it; prefer this to guessing. Quote the one line that proves your
answer, copied exactly."""

ROLES = {
    INJECTION: "You are the Injection agent. Trace where each value comes from and whether it is "
    "cleaned or limited before it is used.",
    DEPENDENCY: "You are the Dependency agent. For each vulnerable package, find out whether the "
    'program imports and uses it. Search for the import. "real" means it is used.',
    SECRETS: "You are the Secrets and Data agent. Decide whether each value is a live secret or "
    "a test fixture, an example or a placeholder, and whether private data is written out. "
    '"real" means a secret that matters is in the code.',
    ARCHITECTURE: "You are the Architecture agent. Look at routes, access checks, settings and "
    'trust boundaries. "real" means the weak setting or missing check takes effect.',
    OPTIMISATION: 'You are the Optimisation agent. "real" means the slow pattern can run many '
    "times with data that grows, and is worth changing. A loop over a few fixed items is a false "
    "alarm. Give the change to make in your reason.",
    EXPLOITABILITY: "You are the Exploitability agent. For each finding, follow the path from "
    'where someone outside reaches the program to the flagged line. "real" means it can be '
    'reached; give the route and what must be true in your reason. "false_alarm" means '
    "nothing outside reaches it.",
    VERIFICATION: "You are the Verification agent. Another agent answered these findings. Try to "
    "prove each answer wrong from the code. Give your own answer and reason.",
}


def merge(old: dict, new: dict) -> dict:
    return {**old, **new}


def add(old: list, new: list) -> list:
    return [*old, *new]


def first(old: str, new: str) -> str:
    return old or new


class State(TypedDict):
    #: By short id: claim, path, line, kind, basis, status, agent. Never code.
    findings: dict[str, dict[str, Any]]
    tasks: Annotated[dict[str, dict[str, Any]], merge]
    messages: Annotated[list[dict[str, Any]], add]
    phase: str
    rounds: int
    #: Why the model stopped answering, if it did.
    stopped: Annotated[str, first]
    outcomes: dict[str, dict[str, Any]]


def start_state(findings: dict[str, dict[str, Any]]) -> State:
    return State(
        findings=findings,
        tasks={},
        messages=[],
        phase="plan",
        rounds=0,
        stopped="",
        outcomes={},
    )


def task(agent: str, findings: list[str]) -> dict[str, Any]:
    return {
        "capabilities": protocol.grant(ORCHESTRATOR, protocol.CAPABILITIES[agent]),
        "findings": findings,
        "status": "running",
        "steps": 0,
        "history": [],
        "answers": {},
    }


class Agents:
    def __init__(
        self,
        gateway: Gateway,
        source: Source,
        code: Code,
        investigation_id: uuid.UUID,
        budget: Budget,
    ) -> None:
        self.gateway = gateway
        self.source = source
        self.code = code
        self.investigation_id = investigation_id
        self.budget = budget

    def graph(self) -> StateGraph:
        builder = StateGraph(State)  # ty: ignore[invalid-argument-type]
        builder.add_node("plan", self.plan)
        builder.add_node("work", self.work)
        builder.add_node("gather", lambda state: {})
        builder.add_node("advance", self.advance)
        builder.add_node("decide", self.decide)
        builder.add_edge(START, "plan")
        builder.add_conditional_edges("plan", self.dispatch("advance"), ["work", "advance"])
        builder.add_edge("work", "gather")
        builder.add_conditional_edges("gather", self.dispatch("advance"), ["work", "advance"])
        builder.add_conditional_edges("advance", self.dispatch("decide"), ["work", "decide"])
        builder.add_edge("decide", END)
        return builder

    def dispatch(self, otherwise: str):
        def next_step(state: State) -> list[Send] | str:
            running = [name for name, t in state["tasks"].items() if t["status"] == "running"]
            if not running or state["stopped"]:
                return otherwise
            return [
                Send(
                    "work",
                    {
                        "agent": name,
                        "findings": state["findings"],
                        "tasks": state["tasks"],
                        "messages": state["messages"],
                    },
                )
                for name in running
            ]

        return next_step

    def plan(self, state: State) -> dict:
        """The orchestrator's part, by rules: who gets which finding."""
        tasks, messages = {}, []
        for agent in SPECIALISTS:
            mine = [key for key, f in state["findings"].items() if f["agent"] == agent]
            if not mine:
                continue
            tasks[agent] = task(agent, mine)
            messages.append(
                protocol.message(
                    ORCHESTRATOR,
                    agent,
                    "delegate",
                    f"Check {len(mine)} findings.",
                    findings=mine,
                    granted=tasks[agent]["capabilities"],
                )
            )
        return {"tasks": tasks, "messages": messages, "phase": "first"}

    def work(self, state: dict) -> dict:
        """One step of one agent."""
        name: str = state["agent"]
        mine = dict(state["tasks"][name])
        budget = self.budget
        taken = sum(t["steps"] for t in state["tasks"].values())
        left = min(budget.steps_per_task - mine["steps"], budget.steps_in_all - taken)
        if left <= 0:
            mine["status"] = "budget_exhausted"
            return {"tasks": {name: mine}}

        results, seen = [], {}
        for key in mine["findings"]:
            finding = state["findings"][key]
            seen[key] = self.code.around(finding["path"], finding["line"])[1]
        read: list[str] = []
        for step in mine["history"]:
            for target in step.get("targets", []):
                shown, lines = self.code.read(target["file"], target["line"])
                results.append(shown)
                read += lines
            for word in step.get("words", []):
                shown, lines = self.code.search(word)
                results.append(shown)
                read += lines
            if said := step.get("note"):
                results.append(said)

        data: dict[str, Any] = {
            "findings": [self.shown(key, state["findings"][key]) for key in mine["findings"]],
            "results_of_your_earlier_steps": results,
            "messages_to_you": [
                {
                    "from": m["from_agent"],
                    "about": m["finding_ids"],
                    "says": m["body"] or m["reason"],
                }
                for m in state["messages"]
                if m["to_agent"] == name and m["outcome"] == "accepted" and m["kind"] != "delegate"
            ],
            "steps_left": left,
        }
        if name == VERIFICATION:
            answers = self.specialist_answers(state["tasks"])
            data["answers_to_check"] = [
                {"finding": key, "verdict": a["verdict"], "reason": a["reason"]}
                for key, a in answers.items()
                if key in mine["findings"]
            ]
        instructions = f"{ROLES[name]}\n\n{COMMON}"
        if left == 1:
            instructions += '\nThis is your last step: you must use "finish".'
        try:
            action = self.gateway.ask(
                self.source, instructions, data, Action, self.investigation_id
            )
        except NoAnswer as error:
            mine["status"] = "stopped"
            return {"tasks": {name: mine}, "stopped": str(error)}

        mine["steps"] += 1
        messages: list[dict] = []
        step: dict[str, Any] = {}
        needed = protocol.NEEDS.get(action.action)
        if needed and needed not in mine["capabilities"]:
            step["note"] = f"You may not use {action.action}."
        elif action.action == "read_code":
            step["targets"] = [t.model_dump() for t in action.targets]
        elif action.action == "search_code":
            step["words"] = action.words
        elif action.action == "send_message" and action.message:
            mine_sent = sum(m["from_agent"] == name for m in state["messages"])
            replying = max(
                (m["depth"] for m in state["messages"] if m["to_agent"] == name), default=1
            )
            routed = protocol.route(name, action.message, mine_sent, replying - 1, budget)
            messages.append(routed)
            step["note"] = (
                "Your message was sent. Do not wait for a reply."
                if routed["outcome"] == "accepted"
                else f"Your message was blocked: {routed['reason']}"
            )
        elif action.action == "finish":
            answers = dict(mine["answers"])
            for answer in action.answers:
                key = answer.finding
                if key not in mine["findings"]:
                    continue
                verdict = answer.verdict
                if not quoted(seen[key] + read, answer.quote):
                    verdict = "unsure"
                answers[key] = {
                    "verdict": verdict,
                    "reason": answer.reason,
                    "quote": answer.quote,
                }
            mine["answers"] = answers
            mine["status"] = "done"
        mine["history"] = [*mine["history"], step]
        return {"tasks": {name: mine}, "messages": messages}

    def shown(self, key: str, finding: dict[str, Any]) -> dict[str, Any]:
        lines_from, lines = self.code.around(finding["path"], finding["line"])
        return {
            "id": key,
            "claim": finding["claim"],
            "file": finding["path"],
            "flagged_line": finding["line"],
            "code": numbered(lines_from, lines),
        }

    @staticmethod
    def specialist_answers(tasks: dict) -> dict[str, dict]:
        return {
            key: answer
            for name in SPECIALISTS
            if name in tasks
            for key, answer in tasks[name]["answers"].items()
        }

    def disputed(self, state: State) -> list[str]:
        """Findings where one says real and the other false alarm."""
        theirs = self.specialist_answers(state["tasks"])
        verifier = state["tasks"].get(VERIFICATION, {}).get("answers", {})
        return [
            key
            for key, answer in verifier.items()
            if key in theirs
            and {answer["verdict"], theirs[key]["verdict"]} == {"real", "false_alarm"}
        ]

    def advance(self, state: State) -> dict:
        """Everyone working has finished: what happens next."""
        phase, rounds = state["phase"], state["rounds"]
        if state["stopped"]:
            return {"phase": "done"}
        answers = self.specialist_answers(state["tasks"])
        if phase == "reach":
            return {"phase": "done"}
        if phase == "first":
            if not answers:
                return {"phase": "done"}
            checked = list(answers)
            verifier = task(VERIFICATION, checked)
            return {
                "tasks": {VERIFICATION: verifier},
                "phase": "verify",
                "messages": [
                    protocol.message(
                        ORCHESTRATOR,
                        VERIFICATION,
                        "delegate",
                        f"Try to disprove {len(checked)} answers.",
                        findings=checked,
                        granted=verifier["capabilities"],
                    )
                ],
            }

        messages: list[dict] = []
        if phase == "rebut":
            challenged = [
                k for m in state["messages"] if m["kind"] == "challenge" for k in m["finding_ids"]
            ]
            for key in challenged:
                owner = state["findings"][key]["agent"]
                if key in answers and not any(
                    m["kind"] == "rebut" and key in m["finding_ids"] and m["depth"] == 2 * rounds
                    for m in state["messages"]
                ):
                    messages.append(
                        protocol.message(
                            owner,
                            VERIFICATION,
                            "rebut",
                            answers[key]["reason"],
                            f"My answer now: {answers[key]['verdict']}.",
                            [key],
                            depth=2 * rounds,
                        )
                    )
        disputed = self.disputed(state)
        if not disputed or rounds >= self.budget.challenge_rounds:
            return self.reach(state, messages)

        if phase == "verify":
            verifier = state["tasks"][VERIFICATION]["answers"]
            tasks = {}
            for key in disputed:
                owner = state["findings"][key]["agent"]
                if owner not in tasks:
                    tasks[owner] = dict(state["tasks"][owner], status="running")
                messages.append(
                    protocol.message(
                        VERIFICATION,
                        owner,
                        "challenge",
                        verifier[key]["reason"],
                        f"You said {answers[key]['verdict']}; I say {verifier[key]['verdict']} "
                        f"because: {verifier[key]['reason']} Line: {verifier[key]['quote']}",
                        [key],
                        depth=1,
                    )
                )
            return {"tasks": tasks, "messages": messages, "phase": "rebut", "rounds": rounds + 1}

        again = dict(state["tasks"][VERIFICATION], status="running")
        return {"tasks": {VERIFICATION: again}, "messages": messages, "phase": "verify"}

    def reach(self, state: State, messages: list[dict]) -> dict:
        """Last, whether anyone outside can get to what both still think may be there."""
        theirs = self.specialist_answers(state["tasks"])
        verifier = state["tasks"].get(VERIFICATION, {}).get("answers", {})
        open_ = [
            key
            for key, answer in verifier.items()
            if state["findings"][key]["agent"] in (INJECTION, ARCHITECTURE)
            and "false_alarm" not in (answer["verdict"], theirs.get(key, {}).get("verdict"))
        ]
        if not open_:
            return {"phase": "done", "messages": messages}
        reacher = task(EXPLOITABILITY, open_)
        messages.append(
            protocol.message(
                ORCHESTRATOR,
                EXPLOITABILITY,
                "delegate",
                f"Can anyone outside reach these {len(open_)}?",
                findings=open_,
                granted=reacher["capabilities"],
            )
        )
        return {"tasks": {EXPLOITABILITY: reacher}, "messages": messages, "phase": "reach"}

    def decide(self, state: State) -> dict:
        """Our rules give each finding its status. No model does."""
        theirs = self.specialist_answers(state["tasks"])
        verifier = state["tasks"].get(VERIFICATION, {}).get("answers", {})
        challenged = {
            key for m in state["messages"] if m["kind"] == "challenge" for key in m["finding_ids"]
        }
        reached = state["tasks"].get(EXPLOITABILITY, {}).get("answers", {})
        outcomes, messages = {}, []
        for key, finding in state["findings"].items():
            one, two = theirs.get(key), verifier.get(key)
            if not one or not two:
                continue
            outcome, status = rule(one["verdict"], two["verdict"], finding)
            path = reached.get(key)
            if path and path["verdict"] == "false_alarm" and status == "validated":
                outcome, status = "unreachable", "needs_investigation"
            outcomes[key] = {
                "reach": path["reason"] if path else "",
                "outcome": outcome,
                "status": status,
                "challenged": key in challenged,
                "first": {"verdict": one["verdict"], "reason": one["reason"]},
                "second": {"verdict": two["verdict"], "reason": two["reason"]},
            }
            messages.append(
                protocol.message(
                    VERIFICATION,
                    ORCHESTRATOR,
                    "verdict",
                    two["reason"],
                    f"{outcome}: {finding['status']} to {status}",
                    [key],
                    outcome="accepted",
                )
            )
        return {"outcomes": outcomes, "messages": messages}


def rule(first_verdict: str, second_verdict: str, finding: dict[str, Any]) -> tuple[str, str]:
    """(what happened, the status). AI alone never makes a finding a problem to fix."""
    status, basis = finding["status"], finding["basis"]
    verdicts = {first_verdict, second_verdict}
    if verdicts == {"real"}:
        return "agreed_real", status
    # A known advisory is a fact about the version, whether or not the package is used.
    if basis == "advisory":
        return "kept", status
    if verdicts == {"false_alarm"}:
        # A traced path or a setting certain on its face is doubted, never removed.
        if basis in ("trace", "configuration"):
            return "doubted", "needs_investigation"
        return "removed", "false_positive"
    if verdicts == {"real", "false_alarm"}:
        return "disputed", "needs_investigation"
    return "unsure", status
