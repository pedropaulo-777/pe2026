"""historico_secoes: a serie de 1998 a 2022 para dar escala aos numeros de 2026

Sem historico, "1,41 pp de degrau" nao tem resposta -- grande comparado a que?
Com ele, a pergunta e respondivel pelo mesmo codigo nos dois lados.

A tabela e deliberadamente estreita: cinco contagens por secao mais os numeros
dos tres mais votados da circunscricao. O arquivo do TSE tem uma linha por
candidato por secao e nao caberia num servidor de 2 GB; a reducao acontece no
coletor e o dado bruto continua disponivel no TSE para recoleta.

Revision ID: d8e2f5b63c91
Revises: c7d1e4a92b58
Create Date: 2026-11-02
"""
from __future__ import annotations

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "d8e2f5b63c91"
down_revision: str | None = "c7d1e4a92b58"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "historico_secoes",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("ano", sa.Integer(), nullable=False),
        sa.Column("turno", sa.Integer(), nullable=False),
        sa.Column("cargo", sa.Integer(), nullable=False),
        sa.Column("uf", sa.String(length=2), nullable=False),
        sa.Column("municipio", sa.String(length=8), nullable=False),
        sa.Column("zona", sa.Integer(), nullable=False),
        sa.Column("secao", sa.Integer(), nullable=False),
        sa.Column("aptos", sa.Integer(), nullable=False),
        sa.Column("comparecimento", sa.Integer(), nullable=False),
        sa.Column("nominais", sa.Integer(), nullable=False),
        sa.Column("brancos", sa.Integer(), nullable=False),
        sa.Column("nulos", sa.Integer(), nullable=False),
        sa.Column("nr_a", sa.Integer(), nullable=True),
        sa.Column("votos_a", sa.Integer(), nullable=False),
        sa.Column("nr_b", sa.Integer(), nullable=True),
        sa.Column("votos_b", sa.Integer(), nullable=False),
        sa.Column("nr_c", sa.Integer(), nullable=True),
        sa.Column("votos_c", sa.Integer(), nullable=False),
        sa.Column(
            "coletado_em", sa.DateTime(timezone=True),
            server_default=sa.text("now()"), nullable=False,
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "ano", "turno", "cargo", "uf", "municipio", "zona", "secao",
            name="uq_historico_secao",
        ),
    )
    op.create_index(
        "ix_historico_pleito", "historico_secoes", ["ano", "turno", "cargo"]
    )
    op.create_index(
        "ix_historico_uf", "historico_secoes", ["ano", "turno", "cargo", "uf"]
    )


def downgrade() -> None:
    op.drop_index("ix_historico_uf", table_name="historico_secoes")
    op.drop_index("ix_historico_pleito", table_name="historico_secoes")
    op.drop_table("historico_secoes")
