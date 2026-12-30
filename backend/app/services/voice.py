"""The relay between a browser and a Gemini Live session.

https://ai.google.dev/gemini-api/docs/live

The browser sends 16 kHz PCM and hears 24 kHz PCM. The key stays here.
"""

import asyncio
import base64
import json
import logging
import time
from contextlib import suppress

from fastapi import WebSocket, WebSocketDisconnect
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

logger = logging.getLogger(__name__)

URL = (
    "wss://generativelanguage.googleapis.com/ws/"
    "google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent"
)
MINUTES = 5
#: 16-bit mono at 16 kHz.
BYTES_PER_SECOND = 32_000
FRAME_LIMIT = 64 * 1024
QUESTION_LIMIT = 300


async def converse(browser: WebSocket, key: str, model: str, instructions: str) -> None:
    """Runs until either side ends, or the time is up."""
    try:
        async with asyncio.timeout(MINUTES * 60):
            async with connect(
                URL,
                additional_headers={"x-goog-api-key": key},
                max_size=8 * 1024 * 1024,
                open_timeout=10,
            ) as service:
                await _set_up(service, model, instructions)
                await browser.send_json({"type": "ready"})
                await _relay(browser, service)
    except TimeoutError:
        await _over(browser, f"The {MINUTES} minutes are up.")
    except (WebSocketException, OSError) as error:
        # The message may hold the request, so only the kind is logged.
        logger.warning("voice service failed: %s", type(error).__name__)
        await _over(browser, "The voice service is busy. Typed questions still work.")


async def _set_up(service: ClientConnection, model: str, instructions: str) -> None:
    await service.send(
        json.dumps(
            {
                "setup": {
                    "model": f"models/{model}",
                    "generationConfig": {"responseModalities": ["AUDIO"]},
                    "inputAudioTranscription": {},
                    "outputAudioTranscription": {},
                    "systemInstruction": {"parts": [{"text": instructions}]},
                }
            }
        )
    )
    async with asyncio.timeout(10):
        while "setupComplete" not in json.loads(await service.recv()):
            pass


async def _relay(browser: WebSocket, service: ClientConnection) -> None:
    both = [
        asyncio.create_task(_from_browser(browser, service)),
        asyncio.create_task(_from_service(browser, service)),
    ]
    done, waiting = await asyncio.wait(both, return_when=asyncio.FIRST_COMPLETED)
    for task in waiting:
        task.cancel()
    await asyncio.gather(*waiting, return_exceptions=True)
    for task in done:
        task.result()


async def _from_browser(browser: WebSocket, service: ClientConnection) -> None:
    started, heard = time.monotonic(), 0
    try:
        while True:
            message = await browser.receive()
            if message["type"] == "websocket.disconnect":
                return
            if audio := message.get("bytes"):
                heard += len(audio)
                # No faster than speech, with a little slack.
                allowed = (time.monotonic() - started + 5) * BYTES_PER_SECOND
                if len(audio) > FRAME_LIMIT or heard > allowed:
                    continue
                data = base64.b64encode(audio).decode()
                sent = {"audio": {"data": data, "mimeType": "audio/pcm;rate=16000"}}
            else:
                said = json.loads(message.get("text") or "{}")
                if said.get("type") != "text":
                    return
                sent = {"text": str(said.get("text", ""))[:QUESTION_LIMIT]}
            await service.send(json.dumps({"realtimeInput": sent}))
    except (WebSocketDisconnect, ValueError):
        return


async def _from_service(browser: WebSocket, service: ClientConnection) -> None:
    asked: float | None = None
    async for raw in service:
        message = json.loads(raw)
        if "goAway" in message:
            await _over(browser, "The voice service ended the session.")
            return
        content = message.get("serverContent") or {}
        if text := (content.get("inputTranscription") or {}).get("text"):
            asked = time.monotonic()
            await browser.send_json({"type": "you", "text": text})
        if content.get("interrupted"):
            await browser.send_json({"type": "interrupted"})
        for part in (content.get("modelTurn") or {}).get("parts", []):
            if data := (part.get("inlineData") or {}).get("data"):
                if asked is not None:
                    delay = round((time.monotonic() - asked) * 1000)
                    logger.info("voice reply delay", extra={"duration_ms": delay})
                    asked = None
                await browser.send_bytes(base64.b64decode(data))
        if text := (content.get("outputTranscription") or {}).get("text"):
            await browser.send_json({"type": "said", "text": text})
        if content.get("turnComplete"):
            await browser.send_json({"type": "done"})


async def _over(browser: WebSocket, reason: str) -> None:
    with suppress(WebSocketDisconnect, RuntimeError):
        await browser.send_json({"type": "over", "reason": reason})
