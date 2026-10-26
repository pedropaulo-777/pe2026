"""secao_resultados: o resultado de cada urna, vindo do boletim

Granularidade que a divulgacao nao da. A apuracao publica para em municipio;
o boletim de urna desce ate a secao, que e a unidade onde o voto e contado e
assinado. Testes que precisam de distribuicao -- cauda do comparecimento,
margens implausiveis, secao com mais voto que eleitor -- so existem aqui.

Sao ~500 mil linhas por turno. Indice por (eleicao, turno, cargo, uf) porque
toda consulta da auditoria recorta por UF antes de qualquer coisa.

Revision ID: e3f6a9c25d81
Revises: d2e5f8b41c70
Create Date: 2026-10-26
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "e3f6a9c25d81"
down_revision: str | None = "d2e5f8b41c70"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "secao_resultados",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("eleicao", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column("uf", sa.String(length=2), nullable=False),
        sa.Column("municipio", sa.String(length=8), nullable=False),
        sa.Column("municipio_nome", sa.String(length=128), nullable=False),
        sa.Column("zona", sa.Integer(), nullable=False),
        sa.Column("secao", sa.Integer(), nullable=False),
        sa.Column("aptos", sa.Integer(), nullable=False),
        sa.Column("comparecimento", sa.Integer(), nullable=False),
        sa.Column("votos_nominais", sa.Integer(), nullable=False),
        sa.Column("brancos", sa.Integer(), nullable=False),
        sa.Column("nulos", sa.Integer(), nullable=False),
        sa.Column(
            "por_candidato",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        # Quando o boletim chegou a totalizacao. Relogio da urna, nao da
        # divulgacao -- a distancia entre os dois e o tempo de processamento.
        sa.Column("recebido_em", sa.DateTime(timezone=True), nullable=True),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "eleicao", "turno", "cargo", "uf", "municipio", "zona", "secao",
            name="uq_secao_resultado",
        ),
    )
    op.create_index(
        "ix_secao_recorte",
        "secao_resultados",
        ["eleicao", "turno", "cargo", "uf"],
    )


def downgrade() -> None:
    op.drop_index("ix_secao_recorte", table_name="secao_resultados")
    op.drop_table("secao_resultados")
