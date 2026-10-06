"""Contrato de fonte de dados.

O CLAUDE.md exige que o collector seja modular para permitir troca da fonte sem
reescrever o resto do sistema. Toda fonte expoe URLs; nada aqui faz I/O.
"""
from __future__ import annotations

from typing import Protocol


class ResultSource(Protocol):
    """Fonte capaz de enderecar os arquivos de divulgacao de uma eleicao."""

    @property
    def name(self) -> str: ...

    @property
    def expected_ambiente_flag(self) -> str | None:
        """Valor esperado do campo `f` do payload, ou None se desconhecido."""
        ...

    def ele_config_url(self) -> str:
        """Raiz de descoberta: arquivo de configuracao de eleicoes (EA11)."""
        ...

    def unificado_url(
        self, eleicao: int, cargo: int, uf: str = "br", municipio: int | None = None
    ) -> str:
        """EA20 - resultado unificado."""
        ...

    def acompanhamento_url(self, eleicao: int, uf: str = "br") -> str:
        """EA14/EA15 - acompanhamento da totalizacao."""
        ...
