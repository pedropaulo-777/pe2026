"""Configuracao por ambiente. Nenhum segredo no codigo (CLAUDE.md)."""
from __future__ import annotations

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    tse_profile: str = "oficial"
    tse_ciclo: str = "ele2026"
    tse_cargo: int = 1
    #: Turno a coletar. O codigo da eleicao e descoberto a partir dele no
    #: `ele-c.json` do TSE, entao virar para o 2o turno e trocar 1 por 2.
    tse_turno: int = 1
    #: Sobrescreve o host do perfil. Usado pelo ensaio, que sobe servidor local.
    tse_base_url: str | None = None
    #: Sobrescreve a descoberta e fixa o codigo da eleicao. Use apenas para
    #: reprocessar um pleito antigo; no dia da apuracao, deixe vazio.
    tse_eleicao: int | None = None
    tse_max_rps: float = 4.0
    tse_poll_interval_s: int = 30

    database_url: str = "postgresql+psycopg://painel:painel@127.0.0.1:5432/painel"
    raw_dir: Path = Path("./var/raw")
    log_level: str = "INFO"


def get_settings() -> Settings:
    return Settings()
