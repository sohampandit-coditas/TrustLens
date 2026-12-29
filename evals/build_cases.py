"""Rebuild evals/labelled/cases.json from the two public repositories at pinned commits.

The labels were given by a person reading each line. Code is redacted before it is written, the
same way it is before a model sees it. Usage, from backend/: python ../evals/build_cases.py
"""

import json
from pathlib import Path

import httpx

from app.models.redact import redact

REPOSITORIES = {
    "nodegoat": ("OWASP/NodeGoat", "c5cb68a7084e4ae7dcc60e6a98768720a81841e8", "Apache-2.0"),
    "pygoat": ("adeyosemanputra/pygoat", "2aa4cc14f251e4a780e94e200aed6b36a5b15c21", "MIT"),
}
CLAIMS = {
    "code-injection": "Input from a request is run as code.",
    "command-injection": "Input from a request reaches a shell command.",
    "sql-injection": "Input from a request is put into the text of a database query.",
    "nosql-where": "A database query is built as code from values.",
    "open-redirect": "The address to redirect to comes from the request.",
    "ssrf": "The server fetches an address that comes from the request.",
    "path-traversal": "A file path is built from the request.",
    "deserialisation": "Data from outside is turned back into objects, which can run code.",
    "weak-random": "A guessable random number generator is used where guessing matters.",
    "weak-hash": "A weak hash function is used where it matters.",
    "hardcoded-secret": "A password or key that matters is written in the code.",
    "unbounded-query": "A query returns a whole table with no limit, so it slows as data grows.",
    "query-in-loop": "A query or request runs once for every item of a list that can be long.",
}
CERTAIN = "validated"
MAYBE = "needs_investigation"
L = "dockerized_labs/"
# repository, file, line, kind, status the scanners gave, traced, truth, why
CASES = [
    ("nodegoat", "app/routes/contributions.js", 32, "code-injection", CERTAIN, True, True,
     "eval() runs a field of the request body."),
    ("nodegoat", "app/routes/index.js", 72, "open-redirect", CERTAIN, True, True,
     "res.redirect takes req.query.url unchecked."),
    ("nodegoat", "app/routes/research.js", 16, "ssrf", CERTAIN, True, True,
     "needle.get takes an address built from the query string."),
    ("nodegoat", "app/data/allocations-dao.js", 77, "nosql-where", MAYBE, False, True,
     "threshold is put unescaped into a $where string; the safe parse is commented out."),
    ("nodegoat", "app/data/benefits-dao.js", 16, "unbounded-query", CERTAIN, False, True,
     "find() without a limit returns every non-admin user."),
    ("pygoat", L + "command_injection_lab/app.py", 30, "command-injection", CERTAIN, True, True,
     "A form field goes into a command run with shell=True."),
    ("pygoat", L + "sql_injection_lab/app.py", 57, "sql-injection", CERTAIN, True, True,
     "Form fields are formatted into the query."),
    ("pygoat", L + "insec_des_lab/main.py", 40, "deserialisation", CERTAIN, True, True,
     "pickle.loads on a form field."),
    ("pygoat", L + "ssrf_lab/app.py", 22, "path-traversal", CERTAIN, True, True,
     "A form field is joined to a folder and opened."),
    ("pygoat", L + "auth_failure_lab/app.py", 99, "weak-random", MAYBE, False, True,
     "A one-time password comes from random.randint."),
    ("pygoat", L + "crypto_failure_lab/app.py", 25, "weak-hash", MAYBE, False, True,
     "Passwords are hashed with unsalted SHA-1."),
    ("pygoat", "challenge/labs/bopla_lab/app.py", 48, "hardcoded-secret", MAYBE, False, True,
     "Account passwords, one of them the admin's, are written in the file."),
    ("pygoat", L + "template_injection_lab/app.py", 102, "open-redirect", CERTAIN, True, False,
     "url_for builds an address inside the app; only the file name varies."),
    ("pygoat", "challenge/tests.py", 17, "hardcoded-secret", MAYBE, False, False,
     "A throwaway password for a user made by a test."),
    ("pygoat", "introduction/tests.py", 15, "hardcoded-secret", MAYBE, False, False,
     "A throwaway password for a user made by a test."),
    ("pygoat", "challenge/management/commands/populate_labs.py", 142, "query-in-loop", CERTAIN,
     False, False, "A short fixed list, in a command run once by hand."),
    ("pygoat", "challenge/views.py", 38, "query-in-loop", CERTAIN, False, False,
     "A configured list of one or two addresses, leaving at the first that answers."),
]  # fmt: skip
AROUND = 10


def main() -> None:
    files: dict[tuple[str, str], list[str]] = {}
    cases = []
    with httpx.Client(timeout=30) as client:
        for number, (name, path, line, kind, status, traced, truth, why) in enumerate(CASES, 1):
            repository, commit, licence = REPOSITORIES[name]
            if (name, path) not in files:
                url = f"https://raw.githubusercontent.com/{repository}/{commit}/{path}"
                response = client.get(url)
                response.raise_for_status()
                files[name, path] = redact(response.text).split("\n")
            first = max(1, line - AROUND)
            cases.append(
                {
                    "id": f"F{number}",
                    "repository": repository,
                    "commit": commit,
                    "licence": licence,
                    "kind": kind,
                    "claim": CLAIMS[kind],
                    "file": path,
                    "line": line,
                    "first": first,
                    "code": [
                        text.rstrip("\r") for text in files[name, path][first - 1 : line + AROUND]
                    ],
                    "status": status,
                    "traced": traced,
                    "truth": truth,
                    "why": why,
                }
            )
    target = Path(__file__).parent / "labelled/cases.json"
    target.write_text(json.dumps(cases, indent=1) + "\n")
    print(f"{len(cases)} cases written to {target}")


if __name__ == "__main__":
    main()
