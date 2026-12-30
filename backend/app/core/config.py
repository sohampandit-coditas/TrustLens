import os
import secrets
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Literal, Self
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
LOOPBACK_HOSTS = frozenset({"localhost", "127.0.0.1", "::1"})
LAB_VARIABLES = ("LAB_APP_NAME", "LAB_URL", "LAB_ENV")


def is_loopback_url(url: str) -> bool:
    return urlsplit(url).hostname in LOOPBACK_HOSTS


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str = "postgresql:///trustlens"
    frontend_dist: Path = BACKEND_DIR.parent / "frontend" / "dist" / "trustlens" / "browser"
    log_level: str = "INFO"

    # The address people open. Sign-in callbacks and invite links are built from it.
    public_url: str = "http://localhost:8000"
    session_secret: SecretStr = Field(default_factory=lambda: SecretStr(secrets.token_hex(32)))
    session_hours: int = 12
    owner_emails: Annotated[list[str], NoDecode] = []

    potato_issuer: str = "https://potato.coditas.org"
    potato_client_id: str | None = None
    potato_client_secret: SecretStr | None = None

    # Known vulnerabilities. Only this address, or one on this machine for tests.
    osv_url: str = "https://api.osv.dev"

    # The model that double-checks findings. Without a key the report is made without it.
    gemini_api_key: SecretStr | None = None
    model_name: str = "gemini-3.5-flash-lite"
    model_thinking: Literal["minimal", "low", "medium", "high"] = "low"
    # The free tier's real limits are shown only in Google AI Studio. These are set low.
    model_requests_per_minute: int = Field(default=5, ge=1)
    model_tokens_per_minute: int = Field(default=200_000, ge=1)
    model_requests_per_day: int = Field(default=20, ge=1)
    # Questions about a report use their own model, so they do not use up the checks' allowance.
    talk_model_name: str = "gemini-3.1-flash-lite"
    voice_model_name: str = "gemini-4-live"
    voice_conversations_per_day: int = Field(default=30, ge=0)
    # Only Google, or an address on this machine for tests.
    model_url: str = "https://generativelanguage.googleapis.com"

    # public: open-source GitHub repositories only. private: ZIP uploads only.
    profile: Literal["public", "private"] = "public"
    # Shared with the scanner process, which holds nothing else. Without it no scanner can connect.
    runner_token: SecretStr | None = None
    # Snapshots and uploads. /srv/app/data on the Lab.
    data_dir: Path = Path.home() / ".local/share/trustlens/data"

    # Sign in as any company address without a password. Local machines only.
    test_sign_in: bool = False

    @field_validator("owner_emails", mode="before")
    @classmethod
    def split_emails(cls, value: object) -> object:
        if isinstance(value, str):
            return [item.strip().lower() for item in value.split(",") if item.strip()]
        return value

    @field_validator("public_url")
    @classmethod
    def strip_slash(cls, value: str) -> str:
        return value.rstrip("/")

    @model_validator(mode="after")
    def check_sign_in_settings(self) -> Self:
        if self.test_sign_in:
            if not is_loopback_url(self.public_url):
                raise ValueError("TEST_SIGN_IN needs a local PUBLIC_URL such as http://localhost")
            if any(name in os.environ for name in LAB_VARIABLES):
                raise ValueError("TEST_SIGN_IN cannot be enabled on Coditas Lab")
        if self.runner_token and len(self.runner_token.get_secret_value()) < 32:
            raise ValueError("RUNNER_TOKEN must be at least 32 characters")
        if self.osv_url != "https://api.osv.dev" and not is_loopback_url(self.osv_url):
            raise ValueError("OSV_URL may only be changed to an address on this machine")
        if self.model_url != "https://generativelanguage.googleapis.com" and not is_loopback_url(
            self.model_url
        ):
            raise ValueError("MODEL_URL may only be changed to an address on this machine")
        issuer = urlsplit(self.potato_issuer)
        if issuer.scheme != "https" and not is_loopback_url(self.potato_issuer):
            raise ValueError("POTATO_ISSUER must use https")
        return self

    @property
    def sqlalchemy_url(self) -> str:
        """The Lab and libpq give postgres:// URLs; SQLAlchemy needs the driver named."""
        _, separator, rest = self.database_url.partition("://")
        if not separator:
            raise ValueError("DATABASE_URL must be a postgres:// or postgresql:// URL")
        return f"postgresql+psycopg://{rest}"


@lru_cache
def get_settings() -> Settings:
    return Settings()
