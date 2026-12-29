"""Gemini through the Interactions API.

https://ai.google.dev/gemini-api/docs/interactions
"""

import re
from typing import Any

import httpx

from app.models.base import Busy, ModelError, Reply, Unavailable

URL = "https://generativelanguage.googleapis.com"
RETRY_DELAY = re.compile(r'"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"')


class Gemini:
    def __init__(
        self,
        client: httpx.Client,
        key: str,
        model: str,
        thinking: str = "low",
    ) -> None:
        self.client = client
        self.key = key
        self.model = model
        self.thinking = thinking

    def send(
        self,
        system: str,
        prompt: str,
        schema: dict[str, Any],
        max_output_tokens: int,
        timeout: float,
    ) -> Reply:
        body = {
            "model": self.model,
            "system_instruction": system,
            "input": prompt,
            "response_format": {"type": "text", "mime_type": "application/json", "schema": schema},
            "generation_config": {
                "thinking_level": self.thinking,
                "max_output_tokens": max_output_tokens,
            },
            # Google would otherwise keep the request, code included, to be read back later.
            "store": False,
        }
        try:
            response = self.client.post(
                "/v1beta/interactions",
                json=body,
                headers={"x-goog-api-key": self.key},
                timeout=timeout,
            )
        except httpx.HTTPError as error:
            # The error's text can hold the request, so only its kind is passed on.
            raise Unavailable(type(error).__name__) from None
        if response.status_code == 429:
            raise _busy(response)
        if response.status_code >= 500:
            raise Unavailable(f"HTTP {response.status_code}")
        if response.status_code != 200:
            raise ModelError(f"HTTP {response.status_code}")
        return _reply(response)


def _busy(response: httpx.Response) -> Busy:
    said = response.text
    daily = "perday" in said.lower().replace(" ", "").replace("_", "")
    delay = response.headers.get("retry-after")
    if delay is None and (found := RETRY_DELAY.search(said)):
        delay = found[1]
    try:
        return Busy(float(delay) if delay is not None else None, daily)
    except ValueError:
        return Busy(None, daily)


def _reply(response: httpx.Response) -> Reply:
    try:
        data = response.json()
        if data.get("status") != "completed":
            raise ModelError(f"status {str(data.get('status'))[:40]}")
        text = "".join(
            part["text"]
            for step in data["steps"]
            if step.get("type") == "model_output"
            for part in step.get("content", [])
            if part.get("type") == "text"
        )
        usage = data.get("usage") or {}
        return Reply(
            text,
            int(usage.get("total_input_tokens") or 0),
            int(usage.get("total_output_tokens") or 0)
            + int(usage.get("total_thought_tokens") or 0),
        )
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise ModelError("The answer was not in the expected form.") from error
