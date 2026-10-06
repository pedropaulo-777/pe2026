"""Criacao do schema num banco novo.

Provisorio e deliberadamente simples: usa `Base.metadata.create_all`, que cria
o que falta e nao altera o que ja existe. Serve para subir um ambiente do zero.

A migracao versionada com Alembic entra em seguida e passa a ser o unico
caminho para evoluir o schema, porque `create_all` nao sabe migrar dados nem
alterar colunas existentes.
"""
from __future__ import annotations

import logging

from painel.db.models import Base
from painel.db.session import build_engine

logger = logging.getLogger(__name__)


def criar_schema(url: str | None = None) -> list[str]:
    """Cria as tabelas ausentes. Retorna os nomes das tabelas conhecidas."""
    engine = build_engine(url)
    Base.metadata.create_all(engine)
    engine.dispose()
    return sorted(Base.metadata.tables)


def main() -> None:
    logging.basicConfig(level="INFO", format="%(levelname)-7s %(message)s")
    tabelas = criar_schema()
    logger.info("schema aplicado; %d tabelas: %s", len(tabelas), ", ".join(tabelas))


if __name__ == "__main__":
    main()
