"""The gateway this installation is configured for. Changing the model changes settings only."""

import httpx

from app.core.config import Settings
from app.db.session import get_engine
from app.models.gateway import Gateway
from app.models.gemini import Gemini
from app.models.ledger import Ledger, Limits


def gateway(settings: Settings, client: httpx.Client) -> Gateway:
    """`client` must have `settings.model_url` as its base address."""
    if settings.gemini_api_key is None or settings.profile != "public":
        return Gateway(None, None)
    provider = Gemini(
        client,
        settings.gemini_api_key.get_secret_value(),
        settings.model_name,
        settings.model_thinking,
    )
    limits = Limits(
        settings.model_requests_per_minute,
        settings.model_tokens_per_minute,
        settings.model_requests_per_day,
    )
    return Gateway(provider, Ledger(get_engine(), limits))
