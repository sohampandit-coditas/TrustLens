from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    database_url: str = "postgresql:///trustlens"
    frontend_dist: Path = BACKEND_DIR.parent / "frontend" / "dist" / "trustlens" / "browser"


@lru_cache
def get_settings() -> Settings:
    return Settings()
