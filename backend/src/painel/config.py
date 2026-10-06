"""Configuracao por ambiente. Nenhum segredo no codigo (CLAUDE.md)."""
from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    tse_profile: str = "oficial"
    tse_ciclo: str = "ele2026"
    tse_eleicao: int = 6257
    tse_cargo: int = 1
    tse_max_rps: float = 4.0
    tse_poll_interval_s: int = 30

    database_url: str = "postgresql+psycopg://painel:painel@127.0.0.1:5432/painel"
    raw_dir: Path = Path("./var/raw")
    log_level: str = "INFO"


def get_settings() -> Settings:
    return Settings()
