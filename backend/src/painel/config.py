"""Configuracao por ambiente. Nenhum segredo no codigo (CLAUDE.md)."""
from __future__ import annotations

from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict

#: Fuso de referencia da apuracao. Horario de Brasilia, como o TSE publica.
FUSO = ZoneInfo("America/Sao_Paulo")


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
    #: Instante a partir do qual coletar o 2o turno, sem intervencao.
    #:
    #: Vazio mantem `tse_turno` para sempre. Preenchido, o collector vira
    #: sozinho na hora marcada: descobre o codigo do 2o turno, remonta a
    #: lista de alvos e passa a usar o intervalo de apuracao.
    #:
    #: Existe porque a alternativa e alguem lembrar de editar o `.env` e
    #: reiniciar o servico no domingo a noite. E nao da para simplesmente
    #: polar o 2o turno desde ja: o TSE devolve 404 para arquivo ainda nao
    #: gerado, e 404 repetido bloqueia o IP (docs/tse/NOTAS.md, secao 5).
    #:
    #: Sem fuso declarado, entende-se horario de Brasilia.
    tse_turno2_a_partir_de: datetime | None = None
    tse_max_rps: float = 4.0
    tse_poll_interval_s: int = 30
    #: Cadencia depois da virada. Separada do intervalo de espera: antes da
    #: apuracao o collector pode ser lento, durante ela nao.
    tse_poll_interval_apuracao_s: int = 25

    database_url: str = "postgresql+psycopg://painel:painel@127.0.0.1:5432/painel"
    raw_dir: Path = Path("./var/raw")
    log_level: str = "INFO"


    def turno_alvo(self, agora: datetime | None = None) -> int:
        """Turno a coletar neste instante.

        Antes da hora marcada, `tse_turno`. A partir dela, 2.
        """
        if self.tse_turno2_a_partir_de is None:
            return self.tse_turno
        virada = self.tse_turno2_a_partir_de
        if virada.tzinfo is None:
            virada = virada.replace(tzinfo=FUSO)
        return 2 if (agora or datetime.now(FUSO)) >= virada else self.tse_turno

    def intervalo_para(self, turno: int) -> int:
        """Cadencia de polling do turno em curso."""
        return (
            self.tse_poll_interval_apuracao_s
            if turno == 2
            else self.tse_poll_interval_s
        )


def get_settings() -> Settings:
    return Settings()
