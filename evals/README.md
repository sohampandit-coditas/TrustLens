# Evaluation

`labelled/cases.json` holds 17 real scanner findings from OWASP/NodeGoat (Apache-2.0) and
adeyosemanputra/pygoat (MIT), at fixed commits: 12 are true and 5 are false. One person labelled
them by reading the code. `build_cases.py` rebuilds the file.

## Models, one reviewer (2026-12-29, free tier, thinking "low")

| Model | Correct | Missed problems | False alarms | Unsure | Time | Requests | Tokens reserved |
|---|---|---|---|---|---|---|---|
| gemini-3.5-flash-lite | 16 of 17 | 1 | 0 | 0 | 10 s | 2 | 14,809 |
| gemini-3.1-flash-lite | 14 of 17 | 1 | 0 | 2 | 7 s | 2 | 14,809 |
| gemini-3.8-flash | no answer | | | | 60 s | 6 | 44,427 |

`gemini-3.5-flash-lite` is the default. `gemini-3.8-flash` answered HTTP 503 (overloaded) to every
request in two runs, so it was not measured.

Read the scores as optimistic. Both repositories are teaching material and many lines carry a
comment such as "intentionally vulnerable", which the model can read. 17 cases is also small: one
case is six points. The one case both models miss is a password that redaction blanks before the
model sees it.

    cd backend && PYTHONPATH=. uv run python ../evals/compare_models.py <model> <model>
